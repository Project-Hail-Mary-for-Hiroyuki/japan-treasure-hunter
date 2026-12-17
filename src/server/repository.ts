import { cameraInput, cameraKey, type CameraModel } from '../lib/camera';
import { eq } from 'drizzle-orm';
import { randomUUID, createHash } from 'node:crypto';
import {
  chmodSync,
  readFileSync,
  writeFileSync,
  existsSync,
  renameSync,
  mkdirSync,
  unlinkSync,
} from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { db, sqlite, dataDir } from './db';
import * as t from './schema';
import {
  productInput,
  comparableInput,
  searchInput,
  settingsSchema,
  scenarioSchema,
  datasetSchema,
  defaultSettings,
  statuses,
  type Dataset,
  type Product,
  type Source,
} from '../lib/model';
import { localDateString } from '../lib/safe';
import { assessment, effectiveSettings } from '../lib/domain';
import { ocrSchema, extractScreenshot } from '../lib/screenshot';
import { ebayListingSchema, canUseEbayPrice, type EbayListing } from '../lib/ebay';
import {
  parseSoldText,
  soldBatchSchema,
  soldReviewSchema,
  mismatchWarnings,
} from '../lib/sold-import';

export class AppError extends Error {
  constructor(
    message: string,
    public status = 400
  ) {
    super(message);
  }
}
const id = () => randomUUID();
const now = () => new Date().toISOString();
export function dataset(): Dataset {
  return sqlite().transaction(() => {
    const d = db();
    return {
      watchedSellers: d
        .select()
        .from(t.watchedSellers)
        .all()
        .map((x) => x.data),
      sellerListings: d
        .select()
        .from(t.sellerListings)
        .all()
        .map((x) => x.data),
      sellerListingEvents: d
        .select()
        .from(t.sellerListingEvents)
        .all()
        .map((x) => x.data),
      watchlist: d
        .select()
        .from(t.watchlist)
        .all()
        .map((x) => x.data),
      marketSnapshots: d
        .select()
        .from(t.marketSnapshots)
        .all()
        .map((x) => x.data),
      treasures: d
        .select()
        .from(t.treasures)
        .all()
        .map((x) => x.data),
      procurementSources: d
        .select()
        .from(t.procurementSources)
        .all()
        .map((x) => x.data),
      saleOutcomes: d
        .select()
        .from(t.saleOutcomes)
        .all()
        .map((x) => x.data),
      demandObservations: d
        .select()
        .from(t.demandObservations)
        .all()
        .map((x) => x.data),
      marketProfiles: d
        .select()
        .from(t.marketProfiles)
        .all()
        .map((x) => x.data),
      cameraCatalog: d
        .select()
        .from(t.cameraCatalog)
        .all()
        .map((x) => x.data),
      research: d
        .select()
        .from(t.research)
        .all()
        .map((x) => x.data),
      products: d
        .select()
        .from(t.products)
        .all()
        .map((x) => x.data),
      comparables: d
        .select()
        .from(t.comparables)
        .all()
        .map((x) => x.data),
      sources: d
        .select()
        .from(t.sources)
        .all()
        .map((x) => x.data),
      assertions: d
        .select()
        .from(t.assertions)
        .all()
        .map((x) => x.data),
      history: d
        .select()
        .from(t.history)
        .all()
        .map((x) => x.data),
      searches: d
        .select()
        .from(t.searches)
        .all()
        .map((x) => x.data),
      analyses: d
        .select()
        .from(t.analyses)
        .all()
        .map((x) => x.data),
      settings: d.select().from(t.settings).get()?.data ?? defaultSettings,
    };
  })();
}
export function healthCheck() {
  sqlite().prepare('SELECT 1').get();
  return { ok: true as const };
}
export function listProducts(): Product[] {
  return db()
    .select()
    .from(t.products)
    .all()
    .map((x) => x.data);
}
export function listCameraCatalog(): CameraModel[] {
  return db()
    .select()
    .from(t.cameraCatalog)
    .all()
    .map((x) => x.data);
}
export function getSettings() {
  return db().select().from(t.settings).get()?.data ?? defaultSettings;
}
export function productSources(productId: string): Source[] {
  return db()
    .select()
    .from(t.sources)
    .where(eq(t.sources.productId, productId))
    .all()
    .map((x) => x.data);
}
export function productComparables(productId: string) {
  return db()
    .select()
    .from(t.comparables)
    .where(eq(t.comparables.productId, productId))
    .all()
    .map((x) => x.data);
}
export function productSearches(productId: string) {
  return db()
    .select()
    .from(t.searches)
    .where(eq(t.searches.productId, productId))
    .all()
    .map((x) => x.data);
}
export function productAnalyses(productId: string) {
  return db()
    .select()
    .from(t.analyses)
    .where(eq(t.analyses.productId, productId))
    .all()
    .map((x) => x.data);
}
export function addCamera(input: unknown) {
  const value = cameraInput.parse(input);
  return sqlite().transaction(() => {
    const catalog = db().select().from(t.cameraCatalog).all();
    const found = catalog.find(
      (x) => cameraKey(x.data.brand, x.data.model) === cameraKey(value.brand, value.model)
    );
    if (found)
      throw new AppError('このメーカー・機種は登録済みです。機種一覧から選んでください', 409);
    if (catalog.length >= 10000) throw new AppError('機種登録の上限に達しました');
    const item: CameraModel = { ...value, id: id(), addedAt: now(), sourceKind: 'ユーザー登録' };
    db().insert(t.cameraCatalog).values({ id: item.id, data: item }).run();
    return item;
  })();
}
export function validateCatalog(value: { catalogId?: string; brand: string; model: string }) {
  if (!value.catalogId) return;
  const model = db()
    .select()
    .from(t.cameraCatalog)
    .where(eq(t.cameraCatalog.id, value.catalogId))
    .get()?.data;
  if (!model || cameraKey(model.brand, model.model) !== cameraKey(value.brand, value.model))
    throw new AppError('選択した機種とメーカー・型番が一致しません。機種を選び直してください');
}
function getProduct(productId: string) {
  const p = db().select().from(t.products).where(eq(t.products.id, productId)).get()?.data;
  if (!p) throw new AppError('商品が見つかりません', 404);
  return p;
}
function addHistory(productId: string, action: string, from: string, to: string, reason: string) {
  const h = { id: id(), productId, action, from, to, reason, at: now() };
  db().insert(t.history).values({ id: h.id, productId, data: h }).run();
}
function putProduct(p: Product) {
  db()
    .update(t.products)
    .set({ revision: p.revision, data: p })
    .where(eq(t.products.id, p.id))
    .run();
}
function evidence(p: Product, raw: unknown) {
  const source: Source = {
    id: id(),
    productId: p.id,
    type: '手入力',
    url: p.url,
    query: 'ユーザーによる商品登録・編集',
    capturedAt: now(),
    raw: JSON.stringify(raw),
    fileHash: null,
  };
  db().insert(t.sources).values({ id: source.id, productId: p.id, data: source }).run();
  for (const field of ['brand', 'model', 'variant', 'condition', 'identityEvidence'] as const) {
    const a = {
      id: id(),
      productId: p.id,
      sourceId: source.id,
      field,
      value: p[field],
      origin: 'user' as const,
      verification: p.identity,
      at: now(),
    };
    db()
      .insert(t.assertions)
      .values({ id: a.id, productId: p.id, sourceId: source.id, data: a })
      .run();
  }
}
export function createProduct(input: unknown) {
  const value = productInput.parse(input);
  validateCatalog(value);
  return sqlite().transaction(() => {
    const p: Product = {
      ...value,
      id: id(),
      status: '未調査',
      createdAt: now(),
      updatedAt: now(),
      revision: 1,
    };
    db().insert(t.products).values({ id: p.id, revision: 1, data: p }).run();
    evidence(p, input);
    addHistory(p.id, '登録', '', '未調査', 'ユーザーによる登録');
    return p;
  })();
}
export function registerScreenshot(draftId: string, input: unknown) {
  z.uuid().parse(draftId);
  const { product: value } = z
    .object({ product: productInput, reviewed: z.literal(true) })
    .strict()
    .parse(input);
  const sourceQuery = 'screenshot-import:' + draftId;
  const previous = sqlite()
    .prepare(
      "SELECT product_id AS productId FROM sources WHERE json_extract(data,'$.query')=? LIMIT 1"
    )
    .get(sourceQuery) as { productId: string } | undefined;
  if (previous) return getProduct(previous.productId); // Safe retry after a lost response.
  const folder = path.join(dataDir, 'import-drafts');
  let saved: unknown, bytes: Buffer;
  try {
    saved = JSON.parse(readFileSync(path.join(folder, draftId + '.json'), 'utf8'));
    bytes = readFileSync(path.join(folder, draftId + '.png'));
  } catch {
    throw new AppError('読み取り結果が見つかりません。画像をもう一度選択してください', 410);
  }
  const draft = ocrSchema
    .extend({ id: z.literal(draftId), createdAt: z.iso.datetime(), expiresAt: z.iso.datetime() })
    .parse(saved);
  if (Date.parse(draft.expiresAt) < Date.now())
    throw new AppError(
      '読み取り結果の保存期限（24時間）が切れました。もう一度画像を選択してください',
      410
    );
  const extracted = extractScreenshot(draft);
  const result = sqlite().transaction(() => {
    // A transcription review is not physical model/condition authentication.
    const p = createProduct({
      ...value,
      identity: value.model ? '推定' : '不明',
      identityEvidence: '',
    });
    const source = addImage(p.id, bytes, '登録元のスクリーンショット', value.url);
    const updated = {
      ...source,
      query: sourceQuery,
      capturedAt: draft.createdAt,
      raw: JSON.stringify({
        type: 'screenshot-import',
        version: 1,
        engine: draft.engine,
        createdAt: draft.createdAt,
        lines: draft.lines,
        ...extracted,
        reviewedAt: now(),
        reviewedValues: value,
      }),
    };
    if (updated.raw.length > 100000)
      throw new AppError(
        '読み取り結果と入力内容が長すぎます。商品メモを短くするか、画像を切り取ってください'
      );
    db().update(t.sources).set({ data: updated }).where(eq(t.sources.id, source.id)).run();
    for (const item of extracted.candidates) {
      const claim = {
        id: id(),
        productId: p.id,
        sourceId: source.id,
        field: item.field,
        value: item.value,
        origin: 'ocr' as const,
        verification: '推定' as const,
        at: draft.createdAt,
      };
      db()
        .insert(t.assertions)
        .values({ id: claim.id, productId: p.id, sourceId: source.id, data: claim })
        .run();
    }
    addHistory(
      p.id,
      'スクリーンショットから登録',
      '',
      '未調査',
      '文字認識の候補を人間が確認・修正して登録。商品同定は別途確認が必要'
    );
    return p;
  })();
  for (const ext of ['png', 'json'])
    try {
      unlinkSync(path.join(folder, draftId + '.' + ext));
    } catch {}
  return result;
}
export function updateProduct(productId: string, input: unknown, revision: number) {
  const value = productInput.parse(input);
  validateCatalog(value);
  return sqlite().transaction(() => {
    const old = getProduct(productId);
    if (old.revision !== revision)
      throw new AppError('別の画面で更新されています。再読み込みしてください', 409);
    // 前の承認は変更後の商品に引き継がない。
    const p: Product = {
      ...old,
      ...value,
      revision: revision + 1,
      updatedAt: now(),
      status: old.status === '仕入れ候補' ? '要確認' : old.status,
    };
    putProduct(p);
    evidence(p, input);
    addHistory(
      p.id,
      '編集',
      old.status,
      p.status,
      '商品情報変更。過去の計算は履歴に保存されています'
    );
    return p;
  })();
}
function invalidate(productId: string) {
  const p = getProduct(productId);
  putProduct({
    ...p,
    revision: p.revision + 1,
    updatedAt: now(),
    status: p.status === '仕入れ候補' ? '要確認' : p.status,
  });
  if (p.status === '仕入れ候補')
    addHistory(p.id, '根拠変更', p.status, '要確認', '市場情報が更新されたため再確認');
}
export function canonicalUrl(url: string) {
  const u = new URL(url);
  u.hash = '';
  const ebay = u.hostname === 'ebay.com' || u.hostname.endsWith('.ebay.com');
  const item = ebay ? u.pathname.match(/\/itm\/(?:[^/]+\/)?(\d+)/) : null;
  if (item) return `https://www.ebay.com/itm/${item[1]}`;
  for (const k of Array.from(u.searchParams.keys()))
    if (k.startsWith('utm_')) u.searchParams.delete(k);
  return u.toString();
}
export function createComparable(productId: string, input: unknown) {
  const c = comparableInput.parse(input);
  validateCatalog(c);
  if (Date.parse(c.capturedAt) > Date.now() + 60000)
    throw new AppError('取得日時を未来にはできません');
  return sqlite().transaction(() => {
    getProduct(productId);
    const url = canonicalUrl(c.url);
    const duplicate = db()
      .select()
      .from(t.comparables)
      .where(eq(t.comparables.productId, productId))
      .all()
      .find((x) => x.data.url === url && x.data.kind === c.kind && x.data.soldDate === c.soldDate);
    if (duplicate) throw new AppError('同じURL・販売日・種類の事例は登録済みです', 409);
    const source: Source = {
      id: id(),
      productId,
      type: '市場事例',
      url: c.url,
      query: c.query,
      capturedAt: c.capturedAt,
      raw: JSON.stringify(input),
      fileHash: null,
    };
    db().insert(t.sources).values({ id: source.id, productId, data: source }).run();
    const item = { ...c, url, id: id(), productId, sourceId: source.id, createdAt: now() };
    db()
      .insert(t.comparables)
      .values({ id: item.id, productId, sourceId: source.id, data: item })
      .run();
    invalidate(productId);
    addHistory(productId, '相場追加', '', '', `${c.sourceName} / ${c.kind}`);
    return item;
  })();
}
export function excludeComparable(productId: string, comparableId: string) {
  return sqlite().transaction(() => {
    const row = db().select().from(t.comparables).where(eq(t.comparables.id, comparableId)).get();
    if (!row || row.productId !== productId) throw new AppError('事例が見つかりません', 404);
    db()
      .update(t.comparables)
      .set({ data: { ...row.data, match: '類似・参考' } })
      .where(eq(t.comparables.id, comparableId))
      .run();
    invalidate(productId);
    addHistory(productId, '相場除外', '', '類似・参考', row.data.url);
  })();
}
export function importSoldBatch(productId: string, input: unknown) {
  const v = z
    .object({
      text: z.string().min(1).max(20000),
      query: z.string().trim().min(1).max(1000),
      url: searchInput.shape.url,
      screenshotId: z.uuid().optional(),
    })
    .strict()
    .parse(input);
  let rows: ReturnType<typeof parseSoldText>;
  try {
    rows = parseSoldText(v.text);
  } catch (e) {
    throw new AppError(e instanceof Error ? e.message : '文章を区切れませんでした');
  }
  let image: Buffer | undefined, ocr: { engine: string; rawText: string } | undefined;
  if (v.screenshotId) {
    try {
      const draft = JSON.parse(
        readFileSync(path.join(dataDir, 'import-drafts', v.screenshotId + '.json'), 'utf8')
      );
      if (Date.parse(draft.expiresAt) < Date.now()) throw new Error();
      ocr = z.object({ engine: z.string(), rawText: z.string().max(50000) }).parse(draft);
      image = readFileSync(path.join(dataDir, 'import-drafts', v.screenshotId + '.png'));
    } catch {
      throw new AppError('元画像の一時保存期限が切れました。読み取り直してください');
    }
  }
  const raw = JSON.stringify(
    soldBatchSchema.parse({ type: 'sold-import-batch', text: v.text, rows, ocr })
  );
  if (raw.length > 100000)
    throw new AppError('元情報が大きすぎます。画像や文章を分けて取り込んでください');
  const result = sqlite().transaction(() => {
    getProduct(productId);
    const existing = productSources(productId).find(
      (s) => s.raw === raw && s.query === v.query && s.url === v.url
    );
    if (existing) return { sourceId: existing.id, count: rows.length, duplicate: true };
    const hash = image ? createHash('sha256').update(image).digest('hex') : null;
    if (image && hash)
      writeFileSync(path.join(dataDir, 'uploads', hash + '.png'), image, { mode: 0o600 });
    const source: Source = {
      id: id(),
      productId,
      type: '市場事例',
      url: v.url,
      query: v.query,
      capturedAt: now(),
      raw,
      fileHash: hash,
    };
    db().insert(t.sources).values({ id: source.id, productId, data: source }).run();
    addHistory(
      productId,
      'Sold資料を一括保存',
      '',
      '',
      `${rows.length}件・未確認。実売統計には未採用`
    );
    return { sourceId: source.id, count: rows.length, duplicate: false };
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
export function reviewSoldRow(productId: string, batchId: string, input: unknown) {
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
        transcriptionCorrected: z.boolean().optional(),
        same: z.boolean(),
        priceConfirmed: z.boolean(),
        value: comparableInput,
      }),
    ])
    .parse(input);
  return sqlite().transaction(() => {
    const p = getProduct(productId),
      sources = productSources(productId);
    const done = sources.find((s) => {
      try {
        const x = soldReviewSchema.parse(JSON.parse(s.raw));
        return x.batchId === batchId && x.index === v.index;
      } catch {
        return false;
      }
    });
    if (done) return { alreadyReviewed: true };
    if (p.revision !== v.revision)
      throw new AppError('商品が更新されました。再読み込みしてください', 409);
    const source = sources.find((s) => s.id === batchId);
    if (!source) throw new AppError('元の一括資料がありません', 404);
    const row = soldBatchSchema.parse(JSON.parse(source.raw)).rows[v.index];
    if (!row) throw new AppError('元の行がありません', 404);
    let comparableId: string | null = null;
    if (v.action === 'save') {
      if (v.value.kind !== 'sold')
        throw new AppError('Sold表示を確認した販売例だけを保存してください');
      if (
        v.same &&
        ((mismatchWarnings(row, p).length && !v.transcriptionCorrected) ||
          mismatchWarnings({ ...v.value, bundle: v.value.bundle }, p).length ||
          v.value.bundle ||
          v.value.condition !== p.condition ||
          normalizeComparison(v.value.variant) !== normalizeComparison(p.variant))
      )
        throw new AppError(
          '型番・仕様・状態・セット内容が一致しません。同一商品のチェックを外して参考資料として保存してください'
        );
      const c = createComparable(productId, {
        ...v.value,
        match: v.same ? '同一・人間確認済み' : '未確認',
        priceConfirmed: v.priceConfirmed,
        capturedAt: source.capturedAt,
        query: source.query,
        sourceName: 'eBay Sold・ユーザー提供資料',
      });
      comparableId = c.id;
    }
    const review: Source = {
      id: id(),
      productId,
      type: '手入力',
      url: source.url,
      query: source.query,
      capturedAt: now(),
      raw: JSON.stringify({
        type: 'sold-import-review',
        batchId,
        index: v.index,
        comparableId,
        original: row,
        reviewed: v.action === 'save' ? v : null,
      }),
      fileHash: null,
    };
    db().insert(t.sources).values({ id: review.id, productId, data: review }).run();
    addHistory(
      productId,
      v.action === 'save' ? 'Sold資料を確認' : 'Sold資料を対象外にした',
      '',
      '',
      `資料 ${batchId} / 行 ${v.index + 1}`
    );
    return { comparableId };
  })();
}
function normalizeComparison(v: string) {
  return v.normalize('NFKC').trim().toUpperCase();
}
export function updateComparable(productId: string, comparableId: string, input: unknown) {
  const v = z.object({ revision: z.number().int(), value: comparableInput }).parse(input);
  return sqlite().transaction(() => {
    validateCatalog(v.value);
    if (getProduct(productId).revision !== v.revision)
      throw new AppError('商品が更新されています。再読み込みしてください', 409);
    const row = db().select().from(t.comparables).where(eq(t.comparables.id, comparableId)).get();
    if (!row || row.productId !== productId) throw new AppError('事例がありません', 404);
    if (Date.parse(v.value.capturedAt) > Date.now() + 60000)
      throw new AppError('取得日時を未来にはできません');
    const url = canonicalUrl(v.value.url);
    if (
      productComparables(productId).some(
        (c) =>
          c.id !== comparableId &&
          c.url === url &&
          c.kind === v.value.kind &&
          c.soldDate === v.value.soldDate
      )
    )
      throw new AppError('同じ事例は保存済みです', 409);
    const source: Source = {
      id: id(),
      productId,
      type: '市場事例',
      url: v.value.url,
      query: v.value.query,
      capturedAt: v.value.capturedAt,
      raw: JSON.stringify({
        type: 'comparable-review',
        previous: row.data,
        reviewed: v.value,
        reviewedAt: now(),
      }),
      fileHash: null,
    };
    db().insert(t.sources).values({ id: source.id, productId, data: source }).run();
    const value = { ...row.data, ...v.value, url, sourceId: source.id };
    db()
      .update(t.comparables)
      .set({ sourceId: source.id, data: value })
      .where(eq(t.comparables.id, comparableId))
      .run();
    invalidate(productId);
    addHistory(productId, '比較事例を修正・確認', '', '', url);
    return value;
  })();
}
export function createSearch(productId: string, input: unknown) {
  const value = searchInput.parse(input);
  if (Date.parse(value.observedAt) > Date.now() + 60000)
    throw new AppError('観測日時を未来にはできません');
  return sqlite().transaction(() => {
    getProduct(productId);
    const x = { ...value, id: id(), productId };
    db().insert(t.searches).values({ id: x.id, productId, data: x }).run();
    invalidate(productId);
    return x;
  })();
}
export function saveSettings(input: unknown) {
  const value = settingsSchema.parse(input);
  if (value.fxDate > localDateString()) throw new AppError('為替の確認日を未来にはできません');
  return sqlite().transaction(() => {
    db()
      .insert(t.settings)
      .values({ id: 1, data: value })
      .onConflictDoUpdate({ target: t.settings.id, set: { data: value } })
      .run();
    const ps = db().select().from(t.products).all();
    for (const row of ps) if (row.data.status === '仕入れ候補') invalidate(row.id);
    return value;
  })();
}
export function saveAnalysis(productId: string, input: unknown) {
  const scenario = scenarioSchema.parse(input);
  return sqlite().transaction(() => {
    const p = getProduct(productId),
      comparables = productComparables(productId),
      searches = productSearches(productId),
      settings = getSettings(),
      output = assessment(p, comparables, searches, settings, scenario);
    const a = {
      id: id(),
      productId,
      at: now(),
      version: '1.0' as const,
      input: {
        product: p,
        settings: effectiveSettings(settings, scenario),
        scenario,
        comparables,
        searches,
      },
      output: JSON.parse(JSON.stringify(output)),
    };
    db().insert(t.analyses).values({ id: a.id, productId, data: a }).run();
    return a;
  })();
}
export function saveEbayTrial(productId: string, listing: EbayListing, input: unknown) {
  const x = z
    .object({
      revision: z.number().int(),
      buyerShippingUsd: scenarioSchema.shape.buyerShippingUsd,
      buyerTaxUsd: scenarioSchema.shape.buyerTaxUsd,
      shippingQuote: scenarioSchema.shape.shippingQuote,
    })
    .strict()
    .parse(input);
  const reference = ebayListingSchema.parse(listing);
  if (!canUseEbayPrice(reference)) throw new AppError('USDの固定価格だけを仮試算へ利用できます');
  return sqlite().transaction(() => {
    const p = getProduct(productId);
    if (p.revision !== x.revision)
      throw new AppError('商品が変更されています。再読み込みしてください', 409);
    const rawReference = JSON.stringify(reference);
    const existing = productSources(productId).find((s) => s.raw === rawReference);
    const source: Source = existing ?? {
      id: id(),
      productId,
      type: '市場事例',
      url: reference.url,
      query: `eBay Browse / EBAY_US / FIXED_PRICE / limit=10 / q=${reference.query}`,
      capturedAt: reference.capturedAt,
      raw: JSON.stringify(reference),
      fileHash: null,
    };
    if (!existing) db().insert(t.sources).values({ id: source.id, productId, data: source }).run();
    const scenario = scenarioSchema.parse({
      saleUsd: reference.price,
      buyerShippingUsd: x.buyerShippingUsd,
      buyerTaxUsd: x.buyerTaxUsd,
      shippingQuote: x.shippingQuote,
      priceSourceKind: 'active',
      priceSourceId: source.id,
      priceEvidence: `出品価格による仮試算（実売ではありません）。${reference.title} / ${reference.url} / 取得 ${reference.capturedAt}。同一型番・仕様・セット内容は未確認。送料・購入者税は自身の設定値。`,
    });
    invalidate(productId);
    addHistory(productId, 'eBay出品価格で仮試算', '', '', reference.url);
    const analysis = saveAnalysis(productId, scenario);
    return { scenario, analysisId: analysis.id };
  })();
}
export function changeStatus(productId: string, input: unknown) {
  const v = z
    .object({
      status: z.enum(statuses),
      reason: z.string().trim().min(1).max(2000),
      revision: z.number().int(),
      scenario: scenarioSchema.optional(),
    })
    .parse(input);
  return sqlite().transaction(() => {
    const p = getProduct(productId);
    if (p.revision !== v.revision)
      throw new AppError('データが変更されています。再読み込みしてください', 409);
    if (v.status === '仕入れ候補') {
      if (!v.scenario) throw new AppError('販売価格の試算が必要です');
      const result = assessment(
        p,
        productComparables(productId),
        productSearches(productId),
        getSettings(),
        v.scenario
      );
      if (result.recommendation !== 'BUY')
        throw new AppError(
          result.blocking.join('。') || 'BUY条件を満たしていません。根拠を確認してください'
        );
      saveAnalysis(productId, v.scenario);
    }
    putProduct({ ...p, status: v.status, updatedAt: now(), revision: p.revision + 1 });
    addHistory(productId, '状態変更', p.status, v.status, v.reason);
  })();
}
export function addImage(productId: string, bytes: Buffer, description: string, url: string) {
  getProduct(productId);
  const hash = createHash('sha256').update(bytes).digest('hex');
  writeFileSync(path.join(dataDir, 'uploads', hash + '.png'), bytes, { mode: 0o600 });
  return sqlite().transaction(() => {
    const source: Source = {
      id: id(),
      productId,
      type: '画像',
      url,
      query: 'ユーザー提供画像',
      capturedAt: now(),
      raw: description,
      fileHash: hash,
    };
    db().insert(t.sources).values({ id: source.id, productId, data: source }).run();
    addHistory(productId, '画像追加', '', '', description);
    return source;
  })();
}
export function readUploadedImage(hash: string) {
  if (!/^[a-f0-9]{64}$/.test(hash)) throw new AppError('画像がありません', 404);
  const conn = sqlite();
  const referenced =
    conn
      .prepare("SELECT 1 FROM sources WHERE json_extract(data,'$.fileHash')=? LIMIT 1")
      .get(hash) ||
    conn
      .prepare(
        "SELECT 1 FROM market_profiles WHERE EXISTS (SELECT 1 FROM json_each(data,'$.sources') WHERE json_extract(value,'$.fileHash')=?) LIMIT 1"
      )
      .get(hash);
  if (!referenced) throw new AppError('画像がありません', 404);
  const filePath = path.join(dataDir, 'uploads', hash + '.png');
  if (!existsSync(filePath)) throw new AppError('画像がありません', 404);
  return readFileSync(filePath);
}
const backupSchema = z
  .object({
    format: z.literal('jth-backup'),
    version: z.literal(1),
    createdAt: z.iso.datetime(),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    payload: z.string().max(70_000_000),
  })
  .strict();
