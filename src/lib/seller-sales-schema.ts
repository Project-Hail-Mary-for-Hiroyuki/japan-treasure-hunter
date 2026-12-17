import { z } from 'zod';
const amount = z.string().regex(/^\d{1,9}(\.\d{1,4})?$/);
export const sellerSaleSourceUrl = z
  .url()
  .max(2048)
  .refine((value) => {
    try {
      const u = new URL(value);
      return (
        u.protocol === 'https:' &&
        !u.username &&
        !u.password &&
        !u.port &&
        [
          'ebay.com',
          'ebay.co.uk',
          'ebay.de',
          'ebay.fr',
          'ebay.ca',
          'ebay.com.au',
          'ebay.it',
          'ebay.es',
        ].includes(u.hostname.replace(/^www\./, ''))
      );
    } catch {
      return false;
    }
  }, '確認したeBayの出典URLを入力してください');

/** A sale assertion is separate from an observed asking price or MISSING event. */
const sellerSaleFields = z
  .object({
    evidenceKey: z.string().regex(/^[a-f0-9]{64}$/),
    revision: z.number().int().positive(),
    sellerUsername: z.string().min(1).max(64),
    soldDate: z.iso.date().nullable(),
    actualPrice: amount.nullable(),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .nullable(),
    quantity: z.number().int().min(1).max(1000000).nullable(),
    brand: z.string().trim().max(100),
    model: z.string().trim().max(150),
    variant: z.string().trim().max(200),
    condition: z.string().trim().max(200),
    sourceUrl: sellerSaleSourceUrl,
    query: z.string().trim().min(1).max(500),
    raw: z.string().trim().min(1).max(20000),
    retrievedAt: z.iso.datetime(),
    sourceRecordId: z.string().trim().max(200),
    sellerConfirmed: z.boolean(),
    saleConfirmed: z.boolean(),
    priceConfirmed: z.boolean(),
    identityConfirmed: z.boolean(),
    excluded: z.boolean(),
    exclusionReason: z.string().trim().max(1000),
  })
  .strict();
export const sellerSaleEvidenceSchema = sellerSaleFields.superRefine((v, c) => {
  if (v.saleConfirmed && !v.soldDate)
    c.addIssue({
      code: 'custom',
      path: ['soldDate'],
      message: '販売日不明の資料は確認済み成約として集計できません',
    });
  if (v.priceConfirmed && (v.actualPrice === null || v.currency === null))
    c.addIssue({
      code: 'custom',
      path: ['actualPrice'],
      message: '成約価格の確認には金額と通貨が必要です',
    });
  if (v.identityConfirmed && (!v.brand || !v.model || !v.condition))
    c.addIssue({
      code: 'custom',
      path: ['model'],
      message: '型番別集計にはメーカー・型番・状態を確認してください',
    });
  if (v.excluded && !v.exclusionReason)
    c.addIssue({
      code: 'custom',
      path: ['exclusionReason'],
      message: '集計から除外する理由を記録してください',
    });
});
export type SellerSaleEvidence = z.infer<typeof sellerSaleEvidenceSchema>;
export const sellerSaleInput = sellerSaleFields
  .omit({ evidenceKey: true, revision: true })
  .extend({
    ebayItemId: z.string().regex(/^\d{9,15}$/),
    title: z.string().trim().min(1).max(300),
    eventId: z.uuid().optional(),
    revision: z.number().int().positive().optional(),
  })
  .strict();
export type SellerSaleInput = z.infer<typeof sellerSaleInput>;
