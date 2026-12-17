import { describe, it, expect, vi } from 'vitest';
import {
  parseSellerInput,
  sellerCandidate,
  listingDifference,
  sellerSignals,
  type SellerSearchItem,
} from '../src/lib/seller-watch';
import { EbayClient } from '../src/server/ebay';
import { decisionIntelligence } from '../src/lib/intelligence';
import { settings, scenario } from './fixtures';
vi.hoisted(() => {
  const fs = require('node:fs'),
    os = require('node:os'),
    path = require('node:path');
  process.env.JTH_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'jth-seller-watch-'));
});
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const title = 'Canon EF-M 22mm F2 STM';
function listing(
  id: string,
  sellerUsername = 'seller_a',
  price = '120',
  other: Partial<SellerSearchItem> = {}
): SellerSearchItem {
  return {
    ebayItemId: id,
    title,
    url: `https://www.ebay.com/itm/${id}`,
    price,
    currency: 'USD',
    condition: 'Used',
    category: 'Camera lenses',
    itemLocationCountry: 'JP',
    sellerUsername,
    feedbackPercentage: 99.5,
    feedbackScore: 120,
    buyingOptions: ['FIXED_PRICE'],
    ...other,
  };
}
function summary(id: string, seller = 'seller_a', price = '120') {
  return {
    itemId: `v1|${id}|0`,
    title,
    itemWebUrl: `https://www.ebay.com/itm/${id}`,
    price: { value: price, currency: 'USD' },
    condition: 'Used',
    seller: { username: seller, feedbackPercentage: '99.5', feedbackScore: 120 },
    buyingOptions: ['FIXED_PRICE'],
  };
}
function provider(rounds: ReturnType<typeof listing>[][]) {
  let n = 0;
  return {
    searchSellerListings: vi.fn(async () => {
      const items = rounds[Math.min(n++, rounds.length - 1)];
      return { items, total: items.length, complete: true, requestCount: 1, skipped: 0 };
    }),
  };
}
function api(fetcher: typeof fetch) {
  return new EbayClient(
    async () => ({ clientId: 'TEST', clientSecret: 'SECRET' }),
    fetcher,
    () => 0
  );
}
describe('seller input and identity', () => {
  it('accepts username and usr URL; store URL requires a confirmed account ID', () => {
    expect(parseSellerInput('seller_a').username).toBe('seller_a');
    expect(parseSellerInput('https://www.ebay.com/usr/seller_a?x=1').username).toBe('seller_a');
    expect(parseSellerInput('https://www.ebay.com/str/my-store')).toMatchObject({
      username: null,
      needsConfirmation: true,
    });
  });
  it.each([
    'javascript:alert(1)',
    'file:///usr/a',
    'https://localhost/usr/a',
    'https://ebay.com.evil.test/usr/a',
    'https://user:pass@www.ebay.com/usr/a',
    'https://www.ebay.com:4317/usr/a',
    'https://www.ebay.com\\@evil.test/usr/a',
  ])('rejects unsafe seller input %s', (x) => expect(() => parseSellerInput(x)).toThrow());
  it('preserves explicit variants and suppresses uncertain identity', () => {
    const families = [
      ['Canon EF 22mm F2', 'Canon EF-S 22mm F2', 'Canon EF-M 22mm F2', 'Canon RF 22mm F2'],
      ['Sony E 50mm F1.8', 'Sony FE 50mm F1.8'],
      ['Nikon F 50mm F1.8', 'Nikon Z 50mm F1.8'],
      ['Sigma 30mm F1.4 DG DN', 'Sigma 30mm F1.4 DC DN'],
      ['PILOT MYU 701', 'PILOT MYU Stripe', 'PILOT MYU 90'],
      ['SEIKO 8J41-6140', 'SEIKO 8J41-6141'],
    ];
    for (const group of families) {
      const keys = group.map((t) => sellerCandidate(t).key);
      expect(keys.every(Boolean)).toBe(true);
      expect(new Set(keys).size).toBe(group.length);
    }
    expect(sellerCandidate('unknown item').key).toBeNull();
    expect(sellerCandidate('Canon EF-M 22mm adapter for Sony').key).toBeNull();
  });
});
describe('official Browse seller provider', () => {
  it('paginates 230 items, projects safe fields and marks 301+ incomplete', async () => {
    const fetcher = vi.fn<typeof fetch>(async (url) => {
      const u = new URL(String(url));
      if (u.pathname.includes('oauth2'))
        return response({ access_token: 'TEST-TOKEN', expires_in: 7200 });
      const offset = Number(u.searchParams.get('offset'));
      const total = 230;
      return response({
        total,
        itemSummaries: Array.from({ length: Math.min(100, total - offset) }, (_, i) =>
          summary(String(123456789000 + offset + i))
        ),
      });
    });
    const result = await api(fetcher).searchSellerListings('seller_a');
    expect(result).toMatchObject({ total: 230, complete: true, requestCount: 3, skipped: 0 });
    expect(result.items).toHaveLength(230);
    expect(new URL(String(fetcher.mock.calls[1][0])).searchParams.get('filter')).toBe(
      'sellers:{seller_a}'
    );
    expect(JSON.stringify(result)).not.toMatch(/TEST-TOKEN|SECRET/);
    const many = vi.fn<typeof fetch>(async (url) =>
      String(url).includes('oauth2')
        ? response({ access_token: 'T', expires_in: 7200 })
        : response({
            total: 350,
            itemSummaries: Array.from({ length: 100 }, (_, i) =>
              summary(
                String(123456789000 + Number(new URL(String(url)).searchParams.get('offset')) + i)
              )
            ),
          })
    );
    expect(await api(many).searchSellerListings('seller_a')).toMatchObject({
      complete: false,
      total: 350,
      requestCount: 3,
    });
  });
  it('keeps an unstable seller snapshot partial when eBay returns more rows than total', async () => {
    const fetcher = vi.fn<typeof fetch>(async (url) => {
      const u = new URL(String(url));
      if (u.pathname.includes('oauth2')) return response({ access_token: 'T', expires_in: 7200 });
      const offset = Number(u.searchParams.get('offset'));
      const count = offset < 200 ? 100 : 24;
      return response({
        total: 223,
        itemSummaries: Array.from({ length: count }, (_, i) =>
          summary(String(223456789000 + offset + i))
        ),
      });
    });
    const result = await api(fetcher).searchSellerListings('seller_a');
    expect(result).toMatchObject({ total: 224, complete: false, requestCount: 3, skipped: 0 });
    expect(result.items).toHaveLength(224);
  });
  it('handles empty, 401 retry, 403, 429, timeout and malformed response', async () => {
    expect(
      await api(
        vi.fn(async (url) =>
          String(url).includes('oauth2')
            ? response({ access_token: 'T', expires_in: 7200 })
            : response({ total: 0, itemSummaries: [] })
        )
      ).searchSellerListings('seller_a')
    ).toMatchObject({ items: [], complete: true });
    const retry = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(response({ access_token: 'T', expires_in: 7200 }))
      .mockResolvedValueOnce(response({ error: 'secret' }, 401))
      .mockResolvedValueOnce(response({ access_token: 'T2', expires_in: 7200 }))
      .mockResolvedValueOnce(response({ total: 1, itemSummaries: [summary('123456789012')] }));
    expect((await api(retry).searchSellerListings('seller_a')).items).toHaveLength(1);
    expect(retry).toHaveBeenCalledTimes(4);
    for (const status of [403, 429]) {
      const fetcher = vi.fn<typeof fetch>(async (url) =>
        String(url).includes('oauth2')
          ? response({ access_token: 'T', expires_in: 7200 })
          : response({ error: 'secret' }, status)
      );
      await expect(api(fetcher).searchSellerListings('seller_a')).rejects.toMatchObject({ status });
    }
    await expect(
      api(
        vi.fn(async () => {
          throw new DOMException('secret', 'TimeoutError');
        })
      ).searchSellerListings('seller_a')
    ).rejects.toThrow();
    await expect(
      api(
        vi.fn(async (url) =>
          String(url).includes('oauth2')
            ? response({ access_token: 'T', expires_in: 7200 })
            : response({ bad: 'secret' })
        )
      ).searchSellerListings('seller_a')
    ).rejects.toThrow('形式');
  });
});
describe('seller watch repository', () => {
  it('deduplicates, diffs, keeps only meaningful events, preserves missing as unknown and integrates watchlist', async () => {
    const repo = await import('../src/server/seller-watch'),
      base = await import('../src/server/repository'),
      watch = await import('../src/server/watchlist');
    const a = repo.registerSeller({ seller: 'seller_a' });
    expect(a.created).toBe(true);
    expect(repo.registerSeller({ seller: 'SELLER_A' })).toMatchObject({
      created: false,
      seller: { id: a.seller.id },
    });
    expect(() => repo.registerSeller({ seller: 'https://www.ebay.com/str/my-store' })).toThrow(
      '確認'
    );
    expect(
      repo.registerSeller({
        seller: 'https://www.ebay.com/str/my-store',
        confirmedUsername: 'seller_b',
      }).seller.sellerUsername
    ).toBe('seller_b');
    const id = '123456789012',
      second = '123456789013';
    const p = provider([
      [listing(id), listing(second)],
      [listing(id), listing(second)],
      [listing(id, 'seller_a', '100'), listing(second, 'seller_a', '130')],
      [listing(id, 'seller_a', '100')],
      [],
      [listing(id, 'seller_a', '100')],
    ]);
    expect((await repo.refreshSeller(a.seller.id, p)).events.map((x) => x.kind)).toEqual([
      'NEW',
      'NEW',
    ]);
    expect((await repo.refreshSeller(a.seller.id, p)).events).toHaveLength(0);
    expect((await repo.refreshSeller(a.seller.id, p)).events.map((x) => x.kind)).toEqual([
      'PRICE_DOWN',
      'PRICE_UP',
    ]);
    expect((await repo.refreshSeller(a.seller.id, p)).events.map((x) => x.kind)).toEqual([
      'MISSING',
    ]);
    expect((await repo.refreshSeller(a.seller.id, p)).events.map((x) => x.kind)).toEqual([
      'MISSING',
    ]);
    expect((await repo.refreshSeller(a.seller.id, p)).events.map((x) => x.kind)).toEqual([
      'RETURNED',
    ]);
    const rows = repo.listSellerWatch();
    expect(rows.listings).toHaveLength(2);
    expect(rows.events).toHaveLength(7);
    expect(rows.listings.find((x) => x.ebayItemId === second)?.status).toBe('MISSING');
    expect(base.dataset().comparables).toHaveLength(0);
    expect(base.dataset().products).toHaveLength(0);
    const selected = rows.listings.find((x) => x.ebayItemId === id)!;
    const saved = repo.saveSellerListingToWatchlist(selected.id);
    expect(saved.sellerUsername).toBe('seller_a');
    expect(watch.listWatchlist()).toHaveLength(1);
    expect(repo.listSellerWatch().listings.find((x) => x.id === selected.id)?.status).toBe(
      'PROMOTED'
    );
    const promoted = watch.promoteWatchlist(saved.id, {
      category: 'カメラ・レンズ',
      price: '9000',
      domesticShipping: '700',
    });
    expect(promoted.product.identity).toBe('推定');
    expect(base.dataset().comparables).toHaveLength(0);
    expect(
      decisionIntelligence(promoted.product, [], [], settings, scenario).recommendation
    ).not.toBe('BUY');
    expect(repo.listSellerWatch().listings.find((x) => x.id === selected.id)?.linkedProductId).toBe(
      promoted.product.id
    );
    const backup = base.backup(),
      snapshot = repo.listSellerWatch();
    base.restore(backup);
    expect(repo.listSellerWatch()).toEqual(snapshot);
  });
  it('partial results never mark missing, paused sellers do not fetch, and signals are candidate-only', async () => {
    const repo = await import('../src/server/seller-watch');
    const a = repo.registerSeller({ seller: 'seller_c' }).seller;
    const one = listing('123456789100', 'seller_c');
    await repo.refreshSeller(a.id, provider([[one]]));
    const partial = {
      searchSellerListings: vi.fn(async () => ({
        items: [],
        total: 350,
        complete: false,
        requestCount: 3,
        skipped: 0,
      })),
    };
    const result = await repo.refreshSeller(a.id, partial);
    expect(result.complete).toBe(false);
    expect(
      repo.listSellerWatch().listings.find((x) => x.ebayItemId === one.ebayItemId)?.status
    ).toBe('ACTIVE');
    repo.editSeller(a.id, { status: 'paused' });
    await expect(repo.refreshSeller(a.id, partial)).rejects.toThrow('一時停止');
    expect(partial.searchSellerListings).toHaveBeenCalledTimes(1);
    const b = repo.registerSeller({ seller: 'seller_d' }).seller;
    await repo.refreshSeller(b.id, provider([[listing('123456789101', 'seller_d')]]));
    const signal = sellerSignals(repo.listSellerWatch().listings);
    expect(signal.cross.some((x) => x.count >= 2)).toBe(true);
    expect(signal.repeat.some((x) => x.sellerId === a.id)).toBe(false);
    const original = repo.listSellerWatch().listings.find((x) => x.sellerId === a.id)!;
    expect(
      sellerSignals([original, { ...original, ebayItemId: '123456789199' }]).repeat
    ).toHaveLength(0);
    expect(
      sellerSignals([
        original,
        {
          ...original,
          ebayItemId: '123456789199',
          firstSeenAt: new Date(Date.parse(original.firstSeenAt) + 3600000).toISOString(),
        },
      ]).repeat
    ).toHaveLength(1);
  });
});
