import { randomUUID, createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { db, sqlite } from './db';
import * as t from './schema';
import { AppError } from './repository';
import {
  sellerSaleInput,
  sellerSaleEvidenceSchema,
  saleDateBoundsError,
} from '../lib/seller-sales';
import { sellerListingEventSchema } from '../lib/seller-watch-schema';

export function saveSellerSale(sellerId: string, input: unknown) {
  const value = sellerSaleInput.parse(input);
  return sqlite().transaction(() => {
    const owner = db()
      .select()
      .from(t.watchedSellers)
      .where(eq(t.watchedSellers.id, sellerId))
      .get()?.data;
    if (!owner) throw new AppError('セラーが見つかりません', 404);
    if (value.sellerUsername.toLowerCase() !== owner.sellerKey)
      throw new AppError('販売資料のセラーIDが登録セラーと一致しません');
    const dateError = saleDateBoundsError(value);
    if (dateError) throw new AppError(dateError);
    const urlItem = new URL(value.sourceUrl).pathname.match(
      /^\/itm\/(?:[^/]+\/)?(\d{9,15})\/?$/
    )?.[1];
    if (urlItem && urlItem !== value.ebayItemId)
      throw new AppError('出典の商品IDが販売資料と一致しません');
    if (!value.soldDate && !value.sourceRecordId)
      throw new AppError('販売日不明の資料には、元資料で区別できる行IDを記録してください');
    // Same listing/date is a single evidence row unless a distinct source transaction ID exists.
    const identity = value.sourceRecordId
      ? ['record', value.sourceRecordId]
      : ['listing', value.ebayItemId, value.soldDate];
    const evidenceKey = createHash('sha256')
      .update(JSON.stringify([owner.sellerKey, ...identity]))
      .digest('hex');
    const events = db()
      .select()
      .from(t.sellerListingEvents)
      .where(eq(t.sellerListingEvents.sellerId, sellerId))
      .all()
      .map((x) => x.data);
    const existing = value.eventId ? events.find((e) => e.id === value.eventId) : undefined;
    if (value.eventId && (!existing || existing.kind !== 'SALE_EVIDENCE'))
      throw new AppError('販売資料が見つかりません', 404);
    if (existing && existing.saleEvidence?.revision !== value.revision)
      throw new AppError('販売資料が変更されています。再読み込みしてください', 409);
    const duplicate = events.find(
      (e) => e.saleEvidence?.evidenceKey === evidenceKey && e.id !== existing?.id
    );
    if (duplicate)
      throw new AppError(
        '同じ販売資料は保存済みです。既存の資料を編集してください。同一日の複数取引は元資料の行IDで区別します',
        409
      );
    if ((existing?.saleRevisions?.length ?? 0) >= 20)
      throw new AppError(
        'この資料の編集履歴が上限に達しました。重複する販売資料を追加せず、バックアップを保全して管理者に確認してください'
      );
    const { eventId: _eventId, revision: _revision, ebayItemId, title, ...fields } = value;
    const saleEvidence = sellerSaleEvidenceSchema.parse({
      ...fields,
      evidenceKey,
      revision: (existing?.saleEvidence?.revision ?? 0) + 1,
    });
    const at = new Date().toISOString();
    const event = sellerListingEventSchema.parse({
      id: existing?.id ?? randomUUID(),
      sellerId,
      ebayItemId,
      kind: 'SALE_EVIDENCE',
      capturedAt: at,
      title,
      url: `https://www.ebay.com/itm/${ebayItemId}`,
      // These legacy fields describe observed asking prices. Never put actual sale prices into them.
      price: null,
      currency: null,
      condition: value.condition || null,
      category: null,
      sellerCountry: owner.sellerCountry,
      canonicalCandidateKey: null,
      identityConfidence: null,
      rawRelevantFields: { buyingOptions: [] },
      saleEvidence,
      saleRevisions: existing?.saleEvidence
        ? [...(existing.saleRevisions ?? []), existing.saleEvidence]
        : [],
    });
    if (existing)
      db()
        .update(t.sellerListingEvents)
        .set({ ebayItemId, data: event })
        .where(eq(t.sellerListingEvents.id, event.id))
        .run();
    else
      db()
        .insert(t.sellerListingEvents)
        .values({ id: event.id, sellerId, ebayItemId, data: event })
        .run();
    return event;
  })();
}
