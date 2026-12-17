import {
  watchedSellerSchema,
  sellerListingSchema,
  sellerListingEventSchema,
} from './seller-watch-schema';
import { watchlistItemSchema } from './watchlist-schema';
import { z } from 'zod';
import { localDateString, safeHttpUrl } from './safe';
import { demandObservation } from './demand';
import { cameraSchema, cameraStateSchema, operationCondition } from './camera';
import {
  marketSnapshotSchema,
  procurementSourceSchema,
  saleOutcomeSchema,
  treasureSchema,
} from './intelligence';

export const statuses = [
  '未調査',
  '調査中',
  '要確認',
  '監視中',
  '仕入れ候補',
  '見送り',
  '仕入れ済み',
  'eBay出品準備中',
  '出品中',
  '販売済み',
  '返品・キャンセル',
  '保留',
] as const;
export const conditions = ['中古・動作確認済み', '中古・未確認', '新品', '故障・部品取り'] as const;
export const identities = ['不明', '推定', '高確度', '確認済み', '要手動確認'] as const;
const text = (max = 2000) => z.string().trim().max(max);
export const money = z.string().regex(/^\d{1,9}(\.\d{1,4})?$/, '0以上の金額を入力してください');
const percent = z.number().finite().min(0).max(100);
export const safeUrl = z.union([z.literal(''), safeHttpUrl]);
export const isoDate = z.iso.datetime();
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => {
    const d = new Date(v);
    return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, '有効な日付を入力してください');
