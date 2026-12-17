import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  ebaySearchInput,
  ebayListingSchema,
  canUseEbayPrice,
  type EbayListing,
  type EbayResults,
} from '../lib/ebay';
import { AppError } from './repository';
import { readCredentials, keychain, credentialsSchema, type Credentials } from './keychain';

import { parseEbayItemUrl } from '../lib/watchlist';
import {
  sellerUsernameSchema,
  ebayImageUrlSchema,
  type SellerSearchItem,
} from '../lib/seller-watch';
import { ebayItemIdSchema, type WatchlistListing } from '../lib/watchlist-schema';

const tokenSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().positive().max(86400),
});
const resultSchema = z.object({ itemSummaries: z.array(z.unknown()).max(200).optional() });
const summarySchema = z.object({
  itemId: z.string(),
  title: z.string(),
  itemWebUrl: z.string(),
  price: z.object({ value: z.string(), currency: z.string() }),
  condition: z.string().optional(),
  itemLocation: z.object({ country: z.string().optional() }).optional(),
  buyingOptions: z.array(z.string()),
});

async function safeFetch(fetcher: typeof fetch, url: string, init: RequestInit) {
  try {
    const res = await fetcher(url, {
      ...init,
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      await res.body?.cancel();
      if (res.status === 404)
        throw new AppError('商品が見つかりません。終了・削除された可能性があります', 404);
      if (res.status === 401)
        throw new AppError('eBayの認証に失敗しました。キーを確認してください', 401);
      if (res.status === 403) throw new AppError('eBay APIの利用権限を確認してください', 403);
      if (res.status === 429)
        throw new AppError('eBayの利用上限に達しました。時間を置いて再検索してください', 429);
      throw new AppError('eBayから取得できませんでした。キーと接続状況を確認してください', 502);
    }
    const reader = res.body?.getReader();
    if (!reader) throw new Error();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 2_000_000) {
        await reader.cancel();
        throw new Error();
      }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  } catch (e) {
    if (e instanceof AppError) throw e;
    throw new AppError(
      'eBayの通信がタイムアウトしたか、応答を読み取れませんでした。再検索してください',
      502
    );
  }
}

