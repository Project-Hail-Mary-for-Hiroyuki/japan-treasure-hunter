import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, sqlite } from './db';
import * as t from './schema';
import {
  AppError,
  getSettings,
  listProducts,
  productAnalyses,
  productComparables,
  productSearches,
} from './repository';
import {
  canonicalProductKey,
  existingMarketResearchProvider,
  manualMarketSnapshotInput,
  marketIntelligence,
  profitIntelligence,
  procurementSourceSchema,
  scoreProcurementSource,
  type MarketSnapshot,
  type ProcurementSource,
  type Treasure,
} from '../lib/intelligence';
import { safeUrl, scenarioSchema } from '../lib/model';

const now = () => new Date().toISOString();
function product(id: string) {
  const p = db().select().from(t.products).where(eq(t.products.id, id)).get()?.data;
  if (!p) throw new AppError('商品が見つかりません', 404);
  return p;
}

export function saveMarketSnapshot(productId: string) {
  return sqlite().transaction(() => {
    const p = product(productId),
      metrics = existingMarketResearchProvider.getProductResearch(
        p,
        productComparables(productId),
        productSearches(productId)
      ),
      item: MarketSnapshot = {
        id: randomUUID(),
        productId,
        provider: existingMarketResearchProvider.kind,
        retrievedAt: metrics.retrievedAt,
        query: metrics.query,
        productIdentity: metrics.productIdentity,
        sourceUrl: '',
        evidence: '既存の確認済み事例と検索件数を再集計',
        metrics: {
          soldCount: metrics.soldCount,
          activeListingCount: metrics.activeListingCount,
          sellThroughRate: metrics.sellThroughRate,
          medianSoldPrice: metrics.medianSoldPrice,
          averageSoldPrice: metrics.averageSoldPrice,
          p25SoldPrice: metrics.p25SoldPrice,
          p75SoldPrice: metrics.p75SoldPrice,
          minSoldPrice: metrics.minSoldPrice,
          maxSoldPrice: metrics.maxSoldPrice,
          averageShipping: metrics.averageShipping,
          lastSoldDate: metrics.lastSoldDate,
          sampleSize: metrics.sampleSize,
          dataSource: metrics.dataSource,
        },
      };
    db().insert(t.marketSnapshots).values({ id: item.id, productId, data: item }).run();
    return item;
  })();
}

export function saveManualMarketSnapshot(productId: string, input: unknown) {
  const p = product(productId),
    v = manualMarketSnapshotInput.parse(input),
    retrievedAt = now();
  const item: MarketSnapshot = {
    id: randomUUID(),
    productId,
    provider: 'Manual Import',
    retrievedAt,
    query: v.query,
    productIdentity: canonicalProductKey(p),
    sourceUrl: v.sourceUrl,
    evidence: v.evidence,
    metrics: {
      soldCount: v.soldCount,
      activeListingCount: v.activeListingCount,
      sellThroughRate: v.sellThroughPercent === null ? null : v.sellThroughPercent / 100,
      medianSoldPrice: v.medianSoldPrice,
      averageSoldPrice: v.averageSoldPrice,
      p25SoldPrice: v.p25SoldPrice,
      p75SoldPrice: v.p75SoldPrice,
      minSoldPrice: v.minSoldPrice,
      maxSoldPrice: v.maxSoldPrice,
      averageShipping: v.averageShipping,
      lastSoldDate: v.lastSoldDate,
      sampleSize: 0,
      dataSource: 'eBay Product Research（ユーザー確認・手動記録）',
    },
  };
  db().insert(t.marketSnapshots).values({ id: item.id, productId, data: item }).run();
  return item;
}

