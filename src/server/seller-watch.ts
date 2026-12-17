import { studyTitle, studyDescription, listingReferenceSchema } from '../lib/listing-study';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, sqlite } from './db';
import * as t from './schema';
import { AppError } from './repository';
import { ebay, type EbayClient } from './ebay';
import {
  parseSellerInput,
  sellerCandidate,
  listingDifference,
  listingIsMissing,
  sellerUsernameSchema,
  sellerTypeSchema,
  ebayImageUrlSchema,
  type SellerSearchItem,
} from '../lib/seller-watch';
import {
  watchedSellerSchema,
  sellerListingSchema,
  sellerListingEventSchema,
  type WatchedSeller,
  type SellerListing,
  type SellerListingEvent,
} from '../lib/seller-watch-schema';
import { watchlistItemSchema, type WatchlistItem } from '../lib/watchlist-schema';

const now = () => new Date().toISOString();
const sellerInput = z
  .object({
    seller: z.string().trim().min(1).max(2048),
    confirmedUsername: sellerUsernameSchema.optional(),
    sellerType: sellerTypeSchema.default('sourcing'),
    storeName: z.string().trim().max(200).nullable().optional(),
    tags: z.array(z.string().trim().min(1).max(40)).max(12).default([]),
    notes: z.string().max(5000).default(''),
  })
  .strict();
const editInput = z
  .object({
    sellerType: sellerTypeSchema.optional(),
    sellerCountry: z.string().trim().max(80).nullable().optional(),
    sellerUsername: sellerUsernameSchema.optional(),
    storeUrl: z.string().max(2048).nullable().optional(),
    storeName: z.string().trim().max(200).nullable().optional(),
    tags: z.array(z.string().trim().min(1).max(40)).max(12).optional(),
    notes: z.string().max(5000).optional(),
    status: z.enum(['active', 'paused']).optional(),
  })
  .strict();