export class EbayClient {
  private token: { value: string; expires: number } | null = null;
  private selections = new Map<string, EbayListing>();
  private running = false;
  private nextRequest = 0;
  constructor(
    private credentials: () => Promise<Credentials> = readCredentials,
    private fetcher: typeof fetch = fetch,
    private clock: () => number = Date.now
  ) {}
  clear() {
    this.token = null;
    this.selections.clear();
  }
  private async accessToken() {
    if (this.token && this.token.expires > this.clock()) return this.token.value;
    const c = await this.credentials();
    const result = tokenSchema.safeParse(
      await safeFetch(this.fetcher, 'https://api.ebay.com/identity/v1/oauth2/token', {
        method: 'POST',
        headers: {
          Authorization:
            'Basic ' + Buffer.from(c.clientId + ':' + c.clientSecret).toString('base64'),
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          scope: 'https://api.ebay.com/oauth/api_scope',
        }).toString(),
      })
    );
    if (!result.success) throw new AppError('eBayの認証応答を確認できません', 502);
    this.token = {
      value: result.data.access_token,
      expires: this.clock() + (result.data.expires_in - 60) * 1000,
    };
    return this.token.value;
  }
  private async exclusive<T>(action: () => Promise<T>) {
    if (this.running || this.nextRequest > this.clock())
      throw new AppError('処理中です。少し待ってから操作してください', 429);
    this.running = true;
    this.nextRequest = this.clock() + 2000;
    try {
      return await action();
    } finally {
      this.running = false;
    }
  }
  private async waitForSlot() {
    if (this.running) throw new AppError('eBayの取得中です。少し待ってください', 429);
    // Timers can fire before Date.now reaches the reservation. Recheck instead of failing a valid click.
    while (this.nextRequest > this.clock()) {
      await new Promise((resolve) =>
        setTimeout(resolve, Math.min(2000, this.nextRequest - this.clock()) + 5)
      );
      if (this.running) throw new AppError('eBayの取得中です。少し待ってください', 429);
    }
  }
  async check() {
    return this.exclusive(async () => {
      await this.accessToken();
      return { connected: true };
    });
  }
  async saveCredentials(input: unknown) {
    const c = credentialsSchema.parse(input);
    return this.exclusive(async () => {
      await keychain('write', c);
      this.clear();
      return { configured: true };
    });
  }
  async search(input: unknown): Promise<EbayResults> {
    const { query } = ebaySearchInput.parse(input);
    return this.exclusive(async () => {
      const params = new URLSearchParams({
        q: query,
        limit: '10',
        filter: 'buyingOptions:{FIXED_PRICE}',
      });
      const url = 'https://api.ebay.com/buy/browse/v1/item_summary/search?' + params;
      const get = async () =>
        safeFetch(this.fetcher, url, {
          headers: {
            Authorization: 'Bearer ' + (await this.accessToken()),
            'X-EBAY-C-MARKETPLACE-ID': 'EBAY_US',
          },
        });
      let raw: unknown;
      try {
        raw = await get();
      } catch (e) {
        if (!(e instanceof AppError) || e.status !== 401) throw e;
        this.token = null;
        raw = await get();
      }
      const result = resultSchema.safeParse(raw);
      if (!result.success) throw new AppError('eBayの検索結果の形式が変わっています', 502);
      const capturedAt = new Date(this.clock()).toISOString(),
        items: EbayListing[] = [];
      let skipped = 0;
      for (const item of result.data.itemSummaries ?? []) {
        const parsed = summarySchema.safeParse(item);
        if (!parsed.success) {
          skipped++;
          continue;
        }
        const x = parsed.data;
        // Keep only public, necessary fields. Never use API total as verified competition.
        let cleanUrl = '';
        try {
          const u = new URL(x.itemWebUrl);
          u.search = '';
          u.hash = '';
          cleanUrl = u.toString();
        } catch {}
        const normalized = ebayListingSchema.safeParse({
          selectionId: randomUUID(),
          itemId: x.itemId,
          title: x.title,
          url: cleanUrl,
          price: x.price.value,
          currency: x.price.currency,
          condition: x.condition ?? '不明',
          sellerCountry: x.itemLocation?.country ?? '不明',
          buyingOptions: x.buyingOptions,
          query,
          capturedAt,
          marketplace: 'EBAY_US',
          kind: 'active',
        });
        if (!normalized.success) {
          skipped++;
          continue;
        }
        if (!items.some((i) => i.itemId === normalized.data.itemId)) items.push(normalized.data);
      }
      for (const [id, x] of this.selections)
        if (this.clock() - Date.parse(x.capturedAt) > 15 * 60000) this.selections.delete(id);
      for (const x of items) this.selections.set(x.selectionId, x);
      while (this.selections.size > 100)
        this.selections.delete(this.selections.keys().next().value!);
      return { items, skipped, capturedAt, query };
    });
  }
  /** Official Browse lookup; user-supplied URLs are never fetched. Shares Application OAuth only. */
  async watchlistItems(
    ids: string[]
  ): Promise<{ itemId: string; item?: WatchlistListing; error?: string; status?: number }[]> {
    const itemIds = z.array(ebayItemIdSchema).min(1).max(20).parse(ids);
    await this.waitForSlot();
    return this.exclusive(async () => {
      const results: {
        itemId: string;
        item?: WatchlistListing;
        error?: string;
        status?: number;
      }[] = [];
      let blocked: AppError | undefined;
      for (const itemId of itemIds) {
        if (blocked) {
          results.push({ itemId, error: blocked.message, status: blocked.status });
          continue;
        }
        try {
          const url =
            'https://api.ebay.com/buy/browse/v1/item/get_item_by_legacy_id?' +
            new URLSearchParams({ legacy_item_id: itemId });
          const get = async () =>
            safeFetch(this.fetcher, url, {
              headers: {
                Authorization: 'Bearer ' + (await this.accessToken()),
                'X-EBAY-C-MARKETPLACE-ID': 'EBAY_US',
              },
            });
          let raw: unknown;
          try {
            raw = await get();
          } catch (e) {
            if (!(e instanceof AppError) || e.status !== 401) throw e;
            this.token = null;
            raw = await get();
          }
          results.push({ itemId, item: normalizeWatchlistItem(raw, itemId, this.clock()) });
        } catch (e) {
          const error =
            e instanceof AppError ? e : new AppError('eBayの商品データを読み取れません', 502);
          results.push({ itemId, error: error.message, status: error.status });
          if ([401, 403, 429, 502, 503, 409].includes(error.status)) blocked = error;
        }
      }
      return results;
    });
  }
  async searchSellerListings(username: string): Promise<{
    items: SellerSearchItem[];
    total: number;
    complete: boolean;
    requestCount: number;
    skipped: number;
  }> {
    const seller = sellerUsernameSchema.parse(username);
    await this.waitForSlot();
    return this.exclusive(async () => {
      const items: SellerSearchItem[] = [],
        ids = new Set<string>();
      let total = 0,
        skipped = 0,
        requestCount = 0,
        complete = false;
      for (let offset = 0; offset < 300; offset += 100) {
        const params = new URLSearchParams({
          category_ids: '0',
          filter: `sellers:{${seller}}`,
          limit: '100',
          offset: String(offset),
        });
        const url = 'https://api.ebay.com/buy/browse/v1/item_summary/search?' + params;
        const get = async () =>
          safeFetch(this.fetcher, url, {
            headers: {
              Authorization: 'Bearer ' + (await this.accessToken()),
              'X-EBAY-C-MARKETPLACE-ID': 'EBAY_US',
            },
          });
        let raw: unknown;
        try {
          raw = await get();
        } catch (e) {
          if (!(e instanceof AppError) || e.status !== 401) throw e;
          this.token = null;
          raw = await get();
        }
        const parsed = sellerSearchResponse.safeParse(raw);
        if (!parsed.success) throw new AppError('eBayのセラー検索結果の形式を確認できません', 502);
        requestCount++;
        total = parsed.data.total;
        for (const input of parsed.data.itemSummaries ?? []) {
          const row = sellerSummary.safeParse(input);
          if (!row.success) {
            skipped++;
            continue;
          }
          try {
            const x = row.data,
              id = x.itemId.split('|')[1],
              clean = parseEbayItemUrl(x.itemWebUrl);
            if (
              !id ||
              clean.itemId !== id ||
              x.seller.username.toLowerCase() !== seller.toLowerCase()
            ) {
              skipped++;
              continue;
            }
            if (ids.has(id)) continue;
            ids.add(id);
            const price = x.buyingOptions.includes('AUCTION') ? x.currentBidPrice : x.price;
            items.push({
              ebayItemId: id,
              title: x.title,
              url: clean.url,
              price: price?.value ?? null,
              currency: price?.currency ?? null,
              condition: x.condition ?? null,
              category: x.categories?.[0]?.categoryName ?? null,
              itemLocationCountry: x.itemLocation?.country ?? null,
              sellerUsername: x.seller.username,
              feedbackPercentage:
                x.seller.feedbackPercentage === undefined
                  ? null
                  : Math.min(100, Number(x.seller.feedbackPercentage)),
              feedbackScore: x.seller.feedbackScore ?? null,
              buyingOptions: x.buyingOptions,
              ...publicListingFields(x),
            });
          } catch {
            skipped++;
          }
        }
        if (offset + (parsed.data.itemSummaries?.length ?? 0) >= total) {
          complete = skipped === 0 && ids.size === total;
          break;
        }
        if (!parsed.data.itemSummaries?.length) break;
      }
      // Browse search totals can change while paging and can briefly be lower
      // than the unique rows already observed. Keep the snapshot, but never
      // call it complete in that case so downstream code will not mark
      // previously-seen listings as missing from an unstable result set.
      const observedTotal = Math.max(total, items.length);
      return {
        items,
        total: observedTotal,
        complete: complete && observedTotal === total,
        requestCount,
        skipped,
      };
    });
  }
  async sellerListingResearch(itemId: string, username: string) {
    ebayItemIdSchema.parse(itemId);
    sellerUsernameSchema.parse(username);
    await this.waitForSlot();
    return this.exclusive(async () => {
      const url =
        'https://api.ebay.com/buy/browse/v1/item/get_item_by_legacy_id?' +
        new URLSearchParams({ legacy_item_id: itemId });
      const get = async () =>
        safeFetch(this.fetcher, url, {
          headers: {
            Authorization: 'Bearer ' + (await this.accessToken()),
            'X-EBAY-C-MARKETPLACE-ID': 'EBAY_US',
          },
        });
      let raw: unknown;
      try {
        raw = await get();
      } catch (e) {
        if (!(e instanceof AppError) || e.status !== 401) throw e;
        this.token = null;
        raw = await get();
      }
      const x = researchDetailSchema.safeParse(raw);
      if (!x.success) throw new AppError('eBayの商品説明の形式を確認できません', 502);
      if (
        x.data.itemId.split('|')[1] !== itemId ||
        (x.data.legacyItemId && x.data.legacyItemId !== itemId) ||
        x.data.seller.username.toLowerCase() !== username.toLowerCase()
      )
        throw new AppError('商品IDまたはSeller IDが一致しません', 502);
      return {
        ...publicListingFields(x.data),
        description: x.data.description ?? x.data.shortDescription ?? '',
        returnsAccepted: x.data.returnTerms?.returnsAccepted ?? null,
      };
    });
  }
  selected(selectionId: string) {
    const x = this.selections.get(selectionId);
    if (!x || this.clock() - Date.parse(x.capturedAt) > 15 * 60000)
      throw new AppError('検索結果の期限が切れました。もう一度検索してください', 409);
    if (!canUseEbayPrice(x)) throw new AppError('仮試算にはUSDの固定価格だけを利用できます');
    return x;
  }
}
export const ebay = new EbayClient();

