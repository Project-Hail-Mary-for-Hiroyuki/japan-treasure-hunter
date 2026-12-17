import { describe, it, expect, vi } from 'vitest';
import { EbayClient } from '../src/server/ebay';
import type { SellerSearchItem } from '../src/lib/seller-watch';
vi.hoisted(() => {
  const fs = require('node:fs'),
    os = require('node:os'),
    path = require('node:path');
  process.env.JTH_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'jth-reference-'));
});
const make = (
  id = '777000000001',
  price = '89',
  other: Partial<SellerSearchItem> = {}
): SellerSearchItem => ({
  ebayItemId: id,
  title: '[Near Mint] Canon EF 50mm F1.8 STM Lens From Japan',
  url: `https://www.ebay.com/itm/${id}`,
  price,
  currency: 'USD',
  condition: 'Used',
  category: 'Lenses',
  itemLocationCountry: 'JP',
  sellerUsername: 'reference_test',
  feedbackPercentage: 99.8,
  feedbackScore: 900,
  buyingOptions: ['FIXED_PRICE'],
  shipping: '10',
  shippingCurrency: 'USD',
  ...other,
});
const provider = (items: SellerSearchItem[], complete = true, total = items.length) => ({
  searchSellerListings: vi.fn(async () => ({
    items,
    total,
    complete,
    requestCount: 1,
    skipped: 0,
  })),
});
describe('reference seller storage and regression guards', () => {
  it('adds/edits/deletes reference sellers; defaults old callers to sourcing', async () => {
    const r = await import('../src/server/seller-watch');
    const legacy = r.registerSeller({ seller: 'legacy' }).seller;
    expect(legacy.sellerType).toBe('sourcing');
    const a = r.registerSeller({
      seller: 'https://www.ebay.com/str/example',
      confirmedUsername: 'editable_ref',
      sellerType: 'reference',
      storeName: 'Camera Store',
      tags: ['Camera', 'Lens', 'Camera'],
    }).seller;
    expect(a).toMatchObject({
      sellerType: 'reference',
      identityVerification: 'user_confirmed',
      tags: ['Camera', 'Lens'],
    });
    expect(
      r.editSeller(a.id, {
        storeName: 'Edited',
        sellerCountry: 'JP',
        sellerType: 'competitor',
        notes: 'note',
        tags: ['Pricing Study'],
        sellerUsername: 'edited_ref',
      })
    ).toMatchObject({
      storeName: 'Edited',
      sellerCountry: 'JP',
      sellerType: 'competitor',
      sellerKey: 'edited_ref',
    });
    expect(() => r.editSeller(a.id, { sellerUsername: 'legacy' })).toThrow('登録済み');
    expect(() => r.editSeller(a.id, { storeUrl: 'https://evil.test/str/x' })).toThrow('正規');
    r.deleteSeller(a.id);
    expect(r.listSellerWatch().sellers.some((x) => x.id === a.id)).toBe(false);
    expect(() => r.editSeller(a.id, {})).toThrow('見つかりません');
    r.deleteSeller(legacy.id);
  });
  it('tracks all differences including promoted and ignored items; round-trips research and old backups', async () => {
    const r = await import('../src/server/seller-watch'),
      base = await import('../src/server/repository');
    const seller = r.registerSeller({ seller: 'reference_test', sellerType: 'reference' }).seller;
    const refresh = async (items: SellerSearchItem[]) =>
      r.refreshSeller(seller.id, provider(items));
    expect((await refresh([make()])).events[0].kind).toBe('NEW');
    let row = r.listSellerWatch().listings.find((x) => x.sellerId === seller.id)!;
    expect((await refresh([make()])).events).toHaveLength(0);
    expect(r.listSellerWatch().listings.find((x) => x.id === row.id)?.lastEvent).toBe('UNCHANGED');
    expect((await refresh([make(undefined, '79')])).events[0]).toMatchObject({
      kind: 'PRICE_DOWN',
      previousPrice: '89',
      price: '79',
      shipping: '10',
    });
    expect((await refresh([make(undefined, '99')])).events[0].kind).toBe('PRICE_UP');
    expect(() => r.editSeller(seller.id, { sellerUsername: 'different_account' })).toThrow(
      '取得履歴'
    );
    row = await r.researchSellerListing(row.id, {
      description:
        'Optics: No fungus. Haze: slight. Dust: yes. Accessories: front cap. Shipping: tracked worldwide.',
    });
    const saved = r.saveListingReference(row.id);
    expect(saved.savedReference?.titleStructure).toContain('Seller Claim');
    expect(saved.savedReference?.descriptionStructure).toContain('Optics');
    expect(JSON.stringify(saved.savedReference)).not.toContain('No fungus');
    const watch = r.saveSellerListingToWatchlist(row.id);
    expect((await r.refreshSeller(seller.id, provider([], false, 350))).events).toHaveLength(0);
    expect((await refresh([])).events[0].kind).toBe('MISSING');
    expect(r.listSellerWatch().listings.find((x) => x.id === row.id)?.status).toBe('PROMOTED');
    expect(r.saveSellerListingToWatchlist(row.id).availability).toBe('unknown');
    expect((await refresh([make(undefined, '99')])).events[0].kind).toBe('RETURNED');
    r.setSellerListingStatus(row.id, 'IGNORED');
    expect((await refresh([])).events[0].kind).toBe('MISSING');
    expect(r.listSellerWatch().listings.find((x) => x.id === row.id)?.status).toBe('IGNORED');
    expect((await refresh([make(undefined, '99')])).events[0].kind).toBe('RETURNED');
    expect(r.listSellerWatch().listings.filter((x) => x.sellerId === seller.id)).toHaveLength(1);
    const snapshot = r.listSellerWatch();
    base.restore(base.backup());
    expect(r.listSellerWatch()).toEqual(snapshot);
    const { promoteWatchlist } = await import('../src/server/watchlist');
    const result = promoteWatchlist(watch.id, {
      category: 'カメラ・レンズ',
      price: '9000',
      domesticShipping: '700',
    });
    expect(result.product.identity).toBe('推定');
    expect(base.dataset().comparables).toHaveLength(0);
    r.deleteSeller(seller.id);
    expect(r.listSellerWatch().listings.some((x) => x.sellerId === seller.id)).toBe(false);
    expect(r.listSellerWatch().events.some((x) => x.sellerId === seller.id)).toBe(false);
    expect(base.dataset().products.some((x) => x.id === result.product.id)).toBe(true);
    expect(base.dataset().watchlist.some((x) => x.id === watch.id)).toBe(true);
  });
  it('keeps stored state on network failure and rejects overlapping refreshes', async () => {
    const r = await import('../src/server/seller-watch'),
      { AppError } = await import('../src/server/repository');
    const s = r.registerSeller({ seller: 'reference_test', sellerType: 'reference' }).seller;
    await r.refreshSeller(s.id, provider([make()]));
    const before = r.listSellerWatch().listings;
    await expect(
      r.refreshSeller(s.id, {
        searchSellerListings: async () => {
          throw new AppError('ネットワークエラー', 502);
        },
      })
    ).rejects.toThrow('ネットワーク');
    expect(r.listSellerWatch().listings).toEqual(before);
    expect(r.listSellerWatch().sellers.find((x) => x.id === s.id)?.lastError).toContain(
      'ネットワーク'
    );
    let release!: () => void;
    const pending = new Promise<void>((resolve) => (release = resolve));
    const job = r.refreshSeller(s.id, {
      searchSellerListings: async () => {
        await pending;
        return { items: [], total: 0, complete: true, requestCount: 1, skipped: 0 };
      },
    });
    await expect(r.refreshSeller(s.id, provider([]))).rejects.toThrow('取得中');
    release();
    await job;
    r.deleteSeller(s.id);
  });
});
describe('official item detail research', () => {
  it('verifies both item and seller IDs, retrieves only official URLs and handles unknown optional fields', async () => {
    const raw = {
      itemId: 'v1|777000000001|0',
      legacyItemId: '777000000001',
      seller: { username: 'reference_test' },
      description: 'Optics: No fungus',
      image: { imageUrl: 'https://i.ebayimg.com/test.jpg' },
      additionalImages: [{ imageUrl: 'https://i.ebayimg.com/test2.jpg' }],
      shippingOptions: [{ shippingCost: { value: '10', currency: 'USD' } }],
      returnTerms: { returnsAccepted: true },
    };
    const fetcher = vi.fn<typeof fetch>(async (url) =>
      Response.json(
        String(url).includes('oauth2') ? { access_token: 'TEST', expires_in: 7200 } : raw
      )
    );
    let clock = 0;
    const api = new EbayClient(
      async () => ({ clientId: 'TEST', clientSecret: 'TEST' }),
      fetcher,
      () => clock
    );
    expect(await api.sellerListingResearch('777000000001', 'reference_test')).toMatchObject({
      description: 'Optics: No fungus',
      shipping: '10',
      shippingCurrency: 'USD',
      photoCount: 2,
      returnsAccepted: true,
    });
    expect(new URL(String(fetcher.mock.calls[1][0])).origin).toBe('https://api.ebay.com');
    clock = 3000;
    await expect(api.sellerListingResearch('777000000001', 'wrong_account')).rejects.toThrow(
      '一致'
    );
    const sparse = new EbayClient(
      async () => ({ clientId: 'TEST', clientSecret: 'TEST' }),
      async (url) =>
        Response.json(
          String(url).includes('oauth2')
            ? { access_token: 'TEST', expires_in: 7200 }
            : { itemId: raw.itemId, seller: raw.seller }
        ),
      () => 0
    );
    expect(await sparse.sellerListingResearch('777000000001', 'reference_test')).toMatchObject({
      shipping: null,
      photoCount: null,
      returnsAccepted: null,
      description: '',
    });
  });
  it('keeps missing shipping unknown, treats ambiguous shipping as unknown and never stores malicious image URLs', async () => {
    const fetcher = vi.fn<typeof fetch>(async (url) =>
      Response.json(
        String(url).includes('oauth2')
          ? { access_token: 'T', expires_in: 7200 }
          : {
              total: 1,
              itemSummaries: [
                {
                  itemId: 'v1|777000000001|0',
                  title: 'Canon EF 50mm F1.8 STM',
                  itemWebUrl: 'https://www.ebay.com/itm/777000000001',
                  seller: { username: 'reference_test' },
                  price: { value: '89', currency: 'USD' },
                  image: { imageUrl: 'https://evil.test/img' },
                  shippingOptions: [
                    { shippingCost: { value: '10', currency: 'USD' } },
                    { shippingCost: { value: '20', currency: 'USD' } },
                  ],
                  buyingOptions: ['FIXED_PRICE'],
                },
              ],
            }
      )
    );
    const result = await new EbayClient(
      async () => ({ clientId: 'TEST', clientSecret: 'TEST' }),
      fetcher,
      () => 0
    ).searchSellerListings('reference_test');
    expect(result.items[0]).toMatchObject({
      imageUrl: null,
      shipping: null,
      shippingCurrency: null,
      photoCount: null,
    });
  });
});

