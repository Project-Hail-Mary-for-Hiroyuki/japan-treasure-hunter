import { z } from 'zod';
export const ebayItemIdSchema = z.string().regex(/^\d{9,15}$/);
export const watchlistItemSchema = z
  .object({
    id: z.uuid(),
    ebayItemId: ebayItemIdSchema,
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
    sellerUsername: z.string().min(1).max(200).nullable(),
    sellerCountry: z.string().max(80).nullable(),
    itemLocationCountry: z.string().max(80).nullable(),
    sellerFeedbackPercent: z.number().min(0).max(100).nullable(),
    sellerFeedbackScore: z.number().int().nonnegative().nullable(),
    buyingOptions: z.array(z.string().max(80)).max(10),
    availability: z.enum(['active', 'ended', 'unknown']),
    watchSource: z.enum(['manual_url', 'ebay_account']),
    firstSeenAt: z.iso.datetime(),
    lastSeenAt: z.iso.datetime(),
    importedAt: z.iso.datetime(),
    status: z.enum(['new', 'reviewing', 'saved', 'ignored']),
    notes: z.string().max(5000),
    linkedProductId: z.uuid().nullable(),
  })
  .strict();
export type WatchlistItem = z.infer<typeof watchlistItemSchema>;
export type WatchlistListing = Pick<
  WatchlistItem,
  | 'ebayItemId'
  | 'title'
  | 'url'
  | 'price'
  | 'currency'
  | 'condition'
  | 'sellerUsername'
  | 'sellerCountry'
  | 'itemLocationCountry'
  | 'sellerFeedbackPercent'
  | 'sellerFeedbackScore'
  | 'buyingOptions'
  | 'availability'
>;
