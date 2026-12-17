import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, sqlite } from './db';
import * as t from './schema';
import { AppError, createProduct } from './repository';
import { ebay, type EbayClient } from './ebay';
import { parseWatchlistPaste, watchlistIdentity, watchlistImportInput } from '../lib/watchlist';
import { watchlistItemSchema, type WatchlistItem } from '../lib/watchlist-schema';
import { productInput } from '../lib/model';
export function listWatchlist() {
  return db()
    .select()
    .from(t.watchlist)
    .all()
    .map((x) => x.data)
    .sort((a, b) => b.importedAt.localeCompare(a.importedAt));
}
function get(id: string) {
  z.uuid().parse(id);
  const row = db().select().from(t.watchlist).where(eq(t.watchlist.id, id)).get();
  if (!row) throw new AppError('ウォッチ商品が見つかりません', 404);
  return row.data;
}
function put(item: WatchlistItem) {
  db()
    .update(t.watchlist)
    .set({ linkedProductId: item.linkedProductId, data: watchlistItemSchema.parse(item) })
    .where(eq(t.watchlist.id, item.id))
    .run();
  return item;
}
export async function importWatchlist(
  input: unknown,
  provider: Pick<EbayClient, 'watchlistItems'> = ebay
) {
  const { text } = watchlistImportInput.parse(input);
  let parsed: ReturnType<typeof parseWatchlistPaste>;
  try {
    parsed = parseWatchlistPaste(text);
  } catch {
    throw new AppError('一度に20件・2万文字までのeBay商品URLを入力してください');
  }
  const results = parsed.items.length
    ? await provider.watchlistItems(parsed.items.map((x) => x.itemId))
    : [];
  const items: WatchlistItem[] = [],
    errors: { index?: number; itemId?: string; message: string; status?: number }[] = [
      ...parsed.errors,
    ];
  let updated = 0;
  for (const result of results) {
    if (!result.item) {
      errors.push({
        itemId: result.itemId,
        message: result.error ?? '商品を取得できませんでした',
        status: result.status,
      });
      continue;
    }
    const listing = result.item;
    sqlite().transaction(() => {
      const old = db()
          .select()
          .from(t.watchlist)
          .where(eq(t.watchlist.ebayItemId, listing.ebayItemId))
          .get()?.data,
        at = new Date().toISOString();
      if (!old && db().select().from(t.watchlist).all().length >= 10000)
        throw new AppError('ウォッチリストの保存上限に達しました');
      const item = watchlistItemSchema.parse({
        ...listing,
        id: old?.id ?? randomUUID(),
        watchSource: old?.watchSource ?? 'manual_url',
        firstSeenAt: old?.firstSeenAt ?? at,
        lastSeenAt: at,
        importedAt: old?.importedAt ?? at,
        status: old?.status ?? 'new',
        notes: old?.notes ?? '',
        linkedProductId: old?.linkedProductId ?? null,
      });
      if (old) {
        put(item);
        updated++;
      } else
        db()
          .insert(t.watchlist)
          .values({ id: item.id, ebayItemId: item.ebayItemId, linkedProductId: null, data: item })
          .run();
      items.push(item);
    })();
  }
  return { items, errors, updated, duplicates: parsed.duplicates };
}
export function updateWatchlist(id: string, input: unknown) {
  const value = z
    .object({
      status: watchlistItemSchema.shape.status.optional(),
      notes: watchlistItemSchema.shape.notes.optional(),
    })
    .strict()
    .parse(input);
  return sqlite().transaction(() => put({ ...get(id), ...value }))();
}
export function promoteWatchlist(id: string, input: unknown) {
  // Domestic costs may still be unknown when research starts. The active foreign price is never a domestic cost or Sold evidence.
  const value = z
    .object({
      category: productInput.shape.category,
      price: productInput.shape.price,
      domesticShipping: productInput.shape.domesticShipping,
    })
    .strict()
    .parse(input);
  return sqlite().transaction(() => {
    const item = get(id);
    if (item.linkedProductId) {
      const p = db()
        .select()
        .from(t.products)
        .where(eq(t.products.id, item.linkedProductId))
        .get()?.data;
      if (!p) throw new AppError('登録商品の参照を確認してください', 409);
      return { item, product: p };
    }
    const { draft } = watchlistIdentity(item.title);
    const product = createProduct({
      ...draft,
      ...value,
      url: '',
      notes: `eBayウォッチから調査を開始。国内仕入れ価格・送料・状態は未確認なら不明のままです。\n参考出品：${item.url}\n出品者表記の状態：${item.condition ?? '不明'}\n出品価格：${item.currency ?? '不明'} ${item.price ?? '不明'}（実売証拠ではありません）\n${item.notes}`,
      identityEvidence: '',
    });
    const saved = put({ ...item, linkedProductId: product.id, status: 'saved' });
    for (const row of db()
      .select()
      .from(t.sellerListings)
      .where(eq(t.sellerListings.ebayItemId, item.ebayItemId))
      .all()) {
      db()
        .update(t.sellerListings)
        .set({
          linkedProductId: product.id,
          data: {
            ...row.data,
            linkedProductId: product.id,
            status: 'PROMOTED',
            updatedAt: new Date().toISOString(),
          },
        })
        .where(eq(t.sellerListings.id, row.id))
        .run();
    }
    return { product, item: saved };
  })();
}