const amountSchema = z.object({
  value: z.string().regex(/^\d{1,9}(\.\d{1,4})?$/),
  currency: z.string().regex(/^[A-Z]{3}$/),
});
const detailSchema = z.object({
  itemId: z.string(),
  legacyItemId: z.string().optional(),
  title: z.string().min(1).max(300),
  price: amountSchema.optional(),
  currentBidPrice: amountSchema.optional(),
  condition: z.string().max(200).optional(),
  buyingOptions: z.array(z.string().max(80)).max(10).default([]),
  itemEndDate: z.iso.datetime().optional(),
  estimatedAvailabilities: z
    .array(z.object({ estimatedAvailabilityStatus: z.string() }))
    .optional(),
  itemLocation: z.object({ country: z.string().max(80).optional() }).optional(),
  seller: z
    .object({
      username: z.string().min(1).max(200).optional(),
      feedbackPercentage: z
        .string()
        .regex(/^\d+(\.\d+)?$/)
        .optional(),
      feedbackScore: z.number().int().nonnegative().optional(),
    })
    .optional(),
});
export function normalizeWatchlistItem(raw: unknown, itemId: string, at: number): WatchlistListing {
  const x = detailSchema.parse(raw);
  if ((x.legacyItemId && x.legacyItemId !== itemId) || x.itemId.split('|')[1] !== itemId)
    throw new AppError('eBayの商品IDが一致しません', 502);
  const auction = x.buyingOptions.includes('AUCTION'),
    price = auction ? x.currentBidPrice : x.price;
  const ended =
    (!!x.itemEndDate && Date.parse(x.itemEndDate) <= at) ||
    x.estimatedAvailabilities?.some((a) => a.estimatedAvailabilityStatus === 'OUT_OF_STOCK');
  const feedback =
    x.seller?.feedbackPercentage === undefined ? null : Number(x.seller.feedbackPercentage);
  return {
    ebayItemId: itemId,
    title: x.title,
    url: `https://www.ebay.com/itm/${itemId}`,
    price: price?.value ?? null,
    currency: price?.currency ?? null,
    condition: x.condition ?? null,
    sellerUsername: x.seller?.username ?? null,
    sellerCountry: null,
    itemLocationCountry: x.itemLocation?.country ?? null,
    sellerFeedbackPercent: feedback !== null && feedback <= 100 ? feedback : null,
    sellerFeedbackScore: x.seller?.feedbackScore ?? null,
    buyingOptions: x.buyingOptions,
    availability: ended
      ? 'ended'
      : x.estimatedAvailabilities?.some((a) => a.estimatedAvailabilityStatus === 'IN_STOCK')
        ? 'active'
        : 'unknown',
  };
}