export const productInput = z
  .object({
    name: text(200).min(1, '商品名が必要です'),
    category: z.enum(['腕時計', '筆記具', 'カメラ・レンズ']),
    catalogId: cameraSchema.shape.id.optional(),
    cameraState: cameraStateSchema.optional(),
    brand: text(100),
    model: text(100),
    variant: text(300),
    condition: z.enum(conditions),
    price: money.nullable(),
    domesticShipping: money.nullable(),
    purchaseFee: money,
    url: safeUrl,
    notes: text(10000),
    identity: z.enum(identities),
    identityEvidence: text(3000),
    horizon: z.enum(['短期・90日以内', '長期・1年以内']),
    rarityEvidence: text(3000),
    rarityUrl: safeUrl,
    risk: z.number().int().min(0).max(25),
    riskNotes: text(3000),
    blocked: z.boolean(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (
      v.cameraState &&
      v.condition !== '新品' &&
      v.condition !== operationCondition(v.cameraState.operation)
    )
      ctx.addIssue({
        code: 'custom',
        message: '動作の選択と商品状態が一致しません',
        path: ['condition'],
      });
    if (v.identity === '確認済み' && (!v.model || !v.identityEvidence))
      ctx.addIssue({
        code: 'custom',
        message: '同定確認には型番と確認根拠が必要です',
        path: ['identityEvidence'],
      });
    if (v.risk > 0 && !v.riskNotes)
      ctx.addIssue({
        code: 'custom',
        message: 'リスクの根拠を記入してください',
        path: ['riskNotes'],
      });
  });
export type ProductInput = z.infer<typeof productInput>;
export const productSchema = productInput.safeExtend({
  id: z.uuid(),
  status: z.enum(statuses),
  createdAt: isoDate,
  updatedAt: isoDate,
  revision: z.number().int().positive(),
});
export type Product = z.infer<typeof productSchema>;
export const comparableInput = z
  .object({
    catalogId: cameraSchema.shape.id.optional(),
    cameraState: cameraStateSchema.optional(),
    title: text(300).min(1),
    brand: text(100),
    model: text(100),
    variant: text(300),
    condition: z.enum(conditions),
    kind: z.enum(['sold', 'active', 'completed_unsold']),
    match: z.enum(['同一・人間確認済み', '類似・参考', '不一致', '未確認']),
    price: money,
    shipping: money.nullable(),
    currency: z.enum(['USD', 'JPY', 'EUR', 'GBP']),
    priceConfirmed: z.boolean(),
    format: z.enum(['固定価格', 'オークション']),
    bestOffer: z.boolean(),
    bundle: z.boolean(),
    soldDate: z.union([day, z.literal('')]),
    sellerCountry: text(80),
    buyerCountry: text(80),
    url: safeUrl.refine((v) => v.length > 0, '出典URLが必要です'),
    sourceName: text(100).min(1),
    query: text(1000).min(1, '検索条件が必要です'),
    capturedAt: isoDate,
    evidence: text(5000).min(1, '確認した内容を記録してください'),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (
      v.cameraState &&
      v.condition !== '新品' &&
      v.condition !== operationCondition(v.cameraState.operation)
    )
      ctx.addIssue({
        code: 'custom',
        message: '動作の選択と商品状態が一致しません',
        path: ['condition'],
      });
    if (v.kind === 'sold' && !v.soldDate)
      ctx.addIssue({ code: 'custom', path: ['soldDate'], message: '販売日が必要です' });
    if (v.soldDate && v.soldDate > localDateString(new Date(v.capturedAt)))
      ctx.addIssue({
        code: 'custom',
        path: ['soldDate'],
        message: '販売日は取得日以前にしてください',
      });
  });
export type ComparableInput = z.infer<typeof comparableInput>;
export const comparableSchema = comparableInput.safeExtend({
  id: z.uuid(),
  productId: z.uuid(),
  sourceId: z.uuid(),
  createdAt: isoDate,
});
export type Comparable = z.infer<typeof comparableSchema>;
export const settingsSchema = z
  .object({
    fx: money.refine((v) => Number(v) > 0),
    fxDate: day,
    fxSource: text(500).min(1),
    ebayPercent: percent,
    internationalPercent: percent,
    paymentPercent: percent,
    advertisingPercent: percent,
    reservePercent: percent,
    feeTaxPercent: percent,
    fixedFeeUsd: money,
    internationalShipping: money,
    packaging: money,
    otherCosts: money,
    sellerDuty: money,
    targetProfit: money,
    monthlyTarget: money,
    feesIncludeBuyerTax: z.boolean(),
    ratesConfirmed: z.boolean(),
    feesSource: text(2000),
  })
  .strict()
  .superRefine((v, ctx) => {
    const effective =
      (v.ebayPercent + v.internationalPercent + v.paymentPercent + v.advertisingPercent) *
        (1 + v.feeTaxPercent / 100) +
      v.reservePercent;
    if (effective >= 95)
      ctx.addIssue({
        code: 'custom',
        message: '変動費率の合計が高すぎます',
        path: ['ebayPercent'],
      });
    if (v.ratesConfirmed && !v.feesSource)
      ctx.addIssue({
        code: 'custom',
        message: '確認元と適用条件を記入してください',
        path: ['feesSource'],
      });
  });
export type Settings = z.infer<typeof settingsSchema>;
export const defaultSettings: Settings = {
  fx: '150',
  fxDate: localDateString(),
  fxSource: '試算用の仮定。実レートではありません',
  ebayPercent: 13.6,
  internationalPercent: 1.35,
  paymentPercent: 0,
  advertisingPercent: 0,
  reservePercent: 5,
  feeTaxPercent: 0,
  fixedFeeUsd: '0.40',
  internationalShipping: '3000',
  packaging: '300',
  otherCosts: '0',
  sellerDuty: '0',
  targetProfit: '3000',
  monthlyTarget: '10000',
  feesIncludeBuyerTax: true,
  ratesConfirmed: false,
  feesSource: '',
};
export const shippingQuoteSchema = z
  .object({
    destination: text(100).min(1),
    weightGrams: z.number().int().min(1).max(100000),
    service: text(200).min(1),
    costYen: money,
    packagingYen: money,
    source: text(1000).min(1),
    confirmed: z.boolean(),
  })
  .strict();
export const scenarioSchema = z
  .object({
    saleUsd: money,
    buyerShippingUsd: money,
    buyerTaxUsd: money,
    priceEvidence: text(1000).min(1),
    priceSourceKind: z.enum(['active', 'sold', 'manual']).optional(),
    priceSourceId: z.uuid().optional(),
    shippingQuote: shippingQuoteSchema.optional(),
  })
  .strict();
export type Scenario = z.infer<typeof scenarioSchema>;
export const searchInput = z
  .object({
    query: text(1000).min(1),
    url: safeUrl.refine((v) => !!v),
    observedAt: isoDate,
    days: z.number().int().min(1).max(1095),
    soldCount: z.number().int().min(0).max(1000000),
    activeCount: z.number().int().min(0).max(1000000),
    complete: z.boolean(),
    notes: text(3000),
  })
  .strict();
export type SearchInput = z.infer<typeof searchInput>;
export const searchSchema = searchInput.extend({ id: z.uuid(), productId: z.uuid() });
export type Search = z.infer<typeof searchSchema>;
export const sourceSchema = z.object({
  id: z.uuid(),
  productId: z.uuid(),
  type: z.enum(['手入力', '市場事例', '画像']),
  url: safeUrl,
  query: z.string(),
  capturedAt: isoDate,
  raw: z.string().max(100000),
  fileHash: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .nullable(),
});
export type Source = z.infer<typeof sourceSchema>;
export const historySchema = z.object({
  id: z.uuid(),
  productId: z.uuid(),
  at: isoDate,
  action: z.string(),
  from: z.string(),
  to: z.string(),
  reason: z.string(),
});
export type History = z.infer<typeof historySchema>;
export const assertionSchema = z.object({
  id: z.uuid(),
  productId: z.uuid(),
  sourceId: z.uuid(),
  field: z.string(),
  value: z.string(),
  origin: z.enum(['user', 'ai', 'ocr']),
  verification: z.enum(identities),
  at: isoDate,
});
export type Assertion = z.infer<typeof assertionSchema>;
export const analysisSchema = z.object({
  id: z.uuid(),
  productId: z.uuid(),
  at: isoDate,
  version: z.literal('1.0'),
  input: z.record(z.string(), z.unknown()),
  output: z.record(z.string(), z.unknown()),
});
export type Analysis = z.infer<typeof analysisSchema>;
export const researchInput = z
  .object({
    name: text(200).min(1),
    brand: text(100),
    model: text(100),
    variant: text(300),
    category: z.enum(['腕時計', '筆記具', 'カメラ・レンズ']).nullable(),
    condition: z.enum(conditions).nullable(),
    price: money.nullable(),
    domesticShipping: money.nullable(),
    url: safeUrl,
    bundle: z.boolean().nullable(),
    referenceProductId: z.uuid().nullable(),
    useReference: z.boolean(),
    stage: z.enum(['未選別', '詳しく調べる', '見送り']),
  })
  .strict();
export type ResearchInput = z.infer<typeof researchInput>;
export const researchSchema = researchInput.extend({
  id: z.uuid(),
  revision: z.number().int().positive(),
  fingerprint: z.string().min(1).max(3000),
  raw: text(10000),
  query: text(1000),
  searchUrl: safeUrl,
  capturedAt: isoDate,
  updatedAt: isoDate,
  productId: z.uuid().nullable(),
});
export type ResearchCandidate = z.infer<typeof researchSchema>;
export const marketProfileInput = z
  .object({
    brand: text(100).min(1),
    model: text(100).min(1),
    category: productInput.shape.category,
    variant: text(300),
    condition: z.enum(conditions),
    cameraState: cameraStateSchema.optional(),
    notes: text(3000),
    rarityEvidence: text(3000),
    rarityUrl: safeUrl,
  })
  .strict()
  .superRefine((v, ctx) => {
    if (
      v.cameraState &&
      v.condition !== '新品' &&
      v.condition !== operationCondition(v.cameraState.operation)
    )
      ctx.addIssue({
        code: 'custom',
        path: ['condition'],
        message: '動作と商品状態を一致させてください',
      });
  });
export type MarketProfileInput = z.infer<typeof marketProfileInput>;
export const marketProfileSchema = marketProfileInput.safeExtend({
  id: z.uuid(),
  revision: z.number().int().positive(),
  createdAt: isoDate,
  updatedAt: isoDate,
  sources: z.array(sourceSchema).max(2000),
  comparables: z.array(comparableSchema).max(500),
});
export type MarketProfile = z.infer<typeof marketProfileSchema>;
export const datasetSchema = z
  .object({
    watchedSellers: z.array(watchedSellerSchema).max(100).default([]),
    sellerListings: z.array(sellerListingSchema).max(50000).default([]),
    sellerListingEvents: z.array(sellerListingEventSchema).max(200000).default([]),
    watchlist: z.array(watchlistItemSchema).max(10000).default([]),
    marketSnapshots: z.array(marketSnapshotSchema).max(50000).default([]),
    treasures: z.array(treasureSchema).max(10000).default([]),
    procurementSources: z.array(procurementSourceSchema).max(10000).default([]),
    saleOutcomes: z.array(saleOutcomeSchema).max(10000).default([]),
    demandObservations: z.array(demandObservation).max(10000).default([]),
    marketProfiles: z.array(marketProfileSchema).max(2000).default([]),
    cameraCatalog: z.array(cameraSchema).max(10000).default([]),
    products: z.array(productSchema).max(10000),
    comparables: z.array(comparableSchema).max(100000),
    sources: z.array(sourceSchema).max(100000),
    history: z.array(historySchema).max(100000),
    assertions: z.array(assertionSchema).max(100000),
    searches: z.array(searchSchema).max(100000),
    analyses: z.array(analysisSchema).max(50000),
    research: z.array(researchSchema).max(10000).default([]),
    settings: settingsSchema,
  })
  .strict();
export type Dataset = z.infer<typeof datasetSchema>;
export const emptyProduct: ProductInput = {
  name: '',
  category: '腕時計',
  brand: '',
  model: '',
  variant: '',
  condition: '中古・未確認',
  price: null,
  domesticShipping: null,
  purchaseFee: '0',
  url: '',
  notes: '',
  identity: '不明',
  identityEvidence: '',
  horizon: '短期・90日以内',
  rarityEvidence: '',
  rarityUrl: '',
  risk: 0,
  riskNotes: '',
  blocked: false,
};
