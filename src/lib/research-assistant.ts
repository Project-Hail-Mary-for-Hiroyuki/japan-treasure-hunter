import { z } from 'zod';
import { isEbayUrl, safeHttpUrl } from './safe';
import type { DemandInput } from './demand';

export const webResearchInput = z
  .object({
    prompt: z.string().trim().min(5, '調べたい内容をもう少し詳しく入力してください').max(1000),
  })
  .strict();
export type WebResearchInput = z.infer<typeof webResearchInput>;

export const webEvidenceSchema = z.object({
  id: z.string(),
  title: z.string(),
  url: safeHttpUrl,
  snippet: z.string(),
  engine: z.string(),
});
export type WebEvidence = z.infer<typeof webEvidenceSchema>;
export const webCandidateSchema = z.object({
  id: z.string(),
  name: z.string(),
  brand: z.string(),
  model: z.string(),
  query: z.string(),
  category: z.enum(['腕時計', '筆記具', 'カメラ・レンズ']),
  condition: z.enum(['全状態', '新品', '中古', '故障・部品取り']),
  evidenceIds: z.array(z.string()),
  sourceCount: z.number().int().min(1),
  rationale: z.string(),
  demandVerified: z.literal(false),
});
export type WebCandidate = z.infer<typeof webCandidateSchema>;
export const webResearchPlanSchema = z.object({
  prompt: z.string(),
  category: z.enum(['腕時計', '筆記具', 'カメラ・レンズ']),
  condition: z.enum(['全状態', '新品', '中古', '故障・部品取り']),
  periodDays: z.number().int().min(1).max(1095),
  startDate: z.string(),
  endDate: z.string(),
  market: z.literal('eBay US'),
  searchQueries: z.array(z.string()).min(1).max(8),
  assumptions: z.array(z.string()),
});
export type WebResearchPlan = z.infer<typeof webResearchPlanSchema>;
export const webResearchResultSchema = z.object({
  provider: z.string(),
  retrievedAt: z.iso.datetime(),
  plan: webResearchPlanSchema,
  evidence: z.array(webEvidenceSchema),
  candidates: z.array(webCandidateSchema),
  warnings: z.array(z.string()),
});
export type WebResearchResult = z.infer<typeof webResearchResultSchema>;

const nfkc = (s: string) => s.normalize('NFKC');
const day = (d: Date) => d.toISOString().slice(0, 10);
const brands = {
  'カメラ・レンズ': [
    'Canon',
    'Nikon',
    'NIKKOR',
    'Sony',
    'Sigma',
    'Tamron',
    'Tokina',
    'Olympus',
    'Panasonic',
    'Fujifilm',
    'Pentax',
    'Minolta',
    'Voigtlander',
    'Zeiss',
  ],
  腕時計: ['SEIKO', 'CITIZEN', 'CASIO', 'ORIENT'],
  筆記具: ['PILOT', 'SAILOR', 'PLATINUM', 'Mitsubishi', 'Uni', 'Pentel'],
} as const;