const sellerSearchResponse = z.object({
  total: z.number().int().min(0),
  itemSummaries: z.array(z.unknown()).max(100).optional(),
});
const publicFields = {
  image: z.object({ imageUrl: z.string().max(2048) }).optional(),
  additionalImages: z
    .array(z.object({ imageUrl: z.string().max(2048) }))
    .max(100)
    .optional(),
  shippingOptions: z
    .array(z.object({ shippingCost: amountSchema.optional() }))
    .max(100)
    .optional(),
};
const sellerSummary = z.object({
  ...publicFields,
  itemId: z.string(),
  title: z.string().min(1).max(300),
  itemWebUrl: z.string(),
  price: amountSchema.optional(),
  currentBidPrice: amountSchema.optional(),
  condition: z.string().max(200).optional(),
  categories: z.array(z.object({ categoryName: z.string().max(120) })).optional(),
  itemLocation: z.object({ country: z.string().max(80).optional() }).optional(),
  seller: z.object({
    username: sellerUsernameSchema,
    feedbackPercentage: z
      .string()
      .regex(/^\d+(\.\d+)?$/)
      .optional(),
    feedbackScore: z.number().int().nonnegative().optional(),
  }),
  buyingOptions: z.array(z.string().max(80)).max(10).default([]),
});

