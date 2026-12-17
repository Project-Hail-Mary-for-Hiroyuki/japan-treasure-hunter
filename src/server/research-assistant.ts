import { z } from 'zod';
import { AppError } from './repository';
import {
  extractWebCandidates,
  planWebResearch,
  webResearchInput,
  webResearchResultSchema,
  type WebEvidence,
} from '../lib/research-assistant';
import { isSafeHttpUrl } from '../lib/safe';

const searxResult = z.object({
  title: z.string().default(''),
  content: z.string().nullish().default(''),
  url: z.string(),
  engines: z.array(z.string()).optional(),
});
const searxResponse = z.object({ results: z.array(searxResult).default([]) });
const maxResponseBytes = 2_000_000;
function endpoint() {
  const raw = process.env.JTH_SEARXNG_URL || 'http://127.0.0.1:8080';
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new AppError('JTH_SEARXNG_URLの形式を確認してください', 500);
  }
  if (u.protocol !== 'http:' || !['127.0.0.1', 'localhost', '::1', '[::1]'].includes(u.hostname))
    throw new AppError('Web検索はローカルSearXNGだけに接続できます', 500);
  return u;
}
async function readBoundedText(res: Response, max: number) {
  const reader = res.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > max) {
      await reader.cancel();
      throw new AppError('Web検索結果が大きすぎます', 502);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}
async function search(query: string, index: number): Promise<WebEvidence[]> {
  const u = new URL('/search', endpoint());
  u.searchParams.set('q', query);
  u.searchParams.set('format', 'json');
  let res: Response;
  try {
    res = await fetch(u, {
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new AppError(
      'ローカルSearXNG（127.0.0.1:8080）に接続できません。SearXNGを起動してください',
      502
    );
  }
  if (!res.ok) {
    await res.body?.cancel();
    throw new AppError(`SearXNG検索に失敗しました（HTTP ${res.status}）`, 502);
  }
  const text = await readBoundedText(res, maxResponseBytes);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new AppError('SearXNGの検索結果を読み取れません', 502);
  }
  const parsed = searxResponse.safeParse(raw);
  if (!parsed.success) throw new AppError('SearXNGの検索結果形式を確認できません', 502);
  return parsed.data.results
    .filter((r) => isSafeHttpUrl(r.url))
    .slice(0, 10)
    .map((r, i) => ({
      id: `${index}-${i}`,
      title: r.title.slice(0, 300),
      url: r.url,
      snippet: (r.content ?? '').replace(/\s+/g, ' ').slice(0, 1000),
      engine: (r.engines ?? []).slice(0, 3).join(', ') || 'SearXNG',
    }));
}
export async function runWebResearch(input: unknown) {
  const { prompt } = webResearchInput.parse(input),
    now = new Date(),
    plan = planWebResearch(prompt, now);
  // Query sequentially. Bursting several searches at once can make upstream engines
  // throttle a local SearXNG instance and turn a valid broad search into zero results.
  const settled: PromiseSettledResult<WebEvidence[]>[] = [];
  for (let i = 0; i < plan.searchQueries.length; i++) {
    try {
      settled.push({ status: 'fulfilled', value: await search(plan.searchQueries[i], i) });
    } catch (reason) {
      settled.push({ status: 'rejected', reason });
    }
  }
  const success = settled.filter(
    (r): r is PromiseFulfilledResult<WebEvidence[]> => r.status === 'fulfilled'
  );
  if (!success.length) {
    const failed = settled.find((r) => r.status === 'rejected') as
      PromiseRejectedResult | undefined;
    throw failed?.reason instanceof AppError
      ? failed.reason
      : new AppError('Web検索を実行できませんでした', 502);
  }
  const byUrl = new Map<string, WebEvidence>();
  for (const r of success) for (const e of r.value) if (!byUrl.has(e.url)) byUrl.set(e.url, e);
  const evidence = [...byUrl.values()].slice(0, 50),
    candidates = extractWebCandidates(evidence, plan),
    warnings: string[] = [];
  if (success.length < plan.searchQueries.length)
    warnings.push(
      `${plan.searchQueries.length - success.length}件の検索が失敗しました。取得できた結果だけを表示しています。`
    );
  if (!candidates.length)
    warnings.push(
      '型番まで抽出できる候補がありませんでした。検索文にメーカーや種類を追加すると見つけやすくなります。'
    );
  warnings.push(
    'Web検索結果だけでは「よく売れている」と確定しません。候補を入力欄へ反映した後、Product ResearchでSold件数を確認してください。'
  );
  return webResearchResultSchema.parse({
    provider: 'ローカルSearXNG',
    retrievedAt: now.toISOString(),
    plan,
    evidence,
    candidates,
    warnings,
  });
}