function latestScenario(productId: string) {
  const latest = productAnalyses(productId).sort((a, b) => b.at.localeCompare(a.at))[0];
  const parsed = scenarioSchema.safeParse(latest?.input.scenario);
  return parsed.success
    ? parsed.data
    : { saleUsd: '0', buyerShippingUsd: '0', buyerTaxUsd: '0', priceEvidence: 'Treasure再確認用' };
}
export function saveTreasure(productId: string) {
  return sqlite().transaction(() => {
    const p = product(productId),
      key = canonicalProductKey(p);
    if (!p.brand || !p.model) throw new AppError('Treasure Listにはメーカーと型番の確認が必要です');
    const comparables = productComparables(productId),
      searches = productSearches(productId),
      snapshots = db()
        .select()
        .from(t.marketSnapshots)
        .where(eq(t.marketSnapshots.productId, productId))
        .all()
        .map((x) => x.data),
      existing = db().select().from(t.treasures).where(eq(t.treasures.canonicalKey, key)).get(),
      stats = marketIntelligence(p, comparables, searches, snapshots),
      profits = profitIntelligence(p, getSettings(), latestScenario(productId), comparables),
      at = now();
    const item: Treasure = {
      id: existing?.id ?? randomUUID(),
      productId: p.id,
      canonicalKey: key,
      name: p.name,
      brand: p.brand,
      model: p.model,
      variant: p.variant,
      historicalEbayMedian: stats.medianSoldPrice,
      historicalDomesticPrice: p.price === null ? null : Number(p.price),
      maxBuyPrice: profits.buyLimit,
      buyLimitBasis: 'target_profit',
      expectedProfit: profits.expectedProfit,
      soldCount: stats.soldCount,
      lastCheckedAt: at,
      createdAt: existing?.data.createdAt ?? at,
    };
    if (existing)
      db()
        .update(t.treasures)
        .set({ productId: p.id, canonicalKey: key, data: item })
        .where(eq(t.treasures.id, existing.id))
        .run();
    else
      db()
        .insert(t.treasures)
        .values({ id: item.id, productId: p.id, canonicalKey: key, data: item })
        .run();
    return item;
  })();
}

export function recheckTreasure(id: string) {
  const row = db().select().from(t.treasures).where(eq(t.treasures.id, id)).get();
  if (!row) throw new AppError('Treasureが見つかりません', 404);
  return saveTreasure(row.productId);
}

const sourceInput = z
  .object({
    productId: z.uuid(),
    marketplace: z.string().trim().min(1).max(100),
    sellerOrShopName: z.string().trim().min(1).max(200),
    sellerOrShopUrl: safeUrl.refine((v) => !!v, '仕入れ先URLが必要です'),
    successfulPurchaseCount: z.number().int().min(0).max(100000).default(0),
    successfulSaleCount: z.number().int().min(0).max(100000).default(0),
    actualProfitTotal: z.number().finite().default(0),
    problemCount: z.number().int().min(0).max(100000).default(0),
    notes: z.string().max(5000).default(''),
  })
  .strict();
export function saveProcurementSource(input: unknown) {
  const v = sourceInput.parse(input);
  product(v.productId);
  return sqlite().transaction(() => {
    const rows = db().select().from(t.procurementSources).all(),
      existing = rows.find((x) => x.data.sellerOrShopUrl === v.sellerOrShopUrl),
      at = now(),
      productIds = [...new Set([...(existing?.data.productIds ?? []), v.productId])];
    const base: ProcurementSource = {
      id: existing?.id ?? randomUUID(),
      marketplace: v.marketplace,
      sellerOrShopName: v.sellerOrShopName,
      sellerOrShopUrl: v.sellerOrShopUrl,
      firstSeenAt: existing?.data.firstSeenAt ?? at,
      lastSeenAt: at,
      productIds,
      successfulPurchaseCount: v.successfulPurchaseCount,
      successfulSaleCount: v.successfulSaleCount,
      actualProfitTotal: v.actualProfitTotal,
      problemCount: v.problemCount,
      notes: v.notes,
      sourceScore: 50,
      sourceConfidence: 'Low',
    };
    const scored = scoreProcurementSource(base, listProducts()),
      item = procurementSourceSchema.parse({
        ...base,
        sourceScore: scored.score,
        sourceConfidence: scored.confidence,
      });
    if (existing)
      db()
        .update(t.procurementSources)
        .set({ data: item })
        .where(eq(t.procurementSources.id, existing.id))
        .run();
    else db().insert(t.procurementSources).values({ id: item.id, data: item }).run();
    return item;
  })();
}

export function saveSaleOutcome(productId: string, input: unknown) {
  product(productId);
  const v = z
      .object({
        actualSalePrice: z.number().finite().nonnegative().nullable(),
        actualProfit: z.number().finite().nullable(),
        soldAt: z.iso.datetime().nullable(),
      })
      .strict()
      .parse(input),
    at = now();
  return sqlite().transaction(() => {
    const existing = db()
      .select()
      .from(t.saleOutcomes)
      .where(eq(t.saleOutcomes.productId, productId))
      .get();
    const item = {
      id: existing?.id ?? randomUUID(),
      productId,
      ...v,
      createdAt: existing?.data.createdAt ?? at,
      updatedAt: at,
    };
    if (existing)
      db()
        .update(t.saleOutcomes)
        .set({ data: item })
        .where(eq(t.saleOutcomes.id, existing.id))
        .run();
    else db().insert(t.saleOutcomes).values({ id: item.id, productId, data: item }).run();
    return item;
  })();
}