function periodFromPrompt(raw: string) {
  const s = nfkc(raw).toLowerCase();
  let m = s.match(/(?:ここ|直近|過去|last|past)?\s*(\d{1,9})\s*(?:(?:ヶ|か|ケ)?月|months?)/);
  if (m) return Math.min(1095, Math.max(30, Number(m[1]) * 30));
  m = s.match(/(?:ここ|直近|過去|last|past)?\s*(\d{1,9})\s*(?:日|days?)/);
  if (m) return Math.min(1095, Math.max(7, Number(m[1])));
  m = s.match(/(?:ここ|直近|過去|last|past)?\s*(\d{1,9})\s*(?:週|weeks?)/);
  if (m) return Math.min(1095, Math.max(7, Number(m[1]) * 7));
  return 90;
}
function brandIndex(raw: string, brand: string) {
  const text = nfkc(raw).toUpperCase(),
    needle = brand.toUpperCase();
  let from = 0;
  while (from <= text.length - needle.length) {
    const at = text.indexOf(needle, from);
    if (at < 0) return -1;
    const before = at ? text[at - 1] : '',
      after = text[at + needle.length] ?? '';
    if (!/[A-Z0-9]/.test(before) && !/[A-Z0-9]/.test(after)) return at;
    from = at + needle.length;
  }
  return -1;
}
function findBrand(text: string, category: WebResearchPlan['category']) {
  let found = '',
    position = Number.POSITIVE_INFINITY;
  for (const brand of brands[category]) {
    const at = brandIndex(text, brand);
    if (at >= 0 && at < position) {
      found = brand;
      position = at;
    }
  }
  return found;
}
function categoryFromPrompt(raw: string): WebResearchPlan['category'] {
  const s = nfkc(raw).toLowerCase();
  if (/レンズ|カメラ|(?:^|[^a-z0-9])(?:lens(?:es)?|camera(?:s)?)(?=$|[^a-z0-9])/.test(s))
    return 'カメラ・レンズ';
  if (/時計|(?:^|[^a-z0-9])watch(?:es)?(?=$|[^a-z0-9])/.test(s)) return '腕時計';
  if (
    /万年筆|シャープペン|ボールペン|筆記|(?:^|[^a-z0-9])(?:pen(?:s)?|pencil(?:s)?)(?=$|[^a-z0-9])/.test(
      s
    )
  )
    return '筆記具';
  if (findBrand(raw, '腕時計')) return '腕時計';
  if (findBrand(raw, '筆記具')) return '筆記具';
  return 'カメラ・レンズ';
}
function conditionFromPrompt(raw: string): WebResearchPlan['condition'] {
  const s = nfkc(raw).toLowerCase();
  if (/ジャンク|故障|部品取り|for parts/.test(s)) return '故障・部品取り';
  const isNew = /新品|(?:^|[^a-z0-9])new(?=$|[^a-z0-9])/.test(s),
    isUsed =
      /中古|(?:^|[^a-z0-9])used(?=$|[^a-z0-9])|(?:^|[^a-z0-9])pre[-\s]?owned(?=$|[^a-z0-9])/.test(
        s
      );
  if (isNew && isUsed) return '全状態';
  if (isNew) return '新品';
  if (isUsed) return '中古';
  return '全状態';
}
function mentionedBrands(prompt: string, category: WebResearchPlan['category']) {
  return [...brands[category]].filter((b) => brandIndex(prompt, b) >= 0);
}
export function planWebResearch(prompt: string, now = new Date()): WebResearchPlan {
  const value = webResearchInput.parse({ prompt }).prompt,
    category = categoryFromPrompt(value),
    condition = conditionFromPrompt(value),
    periodDays = periodFromPrompt(value),
    endDate = day(now),
    start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  start.setUTCDate(start.getUTCDate() - periodDays + 1);
  const requested = mentionedBrands(value, category),
    targets = requested.length
      ? requested
      : [...brands[category]].slice(0, category === 'カメラ・レンズ' ? 5 : 4);
  const conditionWord =
    condition === '中古'
      ? 'used '
      : condition === '新品'
        ? 'new '
        : condition === '故障・部品取り'
          ? 'for parts '
          : '';
  const item =
    category === 'カメラ・レンズ' ? 'lens' : category === '腕時計' ? 'watch' : 'pen pencil';
  // SearXNG installations differ in how well they index eBay. Use general Web
  // discovery queries as the primary source of concrete model names, while keeping
  // eBay-specific searches as supplemental evidence. Web hits never verify demand.
  const discoveryWord =
    category === 'カメラ・レンズ'
      ? '中古 レンズ 型番'
      : category === '腕時計'
        ? '中古 腕時計 型番'
        : '中古 筆記具 型番';
  const discoveryTargets = (
    requested.length ? targets : targets.filter((b) => b !== 'NIKKOR')
  ).slice(0, 3);
  const general = discoveryTargets.map((b) =>
    category === 'カメラ・レンズ' ? `${b} ${discoveryWord} 35mm 50mm 85mm` : `${b} ${discoveryWord}`
  );
  // Keep the request small: public search engines behind SearXNG can throttle a burst
  // of many near-identical queries. eBay links are generated after a model is found.
  const ebayTarget = targets[0];
  const ebayQuery = ebayTarget
    ? `site:ebay.com/itm ${conditionWord}${ebayTarget} ${item} sold`
    : '';
  const searchQueries = [`${value}`, ...general, ...(ebayQuery ? [ebayQuery] : [])].slice(0, 5);
  return {
    prompt: value,
    category,
    condition,
    periodDays,
    startDate: day(start),
    endDate,
    market: 'eBay US',
    searchQueries,
    assumptions: [
      '一般Web検索は候補名の発見にだけ使います。Sold件数・販売頻度の確認には使いません。',
      '需要はeBay Product Research等で同じ期間・状態・構成を確認してから保存します。',
    ],
  };
}

