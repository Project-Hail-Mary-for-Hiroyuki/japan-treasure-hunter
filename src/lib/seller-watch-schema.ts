import { z } from 'zod';
import { hasUnsafeUrlChars, safeHttpUrl } from './safe';
import { sellerSaleEvidenceSchema } from './seller-sales-schema';
import { titleStudySchema, descriptionStudySchema, listingReferenceSchema } from './listing-study';
export const sellerTypes = ['sourcing', 'competitor', 'reference'] as const;
export const sellerTypeSchema = z.enum(sellerTypes);
export type SellerType = z.infer<typeof sellerTypeSchema>;
export const sellerTypeLabels = {
  sourcing: '仕入れ監視',
  competitor: '競合',
  reference: '参考セラー',
};
export const ebayImageUrlSchema = z
  .string()
  .max(2048)
  .refine((value) => {
    try {
      const u = new URL(value);
      return (
        u.protocol === 'https:' &&
        !u.username &&
        !u.password &&
        !u.port &&
        (u.hostname === 'i.ebayimg.com' ||
          u.hostname === 'i1.ebayimg.com' ||
          u.hostname === 'i2.ebayimg.com')
      );
    } catch {
      return false;
    }
  }, 'eBay画像URLが不正です');
export const sellerUsernameSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/, 'eBayのセラーIDを確認してください');
const sellerUrlHosts = new Set([
  'ebay.com',
  'ebay.co.uk',
  'ebay.de',
  'ebay.fr',
  'ebay.it',
  'ebay.es',
  'ebay.ca',
  'ebay.com.au',
]);
export function parseSellerInput(raw: string) {
  const input = raw.trim();
  if (input.length > 2048) throw new Error('入力が長すぎます');
  if (!input.includes('://'))
    return {
      username: sellerUsernameSchema.parse(input),
      storeUrl: null,
      needsConfirmation: false,
    };
  if (hasUnsafeUrlChars(input)) throw new Error('正規のeBayセラーURLを入力してください');
  const u = new URL(input);
  if (
    u.protocol !== 'https:' ||
    u.username ||
    u.password ||
    u.port ||
    !sellerUrlHosts.has(u.hostname.replace(/^www\./, ''))
  )
    throw new Error('正規のeBayセラーURLを入力してください');
  const usr = u.pathname.match(/^\/usr\/([A-Za-z0-9_.-]{1,64})\/?$/);
  if (usr)
    return {
      username: sellerUsernameSchema.parse(usr[1]),
      storeUrl: null,
      needsConfirmation: false,
    };
  const store = u.pathname.match(/^\/str\/([A-Za-z0-9_.-]{1,100})\/?$/);
  if (store)
    return {
      username: null,
      storeUrl: `https://www.ebay.com/str/${store[1]}`,
      needsConfirmation: true,
    };
  throw new Error('eBayのセラーページURLを入力してください');
}
export type SellerStatus = 'active' | 'paused';
export const watchedSellerSchema = z
  .object({
    id: z.uuid(),
    sellerType: sellerTypeSchema.default('sourcing'),
    identityVerification: z.enum(['unknown', 'user_confirmed', 'api_confirmed']).default('unknown'),
    sellerUsername: sellerUsernameSchema,
    sellerKey: z.string().min(1).max(64),
    storeName: z.string().max(200).nullable(),
    storeUrl: safeHttpUrl.nullable(),
    sellerCountry: z.string().max(80).nullable(),
    feedbackPercentage: z.number().min(0).max(100).nullable(),
    feedbackScore: z.number().int().nonnegative().nullable(),
    tags: z.array(z.string().trim().min(1).max(40)).max(12),
    notes: z.string().max(5000),
    status: z.enum(['active', 'paused']),
    firstSeenAt: z.iso.datetime(),
    lastCheckedAt: z.iso.datetime().nullable(),
    lastSuccessfulCheckAt: z.iso.datetime().nullable(),
    lastError: z.string().max(300).nullable(),
    partial: z.boolean(),
    lastResultCount: z.number().int().nonnegative(),
    lastRequestCount: z.number().int().nonnegative(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .strict();
export type WatchedSeller = z.infer<typeof watchedSellerSchema>;
export const listingEventKinds = [
  'NEW',
  'UNCHANGED',
  'PRICE_DOWN',
  'PRICE_UP',
  'MISSING',
  'RETURNED',
  'DETAIL_CHANGED',
] as const;
export type ListingEventKind = (typeof listingEventKinds)[number];
export const sellerListingSchema = z
  .object({
    id: z.uuid(),
    shipping: z
      .string()
      .regex(/^\d{1,9}(\.\d{1,4})?$/)
      .nullable()
      .default(null),
    shippingCurrency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .nullable()
      .default(null),
    imageUrl: ebayImageUrlSchema.nullable().default(null),
    photoCount: z.number().int().nonnegative().nullable().default(null),
    returnsAccepted: z.boolean().nullable().default(null),
    missingSince: z.iso.datetime().nullable().default(null),
    previousPrice: z
      .string()
      .regex(/^\d{1,9}(\.\d{1,4})?$/)
      .nullable()
      .default(null),
    previousCurrency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .nullable()
      .default(null),
    titleStudy: titleStudySchema.nullable().default(null),
    descriptionStudy: descriptionStudySchema.nullable().default(null),
    savedReference: listingReferenceSchema.nullable().default(null),
    sellerId: z.uuid(),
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
    firstSeenAt: z.iso.datetime(),
    lastSeenAt: z.iso.datetime(),
    status: z.enum(['ACTIVE', 'MISSING', 'IGNORED', 'PROMOTED']),
    lastEvent: z.enum(listingEventKinds),
    priceChangedAt: z.iso.datetime().nullable(),
    linkedProductId: z.uuid().nullable(),
    canonicalCandidateKey: z.string().nullable(),
    identityConfidence: z.enum(['High', 'Medium', 'Low']).nullable(),
    rawRelevantFields: z.object({ buyingOptions: z.array(z.string()).max(10) }),
    updatedAt: z.iso.datetime(),
  })
  .strict();
export type SellerListing = z.infer<typeof sellerListingSchema>;
export const sellerListingEventSchema = z
  .object({
    id: z.uuid(),
    sellerId: z.uuid(),
    ebayItemId: z.string().regex(/^\d{9,15}$/),
    kind: z.enum([...listingEventKinds, 'SALE_EVIDENCE']).exclude(['UNCHANGED']),
    shipping: z.string().nullable().default(null),
    shippingCurrency: z.string().nullable().default(null),
    previousPrice: z.string().nullable().default(null),
    previousCurrency: z.string().nullable().default(null),
    capturedAt: z.iso.datetime(),
    title: z.string().min(1).max(300),
    url: z.string().regex(/^https:\/\/www\.ebay\.com\/itm\/\d{9,15}$/),
    price: z.string().nullable(),
    currency: z.string().nullable(),
    condition: z.string().nullable(),
    category: z.string().nullable(),
    sellerCountry: z.string().nullable(),
    canonicalCandidateKey: z.string().nullable(),
    identityConfidence: z.enum(['High', 'Medium', 'Low']).nullable(),
    saleEvidence: sellerSaleEvidenceSchema.optional(),
    saleRevisions: z.array(sellerSaleEvidenceSchema).max(20).optional(),
    rawRelevantFields: z.object({ buyingOptions: z.array(z.string()).max(10) }),
  })
  .strict()
  .superRefine((v, c) => {
    if ((v.kind === 'SALE_EVIDENCE') !== !!v.saleEvidence)
      c.addIssue({ code: 'custom', message: '販売証拠とイベント種別が一致しません' });
  });
export type SellerListingEvent = z.infer<typeof sellerListingEventSchema>;