const payloadSchema = z
  .object({
    data: datasetSchema,
    images: z
      .array(
        z
          .object({ hash: z.string().regex(/^[a-f0-9]{64}$/), base64: z.string().max(16_000_000) })
          .strict()
      )
      .max(10000),
  })
  .strict();
export function backup() {
  const data = dataset();
  const hashes = [
    ...new Set(
      [...data.sources, ...data.marketProfiles.flatMap((p) => p.sources)]
        .map((s) => s.fileHash)
        .filter((x): x is string => !!x)
    ),
  ];
  const images = hashes.map((hash) => ({
    hash,
    base64: readFileSync(path.join(dataDir, 'uploads', hash + '.png')).toString('base64'),
  }));
  const payload = JSON.stringify({ data, images });
  if (Buffer.byteLength(payload) > 65_000_000)
    throw new AppError(
      '簡易バックアップの上限65MBを超えています。READMEの停止時コピー手順を使ってください'
    );
  return {
    format: 'jth-backup',
    version: 1,
    createdAt: now(),
    sha256: createHash('sha256').update(payload).digest('hex'),
    payload,
  };
}
function parseBackup(input: unknown) {
  const b = backupSchema.parse(input);
  if (createHash('sha256').update(b.payload).digest('hex') !== b.sha256)
    throw new AppError('バックアップのチェックサムが一致しません');
  const value = payloadSchema.parse(JSON.parse(b.payload)),
    data = value.data;
  const ps = new Set(data.products.map((x) => x.id)),
    sources = new Map(data.sources.map((x) => [x.id, x]));
  for (const collection of [
    data.watchedSellers,
    data.sellerListings,
    data.sellerListingEvents,
    data.watchlist,
    data.marketSnapshots,
    data.treasures,
    data.procurementSources,
    data.saleOutcomes,
    data.demandObservations,
    data.marketProfiles,
    data.cameraCatalog,
    data.research,
    data.products,
    data.sources,
    data.comparables,
    data.assertions,
    data.history,
    data.searches,
    data.analyses,
  ])
    if (new Set(collection.map((x) => x.id)).size !== collection.length)
      throw new AppError('IDが重複しています');
  if (new Set(data.watchedSellers.map((x) => x.sellerKey)).size !== data.watchedSellers.length)
    throw new AppError('監視セラーが重複しています');
  if (
    new Set(data.sellerListings.map((x) => x.sellerId + '|' + x.ebayItemId)).size !==
    data.sellerListings.length
  )
    throw new AppError('セラー商品が重複しています');
  const sellerIds = new Set(data.watchedSellers.map((x) => x.id));
  for (const x of [...data.sellerListings, ...data.sellerListingEvents])
    if (!sellerIds.has(x.sellerId)) throw new AppError('セラー参照が壊れています');
  for (const x of data.sellerListings)
    if (x.linkedProductId && !ps.has(x.linkedProductId))
      throw new AppError('セラー商品参照が壊れています');
  if (new Set(data.watchlist.map((x) => x.ebayItemId)).size !== data.watchlist.length)
    throw new AppError('eBay商品IDが重複しています');
  for (const x of data.watchlist)
    if (x.linkedProductId && !ps.has(x.linkedProductId))
      throw new AppError('ウォッチリストの商品参照が壊れています');
  const saleKeys = new Set<string>();
  const sellersById = new Map(data.watchedSellers.map((x) => [x.id, x]));
  for (const e of data.sellerListingEvents)
    if (e.saleEvidence) {
      const sale = e.saleEvidence,
        owner = sellersById.get(e.sellerId);
      if (!owner || owner.sellerKey !== sale.sellerUsername.toLowerCase())
        throw new AppError('販売資料のセラー参照が壊れています');
      const identity = sale.sourceRecordId
        ? ['record', sale.sourceRecordId]
        : ['listing', e.ebayItemId, sale.soldDate];
      const expectedKey = createHash('sha256')
        .update(JSON.stringify([owner.sellerKey, ...identity]))
        .digest('hex');
      const key = e.sellerId + '|' + sale.evidenceKey;
      if (expectedKey !== sale.evidenceKey || saleKeys.has(key))
        throw new AppError('販売資料の識別キーが不正または重複しています');
      saleKeys.add(key);
    }
  if (new Set(data.research.map((x) => x.fingerprint)).size !== data.research.length)
    throw new AppError('候補の重複があります');
  for (const r of data.research)
    if (
      (r.productId && !ps.has(r.productId)) ||
      (r.referenceProductId && !ps.has(r.referenceProductId))
    )
      throw new AppError('候補の参照が壊れています');
  for (const collection of [
    data.sources,
    data.comparables,
    data.assertions,
    data.history,
    data.searches,
    data.analyses,
  ])
    for (const x of collection)
      if (!ps.has(x.productId)) throw new AppError('商品の参照が壊れています');
  for (const collection of [data.marketSnapshots, data.treasures, data.saleOutcomes])
    for (const x of collection)
      if (!ps.has(x.productId)) throw new AppError('商品の参照が壊れています');
  for (const x of data.procurementSources)
    for (const productId of x.productIds)
      if (!ps.has(productId)) throw new AppError('仕入れ先の商品参照が壊れています');
  for (const x of [...data.comparables, ...data.assertions])
    if (sources.get(x.sourceId)?.productId !== x.productId)
      throw new AppError('出典の参照が壊れています');
  for (const p of data.marketProfiles) {
    const refs = new Set(p.sources.map((s) => s.id));
    if (
      refs.size !== p.sources.length ||
      new Set(p.comparables.map((c) => c.id)).size !== p.comparables.length
    )
      throw new AppError('相場資料のIDが重複しています');
    if (
      p.sources.some((s) => s.productId !== p.id) ||
      p.comparables.some((c) => c.productId !== p.id || !refs.has(c.sourceId))
    )
      throw new AppError('相場資料の参照が壊れています');
    if (
      new Set(p.comparables.map((c) => [canonicalUrl(c.url), c.kind, c.soldDate].join('|')))
        .size !== p.comparables.length
    )
      throw new AppError('相場事例が重複しています');
  }
  const cameras = new Map(data.cameraCatalog.map((x) => [x.id, x]));
  if (
    new Set(data.cameraCatalog.map((x) => cameraKey(x.brand, x.model))).size !==
    data.cameraCatalog.length
  )
    throw new AppError('機種が重複しています');
  for (const x of [
    ...data.products,
    ...data.comparables,
    ...data.marketProfiles.flatMap((p) => p.comparables),
  ])
    if (x.catalogId) {
      const c = cameras.get(x.catalogId);
      if (!c || cameraKey(c.brand, c.model) !== cameraKey(x.brand, x.model))
        throw new AppError('機種の参照が壊れています');
    }
  const hashes = new Set(value.images.map((x) => x.hash));
  for (const x of [...data.sources, ...data.marketProfiles.flatMap((p) => p.sources)])
    if (x.fileHash && !hashes.has(x.fileHash)) throw new AppError('画像が不足しています');
  for (const x of value.images) {
    const bytes = Buffer.from(x.base64, 'base64');
    if (
      bytes.length > 10_000_000 ||
      bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
      createHash('sha256').update(bytes).digest('hex') !== x.hash
    )
      throw new AppError('画像の整合性が不正です');
  }
  return value;
}
export function validateBackup(input: unknown) {
  const { data, images } = parseBackup(input);
  return {
    products: data.products.length,
    comparables: data.comparables.length,
    images: images.length,
    cameraCatalog: data.cameraCatalog.length,
    marketProfiles: data.marketProfiles.length,
    research: data.research.length,
    demandObservations: data.demandObservations.length,
    marketSnapshots: data.marketSnapshots.length,
    treasures: data.treasures.length,
    procurementSources: data.procurementSources.length,
    saleOutcomes: data.saleOutcomes.length,
    watchlist: data.watchlist.length,
    watchedSellers: data.watchedSellers.length,
    sellerListings: data.sellerListings.length,
    sellerListingEvents: data.sellerListingEvents.length,
  };
}
export function restore(input: unknown) {
  const { data, images } = parseBackup(input);
  // 有効な復旧の直前に現DBをSQLiteスナップショットとして退避（65MB上限なし）。失敗した場合はDB transactionが巻き戻す。
  mkdirSync(path.join(dataDir, 'backups'), { recursive: true, mode: 0o700 });
  const name = `before-restore-${Date.now()}-${randomUUID().slice(0, 8)}.sqlite`;
  const safetyPath = path.join(dataDir, 'backups', name);
  sqlite().prepare('VACUUM INTO ?').run(safetyPath);
  chmodSync(safetyPath, 0o600);
  for (const x of images) {
    const target = path.join(dataDir, 'uploads', x.hash + '.png');
    if (!existsSync(target)) {
      writeFileSync(target + '.tmp', Buffer.from(x.base64, 'base64'), { mode: 0o600 });
      renameSync(target + '.tmp', target);
    }
  }
  sqlite().transaction(() => {
    const d = db();
    for (const table of [
      t.sellerListingEvents,
      t.sellerListings,
      t.watchedSellers,
      t.watchlist,
      t.marketSnapshots,
      t.treasures,
      t.procurementSources,
      t.saleOutcomes,
      t.demandObservations,
      t.marketProfiles,
      t.cameraCatalog,
      t.research,
      t.analyses,
      t.assertions,
      t.comparables,
      t.sources,
      t.history,
      t.searches,
      t.products,
      t.settings,
    ])
      d.delete(table).run();
    for (const x of data.procurementSources)
      d.insert(t.procurementSources).values({ id: x.id, data: x }).run();
    for (const x of data.demandObservations)
      d.insert(t.demandObservations).values({ id: x.id, data: x }).run();
    for (const x of data.marketProfiles)
      d.insert(t.marketProfiles).values({ id: x.id, data: x }).run();
    for (const x of data.cameraCatalog)
      d.insert(t.cameraCatalog).values({ id: x.id, data: x }).run();
    for (const x of data.research)
      d.insert(t.research).values({ id: x.id, fingerprint: x.fingerprint, data: x }).run();
    for (const x of data.products)
      d.insert(t.products).values({ id: x.id, revision: x.revision, data: x }).run();
    for (const x of data.watchedSellers)
      d.insert(t.watchedSellers).values({ id: x.id, sellerKey: x.sellerKey, data: x }).run();
    for (const x of data.sellerListings)
      d.insert(t.sellerListings)
        .values({
          id: x.id,
          sellerId: x.sellerId,
          ebayItemId: x.ebayItemId,
          linkedProductId: x.linkedProductId,
          data: x,
        })
        .run();
    for (const x of data.sellerListingEvents)
      d.insert(t.sellerListingEvents)
        .values({ id: x.id, sellerId: x.sellerId, ebayItemId: x.ebayItemId, data: x })
        .run();
    for (const x of data.watchlist)
      d.insert(t.watchlist)
        .values({ id: x.id, ebayItemId: x.ebayItemId, linkedProductId: x.linkedProductId, data: x })
        .run();
    for (const x of data.sources)
      d.insert(t.sources).values({ id: x.id, productId: x.productId, data: x }).run();
    for (const x of data.comparables)
      d.insert(t.comparables)
        .values({ id: x.id, productId: x.productId, sourceId: x.sourceId, data: x })
        .run();
    for (const x of data.assertions)
      d.insert(t.assertions)
        .values({ id: x.id, productId: x.productId, sourceId: x.sourceId, data: x })
        .run();
    for (const x of data.history)
      d.insert(t.history).values({ id: x.id, productId: x.productId, data: x }).run();
    for (const x of data.searches)
      d.insert(t.searches).values({ id: x.id, productId: x.productId, data: x }).run();
    for (const x of data.analyses)
      d.insert(t.analyses).values({ id: x.id, productId: x.productId, data: x }).run();
    for (const x of data.marketSnapshots)
      d.insert(t.marketSnapshots).values({ id: x.id, productId: x.productId, data: x }).run();
    for (const x of data.treasures)
      d.insert(t.treasures)
        .values({ id: x.id, productId: x.productId, canonicalKey: x.canonicalKey, data: x })
        .run();
    for (const x of data.saleOutcomes)
      d.insert(t.saleOutcomes).values({ id: x.id, productId: x.productId, data: x }).run();
    d.insert(t.settings).values({ id: 1, data: data.settings }).run();
  })();
  return { safetyBackup: name };
}