function lensModel(title: string, brand: string) {
  const t = nfkc(title),
    at = t.toUpperCase().indexOf(brand.toUpperCase());
  let tail = at >= 0 ? t.slice(at + brand.length) : t;
  tail = tail.replace(/^\s*(?:USED|NEW|EXC(?:ELLENT)?|MINT|[+\-\s])+/i, '').trim();
  // Prefer the compact optical model pattern. Search-result snippets often append
  // long Japanese prose after the model, which must not become part of the model.
  const compact = tail.match(
    /\b((?:RF(?:-S)?|EF(?:-S|-M)?|NIKKOR\s+Z|AF-S(?:\s+DX)?\s+NIKKOR|FE|Z|E|XF|GF|M\.ZUIKO|LUMIX\s+G|SP|AT-X)?\s*\d{1,3}(?:\s*[-–]\s*\d{1,3})?\s*mm(?:\s*(?:F|f\/)?\s*\d(?:\.\d+)?(?:\s*[-–]\s*\d(?:\.\d+)?)?)?[GL]?(?:\s+(?:STM|USM|IS|VR|OSS|HSM|DG|DN|DC|ART|MACRO|II|III|L|G|GM|S)){0,5})\b/i
  )?.[1];
  if (compact) return compact.replace(/\s+/g, ' ').trim();
  const prefix = tail.match(
    /^(.*?\b\d{1,3}(?:\s*[-–]\s*\d{1,3})?\s*mm\b[^|,;]*?)(?=\s+(?:Lens|for\s+(?:Canon|Nikon|Sony|Fujifilm|Fuji|Micro)|Camera\b)|\s+[|–—]\s+|$)/i
  )?.[1];
  return (
    prefix
      ?.replace(/\s+(?:を|の|が|は|に|で|と|へ)(?:\s|.)*$/, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 100) ?? ''
  );
}
function watchModel(title: string, brand: string) {
  const tail = nfkc(title).slice(
    Math.max(0, nfkc(title).toUpperCase().indexOf(brand.toUpperCase()) + brand.length)
  );
  return tail.match(/\b([A-Z0-9]{2,8}(?:-[A-Z0-9]{3,8})|[A-Z]{2,5}\d{3,6}[A-Z0-9]*)\b/i)?.[1] ?? '';
}
function penModel(title: string, brand: string) {
  const tail = nfkc(title).slice(
    Math.max(0, nfkc(title).toUpperCase().indexOf(brand.toUpperCase()) + brand.length)
  );
  return tail.match(/\b([A-Z]{1,6}-?\d{3,6}(?:-[A-Z0-9]+)?)\b/i)?.[1] ?? '';
}
function candidateModel(title: string, brand: string, category: WebResearchPlan['category']) {
  return category === 'カメラ・レンズ'
    ? lensModel(title, brand)
    : category === '腕時計'
      ? watchModel(title, brand)
      : penModel(title, brand);
}

export function extractWebCandidates(
  evidence: WebEvidence[],
  plan: WebResearchPlan
): WebCandidate[] {
  const map = new Map<string, { brand: string; model: string; ids: Set<string>; ebay: number }>();
  for (const e of evidence) {
    const brand = findBrand(e.title, plan.category) || findBrand(e.snippet, plan.category);
    if (!brand) continue;
    const model =
      candidateModel(e.title, brand, plan.category) ||
      candidateModel(e.snippet, brand, plan.category);
    if (!model) continue;
    const key = (brand + '|' + model)
      .normalize('NFKC')
      .toUpperCase()
      .replace(/[\s‐‑‒–—−-]/g, '');
    const old = map.get(key) ?? { brand, model, ids: new Set<string>(), ebay: 0 };
    old.ids.add(e.id);
    if (isEbayUrl(e.url)) old.ebay++;
    map.set(key, old);
  }
  const ranked = [...map.entries()]
    .map(([id, x]) => ({
      id,
      name: `${x.brand} ${x.model}`,
      brand: x.brand === 'NIKKOR' ? 'Nikon' : x.brand,
      model: x.model,
      query: `${x.brand} ${x.model}`,
      category: plan.category,
      condition: plan.condition,
      evidenceIds: [...x.ids],
      sourceCount: x.ids.size,
      rationale: `Web検索${x.ids.size}件で商品名候補を確認${x.ebay ? `（eBay ${x.ebay}件）` : ''}。販売件数・需要はまだ未確認です。`,
      demandVerified: false as const,
    }))
    .sort((a, b) => b.sourceCount - a.sourceCount || a.name.localeCompare(b.name));
  const groups = new Map<string, WebCandidate[]>();
  for (const c of ranked) groups.set(c.brand, [...(groups.get(c.brand) ?? []), c]);
  const out: WebCandidate[] = [];
  for (let round = 0; out.length < 12; round++) {
    let added = false;
    for (const group of groups.values()) {
      if (group[round]) {
        out.push(group[round]);
        added = true;
        if (out.length === 12) break;
      }
    }
    if (!added) break;
  }
  return out;
}

export function candidateToDemand(candidate: WebCandidate, result: WebResearchResult): DemandInput {
  const refs = result.evidence.filter((e) => candidate.evidenceIds.includes(e.id)).slice(0, 4),
    query = candidate.query;
  return {
    category: candidate.category,
    query,
    brand: candidate.brand,
    model: candidate.model,
    condition: candidate.condition,
    scope: `eBay US／${candidate.condition}／単品を優先。自然言語Webリサーチから開始し、Product Researchで期間・状態・地域・構成を同条件で確認する。`,
    startDate: result.plan.startDate,
    endDate: result.plan.endDate,
    observedDate: new Date().toISOString().slice(0, 10),
    soldCount: null,
    soldUnit: '成約出品数',
    activeCount: null,
    medianUsd: '',
    soldUrl: `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(query)}&LH_Sold=1&LH_Complete=1`,
    activeUrl: `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(query)}`,
    evidence: [
      `自然言語Webリサーチ: ${result.plan.prompt}`,
      `取得: ${result.retrievedAt} / ${result.provider}`,
      'Web検索は候補名の発見だけに使用。Sold件数・需要は未確認。',
      ...refs.map((e) => `${e.title}\n${e.url}`),
    ]
      .join('\n\n')
      .slice(0, 10000),
    comparableScope: false,
  };
}
