import { z } from 'zod';
import Decimal from 'decimal.js';
import { quantile, normalizeModel } from './domain';
import { localDateString } from './safe';
import { parseSoldText } from './sold-import';
import type { SellerListingEvent } from './seller-watch-schema';

export * from './seller-sales-schema';
import type { SellerSaleEvidence } from './seller-sales-schema';

export function saleDateBoundsError(
  v: Pick<SellerSaleEvidence, 'soldDate' | 'retrievedAt'>,
  now = new Date()
) {
  if (Date.parse(v.retrievedAt) > now.getTime()) return '取得日時を未来にはできません';
  if (
    v.soldDate &&
    (v.soldDate > localDateString(now) || v.soldDate > localDateString(new Date(v.retrievedAt)))
  )
    return '販売日は取得日以前にしてください';
  return null;
}

/** Extraction only supplies an editable draft; it never checks confirmation boxes. */
export function sellerSaleDraft(text: string) {
  return parseSoldText(text).map((row) => ({
    row,
    ebayItemId: row.url.match(/\/itm\/(\d{9,15})/)?.[1] ?? '',
  }));
}

export function sellerSalesStats(
  events: SellerListingEvent[],
  sellerId: string,
  startDate: string,
  endDate: string
) {
  if (
    !z.iso.date().safeParse(startDate).success ||
    !z.iso.date().safeParse(endDate).success ||
    startDate > endDate
  )
    throw new Error('集計期間を確認してください');
  const scope = events.filter(
    (e) => e.sellerId === sellerId && e.kind === 'SALE_EVIDENCE' && e.saleEvidence
  );
  // Keep unknown dates visible as unresolved evidence, not as dated transactions.
  const excluded = scope.filter((e) => e.saleEvidence!.excluded);
  const pending = scope.filter(
    (e) =>
      !e.saleEvidence!.excluded &&
      (!e.saleEvidence!.sellerConfirmed ||
        !e.saleEvidence!.saleConfirmed ||
        !e.saleEvidence!.soldDate)
  );
  const seen = new Set<string>();
  const sales = scope.filter((e) => {
    const v = e.saleEvidence!;
    if (
      v.excluded ||
      !v.saleConfirmed ||
      !v.sellerConfirmed ||
      !v.soldDate ||
      v.soldDate < startDate ||
      v.soldDate > endDate ||
      seen.has(v.evidenceKey)
    )
      return false;
    seen.add(v.evidenceKey);
    return true;
  });
  const days = Math.round((Date.parse(endDate) - Date.parse(startDate)) / 86400000) + 1;
  const group = (rows: SellerListingEvent[]) => {
    const byCurrency = new Map<string, SellerListingEvent[]>();
    for (const e of rows) {
      const v = e.saleEvidence!;
      if (!v.priceConfirmed || v.actualPrice === null || !v.currency) continue;
      const bucket = byCurrency.get(v.currency) ?? [];
      bucket.push(e);
      byCurrency.set(v.currency, bucket);
    }
    return [...byCurrency].map(([currency, bucket]) => {
      const values = bucket.map((e) => Number(e.saleEvidence!.actualPrice));
      const knownQuantity = bucket.filter((e) => e.saleEvidence!.quantity !== null);
      const subtotal = knownQuantity.reduce(
        (sum, e) =>
          sum.plus(new Decimal(e.saleEvidence!.actualPrice!).times(e.saleEvidence!.quantity!)),
        new Decimal(0)
      );
      return {
        currency,
        pricedRecords: bucket.length,
        median: quantile(values, 0.5),
        average: values
          .reduce((sum, x) => sum.plus(x), new Decimal(0))
          .div(values.length)
          .toNumber(),
        min: Math.min(...values),
        max: Math.max(...values),
        knownQuantityRevenue: subtotal.toNumber(),
        unknownQuantityRecords: bucket.length - knownQuantity.length,
      };
    });
  };
  const products = new Map<
    string,
    { brand: string; model: string; variant: string; condition: string; rows: SellerListingEvent[] }
  >();
  for (const e of sales) {
    const v = e.saleEvidence!;
    if (!v.identityConfirmed) continue;
    const key = [v.brand, v.model, v.variant, v.condition].map(normalizeModel).join('|');
    const bucket = products.get(key) ?? {
      brand: v.brand,
      model: v.model,
      variant: v.variant,
      condition: v.condition,
      rows: [],
    };
    bucket.rows.push(e);
    products.set(key, bucket);
  }
  return {
    startDate,
    endDate,
    days,
    sales,
    pending,
    excluded,
    count: sales.length,
    per30Days: (sales.length / days) * 30,
    knownQuantity: sales.reduce((n, e) => n + (e.saleEvidence!.quantity ?? 0), 0),
    unknownQuantityRecords: sales.filter((e) => e.saleEvidence!.quantity === null).length,
    currencies: group(sales),
    products: [...products.values()]
      .map((p) => ({
        ...p,
        count: p.rows.length,
        share: p.rows.length / Math.max(sales.length, 1),
        currencies: group(p.rows),
      }))
      .sort((a, b) => b.count - a.count),
  };
}
