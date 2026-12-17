import { cameraStateReason } from '../lib/camera';
import { randomUUID, createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, sqlite } from './db';
import * as t from './schema';
import {
  AppError,
  createProduct,
  createComparable,
  listProducts,
  productComparables,
} from './repository';
import {
  researchInput,
  productInput,
  safeUrl,
  type ResearchCandidate,
  type Source,
} from '../lib/model';
import { listingUrl, parseCopiedResults, referenceOptions } from '../lib/research';
import { normalizeModel, marketStats } from '../lib/domain';

const batchSchema = z
  .object({
    text: z.string().min(1).max(100000),
    query: z.string().trim().max(1000),
    searchUrl: safeUrl,
    selected: z.array(z.number().int().min(0).max(99)).min(1).max(100),
  })
  .strict();
export function importResearch(input: unknown) {
  const batch = batchSchema.parse(input),
    parsed = parseCopiedResults(batch.text);
  return sqlite().transaction(() => {
    const existingResearch = db()
        .select()
        .from(t.research)
        .all()
        .map((x) => x.data),
      existingProducts = listProducts(),
      keys = new Set(existingResearch.map((r) => r.fingerprint));
    const urls = new Set(
      [
        ...existingProducts.map((p) => listingUrl(p.url)),
        ...existingResearch.map((r) => listingUrl(r.url)),
      ].filter(Boolean)
    );
    let skipped = 0;
    const created: ResearchCandidate[] = [];
    for (const index of new Set(batch.selected)) {
      const row = parsed.rows[index];
      if (!row) throw new AppError('読み取り結果が変わりました。もう一度一覧を確認してください');
      const { raw, warnings: _warnings, ...value } = row;
      // Without a URL, identical titles/prices can be different listings. Only dedupe exact batch retries.
      const fingerprint = value.url
        ? 'url:' + listingUrl(value.url)
        : 'batch:' +
          createHash('sha256')
            .update(batch.text.normalize('NFKC').replace(/\r\n?/g, '\n') + '\nINDEX:' + index)
            .digest('hex');
      if (keys.has(fingerprint) || (value.url && urls.has(listingUrl(value.url)))) {
        skipped++;
        continue;
      }
      if (existingResearch.length + created.length >= 10000)
        throw new AppError('候補の上限1万件に達しました');
      const at = new Date().toISOString();
      const candidate: ResearchCandidate = {
        ...researchInput.parse(value),
        id: randomUUID(),
        revision: 1,
        fingerprint,
        raw,
        query: batch.query,
        searchUrl: batch.searchUrl,
        capturedAt: at,
        updatedAt: at,
        productId: null,
      };
      db().insert(t.research).values({ id: candidate.id, fingerprint, data: candidate }).run();
      created.push(candidate);
      keys.add(fingerprint);
      if (value.url) urls.add(listingUrl(value.url));
    }
    return { created: created.length, skipped };
  })();
}
function get(id: string) {
  z.uuid().parse(id);
  const row = db().select().from(t.research).where(eq(t.research.id, id)).get()?.data;
  if (!row) throw new AppError('候補が見つかりません', 404);
  return row;
}
export function updateResearch(id: string, input: unknown) {
  const v = z
    .object({ revision: z.number().int().positive(), value: researchInput })
    .strict()
    .parse(input);
  return sqlite().transaction(() => {
    const old = get(id);
    if (old.revision !== v.revision)
      throw new AppError('別の画面で変更されています。再読み込みしてください', 409);
    if (old.productId) throw new AppError('詳細調査へ移した商品は商品画面で編集してください', 409);
    const products = listProducts(),
      researchRows = db()
        .select()
        .from(t.research)
        .all()
        .map((x) => x.data);
    if (
      v.value.referenceProductId &&
      !referenceOptions(v.value, { products }).some((p) => p.id === v.value.referenceProductId)
    )
      throw new AppError('選択した参照先は、確認済みの同じ型番ではありません');
    const url = listingUrl(v.value.url);
    if (
      url &&
      (products.some((p) => listingUrl(p.url) === url) ||
        researchRows.some((r) => r.id !== id && listingUrl(r.url) === url))
    )
      throw new AppError('同じ商品URLは保存済みです');
    const row = {
      ...old,
      ...v.value,
      revision: old.revision + 1,
      updatedAt: new Date().toISOString(),
    };
    db().update(t.research).set({ data: row }).where(eq(t.research.id, id)).run();
    return row;
  })();
}
export function promoteResearch(id: string, input: unknown) {
  const v = z
    .object({
      revision: z.number().int().positive(),
      product: productInput,
      reuseConfirmed: z.boolean(),
      referenceProductId: z.uuid().nullable(),
      referenceRevision: z.number().int().nullable(),
    })
    .strict()
    .parse(input);
  return sqlite().transaction(() => {
    const row = get(id),
      products = listProducts();
    if (row.productId) return products.find((p) => p.id === row.productId)!;
    if (row.revision !== v.revision)
      throw new AppError('候補が変更されています。選び直してください', 409);
    const url = listingUrl(v.product.url);
    if (url && products.some((p) => listingUrl(p.url) === url))
      throw new AppError('同じ商品URLは登録済みです。候補一覧で確認してください', 409);
    const reference = products.find((p) => p.id === v.referenceProductId);
    if (v.reuseConfirmed) {
      if (!reference || reference.revision !== v.referenceRevision)
        throw new AppError('参照商品の調査が更新されています。戻って再確認してください', 409);
      const compatible =
        referenceOptions({ ...row, ...v.product }, { products }).some(
          (p) => p.id === reference.id
        ) &&
        normalizeModel(reference.variant) === normalizeModel(v.product.variant) &&
        reference.condition === v.product.condition;
      if (
        !compatible ||
        row.bundle === true ||
        cameraStateReason(reference.cameraState, v.product.cameraState)
      )
        throw new AppError(
          '型番・仕様・状態が一致していません。参照事例の引き継ぎを外すか、商品情報を確認してください'
        );
    }
    const p = createProduct({
      ...v.product,
      identity: v.product.model ? '推定' : '不明',
      identityEvidence: '',
    });
    const source: Source = {
      id: randomUUID(),
      productId: p.id,
      type: '手入力',
      url: row.searchUrl || row.url,
      query: row.query || 'コピーした検索結果（検索語未記録）',
      capturedAt: row.capturedAt,
      raw: JSON.stringify({
        type: 'research-import',
        original: row.raw,
        proposal: row,
        reviewed: v.product,
        referenceProductId: reference?.id ?? null,
        reuseConfirmed: v.reuseConfirmed,
      }),
      fileHash: null,
    };
    db().insert(t.sources).values({ id: source.id, productId: p.id, data: source }).run();
    if (v.reuseConfirmed && reference) {
      for (const { item: c, reason } of marketStats(reference, productComparables(reference.id))
        .rows) {
        if (reason) continue;
        const {
          id: _cid,
          productId: _pid,
          sourceId: _sourceId,
          createdAt: _createdAt,
          ...value
        } = c;
        createComparable(p.id, {
          ...value,
          evidence: (
            value.evidence +
            '\n参照商品 ' +
            reference.id +
            ' から引き継ぎ。ユーザーが型番・仕様・状態・単品構成の一致を確認。'
          ).slice(0, 5000),
        });
      }
    }
    db()
      .update(t.research)
      .set({
        data: {
          ...row,
          productId: p.id,
          stage: '詳しく調べる',
          revision: row.revision + 1,
          updatedAt: new Date().toISOString(),
        },
      })
      .where(eq(t.research.id, id))
      .run();
    return p;
  })();
}