const key = (name: string) => name.normalize('NFKC').toLowerCase();
function seller(id: string) {
  z.uuid().parse(id);
  const row = db().select().from(t.watchedSellers).where(eq(t.watchedSellers.id, id)).get();
  if (!row) throw new AppError('セラーが見つかりません', 404);
  return row.data;
}
function putSeller(x: WatchedSeller) {
  db()
    .update(t.watchedSellers)
    .set({ data: watchedSellerSchema.parse(x) })
    .where(eq(t.watchedSellers.id, x.id))
    .run();
  return x;
}
function putListing(x: SellerListing) {
  db()
    .update(t.sellerListings)
    .set({ linkedProductId: x.linkedProductId, data: sellerListingSchema.parse(x) })
    .where(eq(t.sellerListings.id, x.id))
    .run();
  return x;
}
export function registerSeller(input: unknown) {
  const value = sellerInput.parse(input);
  let parsed: ReturnType<typeof parseSellerInput>;
  try {
    parsed = parseSellerInput(value.seller);
  } catch {
    throw new AppError('eBayのセラーIDまたは正規のセラーページURLを入力してください');
  }
  if (parsed.needsConfirmation && !value.confirmedUsername)
    throw new AppError(
      'ストアURLからセラーIDを確定できません。eBayページでセラーIDを確認して入力してください'
    );
  if (
    parsed.username &&
    value.confirmedUsername &&
    key(parsed.username) !== key(value.confirmedUsername)
  )
    throw new AppError('URLとセラーIDが一致しません');
  const username = parsed.username ?? value.confirmedUsername!;
  return sqlite().transaction(() => {
    const found = db()
      .select()
      .from(t.watchedSellers)
      .where(eq(t.watchedSellers.sellerKey, key(username)))
      .get()?.data;
    if (found) return { seller: found, created: false };
    if (db().select().from(t.watchedSellers).all().length >= 50)
      throw new AppError('セラー監視は50人まで登録できます');
    const at = now(),
      row = watchedSellerSchema.parse({
        id: randomUUID(),
        sellerUsername: username,
        sellerKey: key(username),
        sellerType: value.sellerType,
        identityVerification: value.confirmedUsername ? 'user_confirmed' : 'unknown',
        storeName: value.storeName ?? null,
        storeUrl: parsed.storeUrl,
        sellerCountry: null,
        feedbackPercentage: null,
        feedbackScore: null,
        tags: [...new Set(value.tags)],
        notes: value.notes,
        status: 'active',
        firstSeenAt: at,
        lastCheckedAt: null,
        lastSuccessfulCheckAt: null,
        lastError: null,
        partial: false,
        lastResultCount: 0,
        lastRequestCount: 0,
        createdAt: at,
        updatedAt: at,
      });
    db().insert(t.watchedSellers).values({ id: row.id, sellerKey: row.sellerKey, data: row }).run();
    return { seller: row, created: true };
  })();
}
export function editSeller(id: string, input: unknown) {
  const value = editInput.parse(input);
  if (value.storeUrl) {
    try {
      if (!parseSellerInput(value.storeUrl).needsConfirmation) throw new Error();
    } catch {
      throw new AppError('正規のeBayストアURLを入力してください');
    }
  }
  return sqlite().transaction(() => {
    const current = seller(id),
      sellerKey = value.sellerUsername ? key(value.sellerUsername) : current.sellerKey;
    if (
      sellerKey !== current.sellerKey &&
      (db().select().from(t.sellerListings).where(eq(t.sellerListings.sellerId, id)).get() ||
        db()
          .select()
          .from(t.sellerListingEvents)
          .where(eq(t.sellerListingEvents.sellerId, id))
          .get())
    )
      throw new AppError(
        '取得履歴のあるSeller IDは変更できません。別のセラーとして登録してください',
        409
      );
    const duplicate = db()
      .select()
      .from(t.watchedSellers)
      .where(eq(t.watchedSellers.sellerKey, sellerKey))
      .get();
    if (duplicate && duplicate.id !== id) throw new AppError('このSeller IDは登録済みです', 409);
    const updated = watchedSellerSchema.parse({
      ...current,
      ...value,
      sellerKey,
      identityVerification:
        sellerKey !== current.sellerKey ? 'user_confirmed' : current.identityVerification,
      tags: value.tags ? [...new Set(value.tags)] : current.tags,
      updatedAt: now(),
    });
    db()
      .update(t.watchedSellers)
      .set({ sellerKey, data: updated })
      .where(eq(t.watchedSellers.id, id))
      .run();
    return updated;
  })();
}
export function deleteSeller(id: string) {
  return sqlite().transaction(() => {
    seller(id);
    db().delete(t.sellerListingEvents).where(eq(t.sellerListingEvents.sellerId, id)).run();
    db().delete(t.sellerListings).where(eq(t.sellerListings.sellerId, id)).run();
    db().delete(t.watchedSellers).where(eq(t.watchedSellers.id, id)).run();
    return { deleted: true };
  })();
}
export function listSellerWatch() {
  const d = db();
  return {
    sellers: d
      .select()
      .from(t.watchedSellers)
      .all()
      .map((x) => x.data),
    listings: d
      .select()
      .from(t.sellerListings)
      .all()
      .map((x) => x.data),
    events: d
      .select()
      .from(t.sellerListingEvents)
      .all()
      .map((x) => x.data),
  };
}
const searchRow = z
  .object({
    ebayItemId: z.string().regex(/^\d{9,15}$/),
    title: z.string().min(1).max(300),
    url: z.string().regex(/^https:\/\/www\.ebay\.com\/itm\/\d{9,15}$/),
    price: z
      .string()
      .regex(/^\d{1,9}(\.\d{1,4})?$/)
      .nullable(),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .nullable(),
    condition: z.string().max(200).nullable(),
    category: z.string().max(120).nullable(),
    itemLocationCountry: z.string().max(80).nullable(),
    sellerUsername: sellerUsernameSchema,
    feedbackPercentage: z.number().min(0).max(100).nullable(),
    feedbackScore: z.number().int().nonnegative().nullable(),
    buyingOptions: z.array(z.string().max(80)).max(10),
    shipping: sellerListingSchema.shape.shipping.optional(),
    shippingCurrency: sellerListingSchema.shape.shippingCurrency.optional(),
    imageUrl: ebayImageUrlSchema.nullable().optional(),
    photoCount: sellerListingSchema.shape.photoCount.optional(),
    returnsAccepted: z.boolean().nullable().optional(),
  })
  .strict();
