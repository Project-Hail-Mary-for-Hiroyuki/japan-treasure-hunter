import { z } from 'zod';
import { AppError } from '../repository';
import { guard, readJson } from '../security';

export type ApiSegments = [string?, string?, string?, string?];

export function json(value: unknown, status = 200) {
  return Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
}

export function bodyLimitFor(area?: string, action?: string): number {
  if (area === 'watchlist') return 100_000;
  if (area === 'restore' || area === 'validate-backup') return 75_000_000;
  if (action === 'images' || area === 'screenshot') return 15_000_000;
  return 1_000_000;
}

export async function runGuardedApi(
  req: Request,
  segments: string[],
  handlers: {
    get: (segments: ApiSegments) => Promise<Response | null>;
    post: (segments: ApiSegments, body: unknown) => Promise<Response | null>;
  }
): Promise<Response> {
  try {
    guard(req);
    const tuple: ApiSegments = [segments[0], segments[1], segments[2], segments[3]];
    let response: Response | null = null;
    if (req.method === 'GET') {
      response = await handlers.get(tuple);
    } else if (req.method === 'POST') {
      const body = await readJson(req, bodyLimitFor(tuple[0], tuple[2]));
      response = await handlers.post(tuple, body);
    }
    return response ?? json({ error: 'この操作は利用できません' }, 404);
  } catch (e) {
    if (e instanceof z.ZodError)
      return json({ error: e.issues.map((x) => x.message).join(' / ') }, 400);
    if (e instanceof AppError) return json({ error: e.message }, e.status);
    // 個人情報・入力・SQL・認証情報をログへ出さない。
    console.error('JTH request failed', e instanceof Error ? e.name : 'Unknown');
    return json({ error: '処理を完了できませんでした。データを確認して再度お試しください' }, 500);
  }
}
