import { z } from 'zod';
import { money, isoDate } from './model';
export const ebaySearchInput = z.object({ query: z.string().trim().min(2).max(150) }).strict();
export const ebayListingSchema = z.object({
  selectionId: z.uuid(),
  itemId: z.string().min(1).max(200),
  title: z.string().min(1).max(300),
  url: z.url().refine((v) => {
    const u = new URL(v);
    return (
      u.protocol === 'https:' &&
      u.hostname === 'www.ebay.com' &&
      !u.username &&
      !u.password &&
      /^\/itm\/(?:[^/]+\/)?\d+$/.test(u.pathname)
    );
  }),
  price: money,
  currency: z.string().regex(/^[A-Z]{3}$/),
  condition: z.string().max(200),
  sellerCountry: z.string().max(80),
  buyingOptions: z.array(z.string().max(80)).max(10),
  query: z.string().min(2).max(150),
  capturedAt: isoDate,
  marketplace: z.literal('EBAY_US'),
  kind: z.literal('active'),
});
export type EbayListing = z.infer<typeof ebayListingSchema>;
export type EbayResults = {
  items: EbayListing[];
  skipped: number;
  capturedAt: string;
  query: string;
};
export const canUseEbayPrice = (x: EbayListing) =>
  x.currency === 'USD' && Number(x.price) > 0 && x.buyingOptions.includes('FIXED_PRICE');