const refreshing = new Set<string>();
export async function refreshSeller(
  id: string,
  provider: Pick<EbayClient, 'searchSellerListings'> = ebay
) {
  const before = seller(id);
  if (refreshing.has(id)) throw new AppError('このセラーは取得中です', 409);
  if (before.status === 'paused') throw new AppError('一時停止中のセラーです', 409);
  refreshing.add(id);
  try {
    let results: Awaited<ReturnType<EbayClient['searchSellerListings']>>;
    try {
      results = await provider.searchSellerListings(before.sellerUsername);
    } catch (error) {
      const message =
        error instanceof AppError ? error.message : 'eBayのセラー商品を取得できませんでした';
      putSeller({ ...seller(id), lastCheckedAt: now(), lastError: message, updatedAt: now() });
      if (error instanceof AppError) throw error;
      throw new AppError(message, 502);
    }
    if (
      results.items.length > 300 ||
      results.total < results.items.length ||
      results.requestCount > 3
    )
      throw new AppError('eBayのセラー検索結果を確認できません', 502);
    const validated: SellerSearchItem[] = [];
    let localSkipped = 0;
    const ids = new Set<string>();
    for (const input of results.items) {
      const parsed = searchRow.safeParse(input);
      if (
        !parsed.success ||
        key(parsed.data.sellerUsername) !== before.sellerKey ||
        parsed.data.url !== `https://www.ebay.com/itm/${parsed.data.ebayItemId}`
      ) {
        localSkipped++;
        continue;
      }
      if (ids.has(parsed.data.ebayItemId)) {
        localSkipped++;
        continue;
      }
      ids.add(parsed.data.ebayItemId);
      validated.push(parsed.data);
    }
    const complete =
      results.complete &&
      localSkipped === 0 &&
      results.skipped === 0 &&
      validated.length === results.total;
    return sqlite().transaction(() => {
      const current = seller(id);
      if (current.sellerKey !== before.sellerKey)
        throw new AppError('Seller IDが変更されました。再取得してください', 409);
      const at = now(),
        existing = db()
          .select()
          .from(t.sellerListings)
          .where(eq(t.sellerListings.sellerId, id))
          .all()
          .map((x) => x.data),
        byId = new Map(existing.map((x) => [x.ebayItemId, x])),
        events: SellerListingEvent[] = [];
      const record = (
        row: SellerListing,
        kind: Exclude<SellerListingEvent['kind'], 'UNCHANGED'>
      ) => {
        const event = sellerListingEventSchema.parse({
          id: randomUUID(),
          sellerId: id,
          ebayItemId: row.ebayItemId,
          kind,
          capturedAt: at,
          title: row.title,
          url: row.url,
          price: row.price,
          currency: row.currency,
          condition: row.condition,
          category: row.category,
          sellerCountry: current.sellerCountry,
          canonicalCandidateKey: row.canonicalCandidateKey,
          identityConfidence: row.identityConfidence,
          rawRelevantFields: row.rawRelevantFields,
          shipping: row.shipping,
          shippingCurrency: row.shippingCurrency,
          previousPrice: row.previousPrice,
          previousCurrency: row.previousCurrency,
        });
        db()
          .insert(t.sellerListingEvents)
          .values({ id: event.id, sellerId: id, ebayItemId: row.ebayItemId, data: event })
          .run();
        events.push(event);
      };
      for (const x of validated) {
        const previous = byId.get(x.ebayItemId),
          candidate = sellerCandidate(x.title),
          kind = listingDifference(previous, x);
        const row = sellerListingSchema.parse({
          id: previous?.id ?? randomUUID(),
          sellerId: id,
          ebayItemId: x.ebayItemId,
          shipping: x.shipping ?? null,
          shippingCurrency: x.shippingCurrency ?? null,
          imageUrl: x.imageUrl ?? null,
          photoCount: x.photoCount ?? null,
          returnsAccepted: x.returnsAccepted ?? previous?.returnsAccepted ?? null,
          missingSince: null,
          previousPrice: previous?.price ?? null,
          previousCurrency: previous?.currency ?? null,
          titleStudy: studyTitle(x.title),
          descriptionStudy: previous?.descriptionStudy ?? null,
          savedReference: previous?.savedReference ?? null,
          title: x.title,
          url: x.url,
          price: x.price,
          currency: x.currency,
          condition: x.condition,
          category: x.category ?? candidate.category,
          itemLocationCountry: x.itemLocationCountry,
          firstSeenAt: previous?.firstSeenAt ?? at,
          lastSeenAt: at,
          status:
            previous?.status === 'IGNORED' || previous?.status === 'PROMOTED'
              ? previous.status
              : 'ACTIVE',
          lastEvent: kind,
          priceChangedAt:
            kind === 'PRICE_DOWN' || kind === 'PRICE_UP' ? at : (previous?.priceChangedAt ?? null),
          linkedProductId: previous?.linkedProductId ?? null,
          canonicalCandidateKey: candidate.key,
          identityConfidence: candidate.confidence,
          rawRelevantFields: { buyingOptions: x.buyingOptions },
          updatedAt: at,
        });
        if (previous) putListing(row);
        else
          db()
            .insert(t.sellerListings)
            .values({
              id: row.id,
              sellerId: id,
              ebayItemId: row.ebayItemId,
              linkedProductId: row.linkedProductId,
              data: row,
            })
            .run();
        if (kind !== 'UNCHANGED') record(row, kind);
      }
      if (complete)
        for (const row of existing)
          if (!ids.has(row.ebayItemId) && !listingIsMissing(row)) {
            const missing = putListing({
              ...row,
              missingSince: at,
              status:
                row.status === 'IGNORED' || row.status === 'PROMOTED' ? row.status : 'MISSING',
              lastEvent: 'MISSING',
              updatedAt: at,
            });
            record(missing, 'MISSING');
          }
      const lead = validated[0];
      const updated = putSeller({
        ...current,
        identityVerification: validated.length ? 'api_confirmed' : current.identityVerification,
        feedbackPercentage: lead?.feedbackPercentage ?? current.feedbackPercentage,
        feedbackScore: lead?.feedbackScore ?? current.feedbackScore,
        lastCheckedAt: at,
        lastSuccessfulCheckAt: complete ? at : current.lastSuccessfulCheckAt,
        lastError: validated.length
          ? null
          : complete
            ? '商品0件。未出品・市場範囲外・Seller ID不一致の可能性があります。IDの存在は確定できません'
            : null,
        partial: !complete,
        lastResultCount: validated.length,
        lastRequestCount: results.requestCount,
        updatedAt: at,
      });
      return {
        seller: updated,
        events,
        complete,
        count: validated.length,
        total: results.total,
        requestCount: results.requestCount,
        skipped: results.skipped + localSkipped,
      };
    })();
  } finally {
    refreshing.delete(id);
  }
}
export function setSellerListingStatus(id: string, status: 'IGNORED' | 'ACTIVE') {
  z.uuid().parse(id);
  return sqlite().transaction(() => {
    const row = db().select().from(t.sellerListings).where(eq(t.sellerListings.id, id)).get()?.data;
    if (!row) throw new AppError('セラー商品が見つかりません', 404);
    return putListing({
      ...row,
      missingSince: listingIsMissing(row) ? (row.missingSince ?? now()) : null,
      status,
      updatedAt: now(),
    });
  })();
}
export function saveSellerListingToWatchlist(id: string) {
  z.uuid().parse(id);
  return sqlite().transaction(() => {
    const row = db().select().from(t.sellerListings).where(eq(t.sellerListings.id, id)).get()?.data;
    if (!row) throw new AppError('セラー商品が見つかりません', 404);
    const owner = seller(row.sellerId),
      old = db()
        .select()
        .from(t.watchlist)
        .where(eq(t.watchlist.ebayItemId, row.ebayItemId))
        .get()?.data,
      at = now();
    if (!old && db().select().from(t.watchlist).all().length >= 10000)
      throw new AppError('ウォッチリストの保存上限に達しました');
    const item = watchlistItemSchema.parse({
      id: old?.id ?? randomUUID(),
      ebayItemId: row.ebayItemId,
      title: row.title,
      url: row.url,
      price: row.price,
      currency: row.currency,
      condition: row.condition,
      sellerUsername: owner.sellerUsername,
      sellerCountry: owner.sellerCountry,
      itemLocationCountry: row.itemLocationCountry,
      sellerFeedbackPercent: owner.feedbackPercentage,
      sellerFeedbackScore: owner.feedbackScore,
      buyingOptions: row.rawRelevantFields.buyingOptions,
      availability: listingIsMissing(row) ? 'unknown' : 'active',
      watchSource: old?.watchSource ?? 'manual_url',
      firstSeenAt: old?.firstSeenAt ?? at,
      lastSeenAt: at,
      importedAt: old?.importedAt ?? at,
      status: old?.status ?? 'reviewing',
      notes: old?.notes ?? '',
      linkedProductId: old?.linkedProductId ?? null,
    });
    if (old) db().update(t.watchlist).set({ data: item }).where(eq(t.watchlist.id, item.id)).run();
    else
      db()
        .insert(t.watchlist)
        .values({
          id: item.id,
          ebayItemId: item.ebayItemId,
          linkedProductId: item.linkedProductId,
          data: item,
        })
        .run();
    putListing({
      ...row,
      missingSince: listingIsMissing(row) ? (row.missingSince ?? at) : null,
      status: 'PROMOTED',
      linkedProductId: item.linkedProductId,
      updatedAt: at,
    });
    return item;
  })();
}

