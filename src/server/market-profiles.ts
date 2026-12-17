import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { randomUUID, createHash } from 'node:crypto';
import { readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { db, sqlite, dataDir } from './db';
import { marketProfiles } from './schema';
import { AppError, canonicalUrl, validateCatalog } from './repository';
import {
  marketProfileInput,
  marketProfileSchema,
  comparableInput,
  safeUrl,
  type MarketProfile,
  type ComparableInput,
  type Source,
} from '../lib/model';
import {
  soldBatchSchema,
  soldReviewSchema,
  parseSoldText,
  mismatchWarnings,
} from '../lib/sold-import';
import { marketProduct } from '../lib/discovery';
const now = () => new Date().toISOString();
function get(id: string) {
  const p = db().select().from(marketProfiles).where(eq(marketProfiles.id, id)).get()?.data;
  if (!p) throw new AppError('相場がありません', 404);
  return p;
}
function persist(p: MarketProfile) {
  const checked = marketProfileSchema.parse(p);
  if (JSON.stringify(checked).length > 5_000_000)
    throw new AppError('この相場の資料が多すぎます。条件を分けて登録してください');
  db()
    .insert(marketProfiles)
    .values({ id: p.id, data: checked })
    .onConflictDoUpdate({ target: marketProfiles.id, set: { data: checked } })
    .run();
  return checked;
}
function checkRevision(p: MarketProfile, v: number) {
  if (p.revision !== v)
    throw new AppError('相場が別の画面で更新されました。再読み込みしてください', 409);
}
function source(
  p: MarketProfile,
  raw: unknown,
  url = '',
  query = '相場の比較条件を人間が登録',
  fileHash: string | null = null,
  capturedAt = now()
): Source {
  const s: Source = {
    id: randomUUID(),
    productId: p.id,
    type: '市場事例',
    raw: JSON.stringify(raw),
    url,
    query,
    fileHash,
    capturedAt,
  };
  p.sources.push(s);
  return s;
}
export function createProfile(input: unknown) {
  const info = marketProfileInput.parse(input);
  return sqlite().transaction(() => {
    if (db().select().from(marketProfiles).all().length >= 2000)
      throw new AppError('相場登録の上限に達しました');
    const p: MarketProfile = {
      ...info,
      id: randomUUID(),
      revision: 1,
      createdAt: now(),
      updatedAt: now(),
      sources: [],
      comparables: [],
    };
    source(p, { type: 'market-definition', value: info });
    return persist(p);
  })();
}
export function updateProfile(id: string, input: unknown) {
  const v = z
    .object({ revision: z.number().int(), value: marketProfileInput })
    .strict()
    .parse(input);
  return sqlite().transaction(() => {
    const p = get(id);
    checkRevision(p, v.revision);
    source(p, {
      type: 'market-definition-edit',
      previous: marketProfileInput.parse(
        Object.fromEntries(
          Object.entries(p).filter(
            ([k]) =>
              !['id', 'revision', 'createdAt', 'updatedAt', 'sources', 'comparables'].includes(k)
          )
        )
      ),
      reviewed: v.value,
    });
    return persist({
      ...p,
      cameraState: undefined,
      ...v.value,
      revision: p.revision + 1,
      updatedAt: now(),
    });
  })();
}
function appendComparable(p: MarketProfile, value: ComparableInput, editingId?: string) {
  validateCatalog(value);
  if (Date.parse(value.capturedAt) > Date.now() + 60000)
    throw new AppError('取得日時を未来にはできません');
  const url = canonicalUrl(value.url),
    old = editingId ? p.comparables.find((c) => c.id === editingId) : undefined;
  if (editingId && !old) throw new AppError('比較事例がありません', 404);
  if (
    p.comparables.some(
      (c) =>
        c.id !== editingId &&
        c.url === url &&
        c.kind === value.kind &&
        c.soldDate === value.soldDate
    )
  )
    throw new AppError('同じ販売事例は登録済みです', 409);
  const s = source(
    p,
    { type: 'market-comparable', original: old ?? null, reviewed: value },
    value.url,
    value.query,
    null,
    value.capturedAt
  );
  const c = {
    ...value,
    url,
    id: old?.id ?? randomUUID(),
    productId: p.id,
    sourceId: s.id,
    createdAt: old?.createdAt ?? now(),
  };
  p.comparables = old ? p.comparables.map((x) => (x.id === old.id ? c : x)) : [...p.comparables, c];
  return c;
}
export function saveComparable(id: string, input: unknown, editingId?: string) {
  const v = z.object({ revision: z.number().int(), value: comparableInput }).strict().parse(input);
  return sqlite().transaction(() => {
    const p = get(id);
    checkRevision(p, v.revision);
    appendComparable(p, v.value, editingId);
    return persist({ ...p, revision: p.revision + 1, updatedAt: now() });
  })();
}
export function importBatch(id: string, input: unknown) {
  const v = z
    .object({
      text: z.string().min(1).max(20000),
      query: z.string().trim().min(1).max(1000),
      url: safeUrl.refine(Boolean),
      screenshotId: z.uuid().optional(),
      revision: z.number().int(),
    })
    .strict()
    .parse(input);
  let rows: ReturnType<typeof parseSoldText>;
  try {
    rows = parseSoldText(v.text);
  } catch (e) {
    throw new AppError((e as Error).message);
  }
  let image: Buffer | undefined, ocr: { engine: string; rawText: string } | undefined;
  if (v.screenshotId) {
    try {
      const d = JSON.parse(
        readFileSync(path.join(dataDir, 'import-drafts', v.screenshotId + '.json'), 'utf8')
      );
      if (Date.parse(d.expiresAt) < Date.now()) throw new Error();
      ocr = z.object({ engine: z.string(), rawText: z.string().max(50000) }).parse(d);
      image = readFileSync(path.join(dataDir, 'import-drafts', v.screenshotId + '.png'));
    } catch {
      throw new AppError('画像の期限が切れました。読み取り直してください');
    }
  }
  const raw = soldBatchSchema.parse({ type: 'sold-import-batch', text: v.text, rows, ocr });
  if (JSON.stringify(raw).length > 100000)
    throw new AppError('元資料が大きすぎます。分けて取り込んでください');
  const result = sqlite().transaction(() => {
    const p = get(id),
      existing = p.sources.find(
        (s) => s.raw === JSON.stringify(raw) && s.query === v.query && s.url === v.url
      );
    if (existing) return { sourceId: existing.id, count: rows.length, duplicate: true };
    checkRevision(p, v.revision);
    const hash = image ? createHash('sha256').update(image).digest('hex') : null;
    if (image && hash)
      writeFileSync(path.join(dataDir, 'uploads', hash + '.png'), image, { mode: 0o600 });
    const s = source(p, raw, v.url, v.query, hash);
    persist({ ...p, revision: p.revision + 1, updatedAt: now() });
    return { sourceId: s.id, count: rows.length, duplicate: false };
  })();
  if (v.screenshotId) {
    for (const ext of ['png', 'json']) {
      try {
        unlinkSync(path.join(dataDir, 'import-drafts', v.screenshotId + '.' + ext));
      } catch {}
    }
  }
  return result;
}
export function reviewRow(id: string, batchId: string, input: unknown) {
  const v = z
    .discriminatedUnion('action', [
      z.object({
        action: z.literal('dismiss'),
        index: z.number().int().min(0).max(19),
        revision: z.number().int(),
      }),
      z.object({
        action: z.literal('save'),
        index: z.number().int().min(0).max(19),
        revision: z.number().int(),
        soldObserved: z.literal(true),
        same: z.boolean(),
        priceConfirmed: z.boolean(),
        transcriptionCorrected: z.boolean().optional(),
        value: comparableInput,
      }),
    ])
    .parse(input);
  return sqlite().transaction(() => {
    const p = get(id);
    if (
      p.sources.some((s) => {
        try {
          const r = soldReviewSchema.parse(JSON.parse(s.raw));
          return r.batchId === batchId && r.index === v.index;
        } catch {
          return false;
        }
      })
    )
      return { alreadyReviewed: true };
    checkRevision(p, v.revision);
    const original = p.sources.find((s) => s.id === batchId);
    if (!original) throw new AppError('元の資料がありません', 404);
    const row = soldBatchSchema.parse(JSON.parse(original.raw)).rows[v.index];
    if (!row) throw new AppError('元の行がありません', 404);
    let comparableId: string | null = null;
    if (v.action === 'save') {
      const target = marketProduct(p);
      if (v.value.kind !== 'sold') throw new AppError('Soldの表示を確認してください');
      if (
        v.same &&
        ((mismatchWarnings(row, target).length && !v.transcriptionCorrected) ||
          mismatchWarnings(v.value, target).length ||
          v.value.bundle ||
          v.value.condition !== p.condition ||
          v.value.variant.normalize('NFKC').trim().toUpperCase() !==
            p.variant.normalize('NFKC').trim().toUpperCase())
      )
        throw new AppError('型番・状態・仕様・構成が一致しません');
      comparableId = appendComparable(p, {
        ...v.value,
        match: v.same ? '同一・人間確認済み' : '未確認',
        priceConfirmed: v.priceConfirmed,
        capturedAt: original.capturedAt,
        query: original.query,
        sourceName: 'eBay Sold・ユーザー提供資料',
      }).id;
    }
    source(
      p,
      {
        type: 'sold-import-review',
        batchId,
        index: v.index,
        comparableId,
        original: row,
        reviewed: v.action === 'save' ? v : null,
      },
      original.url,
      original.query
    );
    persist({ ...p, revision: p.revision + 1, updatedAt: now() });
    return { comparableId };
  })();
}