it('waits through an early timer without a spurious 429 on sequential detail requests', async () => {
  vi.useFakeTimers();
  try {
    let clock = 0;
    const fetcher = vi.fn<typeof fetch>(async (url) =>
      Response.json(
        String(url).includes('oauth2')
          ? { access_token: 'T', expires_in: 7200 }
          : {
              itemId: 'v1|777000000001|0',
              seller: { username: 'reference_test' },
              description: 'No fungus.',
            }
      )
    );
    const api = new EbayClient(
      async () => ({ clientId: 'TEST', clientSecret: 'TEST' }),
      fetcher,
      () => clock
    );
    await api.sellerListingResearch('777000000001', 'reference_test');
    clock = 1999;
    const next = api.sellerListingResearch('777000000001', 'reference_test').then(
      (result) => ({ result, error: undefined }),
      (error) => ({ result: undefined, error })
    );
    await vi.advanceTimersByTimeAsync(10);
    expect(fetcher).toHaveBeenCalledTimes(2);
    clock = 2000;
    await vi.advanceTimersByTimeAsync(10);
    const outcome = await next;
    expect(outcome.error).toBeUndefined();
    expect(outcome.result?.description).toBe('No fungus.');
    expect(fetcher).toHaveBeenCalledTimes(3);
  } finally {
    vi.useRealTimers();
  }
});