function listing(id: string) {
  z.uuid().parse(id);
  const row = db().select().from(t.sellerListings).where(eq(t.sellerListings.id, id)).get()?.data;
  if (!row) throw new AppError('セラー商品が見つかりません', 404);
  return row;
}
export async function researchSellerListing(
  id: string,
  input: unknown,
  provider: Pick<EbayClient, 'sellerListingResearch'> = ebay
) {
  const value = z
      .object({ description: z.string().min(1).max(100000).optional() })
      .strict()
      .parse(input),
    before = listing(id),
    owner = seller(before.sellerId);
  const manualDescription = value.description;
  if (manualDescription !== undefined)
    return sqlite().transaction(() =>
      putListing({
        ...listing(id),
        titleStudy: studyTitle(before.title),
        descriptionStudy: studyDescription(manualDescription, 'manual'),
        updatedAt: now(),
      })
    )();
  const result = await provider.sellerListingResearch(before.ebayItemId, owner.sellerUsername);
  return sqlite().transaction(() => {
    const current = listing(id);
    if (seller(current.sellerId).sellerKey !== owner.sellerKey)
      throw new AppError('Seller IDが変更されました', 409);
    return putListing({
      ...current,
      imageUrl: result.imageUrl ?? current.imageUrl,
      photoCount: result.photoCount ?? current.photoCount,
      returnsAccepted: result.returnsAccepted,
      shipping: result.shipping,
      shippingCurrency: result.shippingCurrency,
      titleStudy: studyTitle(current.title),
      descriptionStudy: studyDescription(result.description, 'api'),
      updatedAt: now(),
    });
  })();
}
export function saveListingReference(id: string) {
  return sqlite().transaction(() => {
    const row = listing(id),
      title = row.titleStudy ?? studyTitle(row.title),
      description = row.descriptionStudy;
    const savedReference = listingReferenceSchema.parse({
      savedAt: now(),
      titleStructure: title.structure,
      descriptionStructure: description?.sections ?? [],
      conditionPatterns: [
        ...title.flags,
        ...(description?.sections.filter((x) =>
          [
            'Exterior',
            'Optics',
            'Fungus',
            'Haze',
            'Dust',
            'Scratch',
            'Separation',
            'Aperture',
            'AF',
            'MF',
            'Operation',
          ].includes(x)
        ) ?? []),
      ].slice(0, 20),
      accessoryPatterns: description?.accessories ?? [],
      shippingPatterns: description?.shippingPatterns ?? [],
    });
    return putListing({ ...row, titleStudy: title, savedReference, updatedAt: now() });
  })();
}
export function removeListingReference(id: string) {
  return sqlite().transaction(() =>
    putListing({ ...listing(id), savedReference: null, updatedAt: now() })
  )();
}