const researchDetailSchema = z.object({
  ...publicFields,
  itemId: z.string(),
  legacyItemId: ebayItemIdSchema.optional(),
  seller: z.object({ username: sellerUsernameSchema }),
  description: z.string().max(100000).optional(),
  shortDescription: z.string().max(100000).optional(),
  returnTerms: z.object({ returnsAccepted: z.boolean().optional() }).optional(),
});
function publicListingFields(x: {
  image?: { imageUrl: string };
  additionalImages?: { imageUrl: string }[];
  shippingOptions?: { shippingCost?: { value: string; currency: string } }[];
}) {
  const parsedImage = ebayImageUrlSchema.safeParse(x.image?.imageUrl);
  const costs = x.shippingOptions?.map((o) => o.shippingCost),
    cost =
      costs?.length &&
      costs.every((c) => c && c.value === costs[0]?.value && c.currency === costs[0]?.currency)
        ? costs[0]
        : undefined;
  // Shipping is the API's marketplace quote, not a universal or guaranteed destination price.
  return {
    imageUrl: parsedImage.success ? parsedImage.data : null,
    photoCount:
      x.image && x.additionalImages !== undefined
        ? new Set([x.image.imageUrl, ...x.additionalImages.map((i) => i.imageUrl)]).size
        : null,
    shipping: cost?.value ?? null,
    shippingCurrency: cost?.currency ?? null,
  };
}
