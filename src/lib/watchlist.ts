import { z } from 'zod';
import { extractScreenshot } from './screenshot';
import { canonicalProductKey, productMatchConfidence } from './intelligence';
import { emptyProduct, type Product } from './model';
import { hasUnsafeUrlChars } from './safe';
import { ebayItemIdSchema, type WatchlistItem } from './watchlist-schema';
export { watchlistItemSchema, type WatchlistItem } from './watchlist-schema';
const domains = new Set([
  'ebay.com',
  'ebay.co.uk',
  'ebay.de',
  'ebay.fr',
  'ebay.it',
  'ebay.es',
  'ebay.ca',
  'ebay.com.au',
  'ebay.at',
  'ebay.be',
  'ebay.ch',
  'ebay.ie',
  'ebay.nl',
  'ebay.pl',
]);
export function parseEbayItemUrl(raw: string) {
  if (raw.length > 2048 || hasUnsafeUrlChars(raw))
    throw new Error('正規のeBay商品URLを入力してください');
  const u = new URL(raw);
  if (
    !['https:', 'http:'].includes(u.protocol) ||
    u.username ||
    u.password ||
    u.port ||
    !domains.has(u.hostname.replace(/^www\./, ''))
  )
    throw new Error('正規のeBay商品URLを入力してください');
  const match = u.pathname.match(/^\/itm\/(?:[^/]+\/)?(\d{9,15})\/?$/);
  if (!match) throw new Error('eBayの商品ページURLを入力してください');
  const itemId = ebayItemIdSchema.parse(match[1]);
  return { itemId, url: `https://www.ebay.com/itm/${itemId}` };
}
export const watchlistImportInput = z
  .object({ text: z.string().trim().min(1).max(20000) })
  .strict();
export function parseWatchlistPaste(text: string) {
  watchlistImportInput.parse({ text });
  const urls = text.match(/[a-z][a-z\d+.-]*:[^\s<>"'）)\]]+/gi) ?? [];
  if (urls.length > 20) throw new Error('一度に20件まで取り込めます');
  const items: ReturnType<typeof parseEbayItemUrl>[] = [],
    errors: { index: number; message: string }[] = [];
  let duplicates = 0;
  if (!urls.length) errors.push({ index: 1, message: 'eBayの商品URLが見つかりません' });
  urls.forEach((url, index) => {
    try {
      const x = parseEbayItemUrl(url);
      if (items.some((i) => i.itemId === x.itemId)) duplicates++;
      else items.push(x);
    } catch {
      errors.push({ index: index + 1, message: '正規のeBay商品URLではありません' });
    }
  });
  return { items, errors, duplicates };
}
export function watchlistIdentity(title: string) {
  const candidates = extractScreenshot({
    engine: 'ebay-title',
    lines: [{ text: title, confidence: 1, x: 0, y: 0, width: 1, height: 1 }],
  }).candidates;
  const one = (field: string) => {
    const values = [...new Set(candidates.filter((x) => x.field === field).map((x) => x.value))];
    return values.length === 1 ? values[0] : '';
  };
  const brand = one('brand'),
    model = one('model'),
    category = one('category') as Product['category'] | '';
  const draft = {
    ...emptyProduct,
    name: title.slice(0, 200),
    brand,
    model,
    variant: '',
    category: category || emptyProduct.category,
    identity: model ? ('推定' as const) : ('不明' as const),
  };
  return {
    draft,
    category: category || null,
    match: productMatchConfidence(draft as Product),
    canonicalKey: brand && model ? canonicalProductKey(draft) : null,
  };
}
export function watchlistSellers(items: WatchlistItem[]) {
  const grouped = new Map<string, WatchlistItem[]>();
  for (const item of items) {
    if (!item.sellerUsername) continue;
    const key = item.sellerUsername.toLowerCase();
    grouped.set(key, [...(grouped.get(key) ?? []), item]);
  }
  return [...grouped.values()].map((rows) => {
    const prices = new Map<string, number[]>();
    for (const x of rows)
      if (x.price !== null && x.currency)
        prices.set(x.currency, [...(prices.get(x.currency) ?? []), Number(x.price)]);
    const inferred = rows.map((x) => watchlistIdentity(x.title));
    return {
      username: rows[0].sellerUsername!,
      items: rows,
      count: rows.length,
      countries: [...new Set(rows.flatMap((x) => (x.sellerCountry ? [x.sellerCountry] : [])))],
      shipsFromJapan: rows.filter((x) => x.itemLocationCountry === 'JP').length,
      priceRanges: [...prices].map(([currency, values]) => ({
        currency,
        min: Math.min(...values),
        max: Math.max(...values),
      })),
      inferredBrands: [...new Set(inferred.map((x) => x.draft.brand).filter(Boolean))],
      inferredCategories: [...new Set(inferred.map((x) => x.category).filter(Boolean))],
    };
  });
}
export function sellerSignals(items: WatchlistItem[]) {
  const grouped = new Map<string, { canonicalKey: string; name: string; sellers: Set<string> }>();
  for (const x of items) {
    const identity = watchlistIdentity(x.title);
    if (!identity.canonicalKey || !x.sellerUsername) continue;
    const row = grouped.get(identity.canonicalKey) ?? {
      canonicalKey: identity.canonicalKey,
      name: `${identity.draft.brand} ${identity.draft.model}`,
      sellers: new Set<string>(),
    };
    row.sellers.add(x.sellerUsername.toLowerCase());
    grouped.set(identity.canonicalKey, row);
  }
  return [...grouped.values()].map((x) => ({
    ...x,
    sellers: [...x.sellers],
    count: x.sellers.size,
    basis: 'タイトルからの推定' as const,
  }));
}
