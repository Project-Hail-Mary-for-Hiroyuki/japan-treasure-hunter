import { describe, it, expect, vi } from 'vitest';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import {
  parseEbayItemUrl,
  parseWatchlistPaste,
  watchlistIdentity,
  watchlistSellers,
  sellerSignals,
} from '../src/lib/watchlist';
import { watchlistItemSchema, type WatchlistItem } from '../src/lib/watchlist-schema';
import { EbayClient, normalizeWatchlistItem } from '../src/server/ebay';
import { decisionIntelligence } from '../src/lib/intelligence';
import { settings, scenario } from './fixtures';
vi.hoisted(() => {
  const fs = require('node:fs'),
    os = require('node:os'),
    path = require('node:path');
  process.env.JTH_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'jth-watchlist-'));
});
const raw = {
  itemId: 'v1|123456789012|0',
  legacyItemId: '123456789012',
  title: 'Canon EF-M 22mm F2 STM',
  price: { value: '129', currency: 'USD' },
  condition: 'Used',
  seller: { username: 'example_japan', feedbackPercentage: '99.8', feedbackScore: 1234 },
  itemLocation: { country: 'JP' },
  buyingOptions: ['FIXED_PRICE'],
  estimatedAvailabilities: [{ estimatedAvailabilityStatus: 'IN_STOCK' }],
};
const at = '2026-09-29T00:00:00.000Z';
function item(changes: Partial<WatchlistItem> = {}): WatchlistItem {
  return {
    ...normalizeWatchlistItem(raw, '123456789012', Date.parse(at)),
    id: randomUUID(),
    firstSeenAt: at,
    lastSeenAt: at,
    importedAt: at,
    watchSource: 'manual_url',
    status: 'new',
    notes: '',
    linkedProductId: null,
    ...changes,
  };
}
const response = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
function client() {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockImplementation(async (url) =>
      String(url).includes('oauth2')
        ? response({ access_token: 'SECRET-TOKEN', expires_in: 7200 })
        : response(raw)
    );
  return {
    fetcher,
    api: new EbayClient(
      async () => ({ clientId: 'SYNTHETIC', clientSecret: 'SECRET-PASSWORD' }),
      fetcher
    ),
  };
}
describe('URL intake', () => {
  it('one, multiple, titles, query and duplicate item IDs', () => {
    expect(
      parseEbayItemUrl('https://www.ebay.com/itm/title/123456789012?var=123&tracking=x#x')
    ).toEqual({ itemId: '123456789012', url: 'https://www.ebay.com/itm/123456789012' });
    const x = parseWatchlistPaste(
      'Canon https://www.ebay.com/itm/123456789012?x=y\nhttps://ebay.co.uk/itm/123456789013\nhttps://ebay.com/itm/123456789012\nhttps://fake.example/itm/123456789014'
    );
    expect(x.items).toHaveLength(2);
    expect(x.errors).toHaveLength(1);
    expect(x.duplicates).toBe(1);
  });
  it.each([
    'https://ebay.com.evil.test/itm/123456789012',
    'https://fakeebay.com/itm/123456789012',
    'https://ebay.com@localhost/itm/123456789012',
    'https://user:pass@www.ebay.com/itm/123456789012',
    'javascript:alert(1)',
    'file:///itm/123456789012',
    'https://localhost/itm/123456789012',
    'https://127.0.0.1/itm/123456789012',
    'https://www.ebay.com:4317/itm/123456789012',
    'https://www.ebay.com/itm/abc',
    'https://www.ebay.com/itm/123456789012/../../foo',
    'https://www.ebay.com\\@evil.test/itm/123456789012',
  ])('rejects %s', (url) => expect(() => parseEbayItemUrl(url)).toThrow());
  it('bounds input and never executes pasted markup', () => {
    expect(() => parseWatchlistPaste('x'.repeat(20001))).toThrow();
    expect(() =>
      parseWatchlistPaste(
        Array.from({ length: 21 }, (_, i) => `https://ebay.com/itm/${123456789000 + i}`).join('\n')
      )
    ).toThrow();
    expect(parseWatchlistPaste('<script>alert(1)</script>')).toMatchObject({
      items: [],
      errors: [{ index: 1 }],
    });
  });
});
describe('Browse provider', () => {
  it('calls official endpoint, uses Application token, projects only allowed fields', async () => {
    const { api, fetcher } = client(),
      rows = await api.watchlistItems(['123456789012']);
    expect(rows[0].item).toMatchObject({
      sellerUsername: 'example_japan',
      sellerCountry: null,
      itemLocationCountry: 'JP',
      sellerFeedbackPercent: 99.8,
      sellerFeedbackScore: 1234,
      price: '129',
      currency: 'USD',
    });
    const [url, init] = fetcher.mock.calls[1];
    expect(String(url)).toBe(
      'https://api.ebay.com/buy/browse/v1/item/get_item_by_legacy_id?legacy_item_id=123456789012'
    );
    expect(init?.redirect).toBe('error');
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.stringify(rows)).not.toMatch(/SECRET|access_token|clientSecret/);
  });
  it('keeps missing seller and missing amounts null, non-USD and auction semantics', () => {
    expect(
      normalizeWatchlistItem(
        { ...raw, seller: undefined, itemLocation: undefined },
        '123456789012',
        0
      )
    ).toMatchObject({
      sellerUsername: null,
      sellerCountry: null,
      itemLocationCountry: null,
      sellerFeedbackPercent: null,
      sellerFeedbackScore: null,
    });
    expect(
      normalizeWatchlistItem({ ...raw, price: { value: '99', currency: 'GBP' } }, '123456789012', 0)
        .currency
    ).toBe('GBP');
    expect(
      normalizeWatchlistItem(
        { ...raw, buyingOptions: ['AUCTION'], currentBidPrice: { value: '80', currency: 'EUR' } },
        '123456789012',
        0
      )
    ).toMatchObject({ price: '80', currency: 'EUR' });
    expect(
      normalizeWatchlistItem({ ...raw, buyingOptions: ['AUCTION'] }, '123456789012', 0).price
    ).toBeNull();
    expect(
      normalizeWatchlistItem(
        { ...raw, itemEndDate: '2020-01-01T00:00:00.000Z' },
        '123456789012',
        Date.now()
      ).availability
    ).toBe('ended');
    expect(() => normalizeWatchlistItem(raw, '123456789999', 0)).toThrow('ID');
  });
  it.each([401, 403, 429, 404, 500])(
    'sanitizes %s responses and retries 401 only once',
    async (status) => {
      const { api, fetcher } = client();
      fetcher.mockImplementation(async (url) =>
        String(url).includes('oauth2')
          ? response({ access_token: 'SECRET-TOKEN', expires_in: 7200 })
          : response({ message: 'SECRET-RAW-BODY' }, status)
      );
      const r = await api.watchlistItems(['123456789012']);
      expect(r[0].item).toBeUndefined();
      expect(r[0].status).toBe(status === 500 ? 502 : status);
      expect(JSON.stringify(r)).not.toContain('SECRET');
      expect(fetcher).toHaveBeenCalledTimes(status === 401 ? 4 : 2);
    }
  );
  it('401 refresh can recover; timeouts and malformed responses are safe', async () => {
    const { api, fetcher } = client();
    fetcher
      .mockReset()
      .mockResolvedValueOnce(response({ access_token: 'SECRET-TOKEN', expires_in: 7200 }))
      .mockResolvedValueOnce(response({}, 401))
      .mockResolvedValueOnce(response({ access_token: 'SECRET-TOKEN2', expires_in: 7200 }))
      .mockResolvedValueOnce(response(raw));
    expect((await api.watchlistItems(['123456789012']))[0].item).toBeDefined();
    for (const kind of ['timeout', 'malformed']) {
      const x = client();
      if (kind === 'timeout')
        x.fetcher.mockRejectedValue(new DOMException('SECRET', 'TimeoutError'));
      else x.fetcher.mockResolvedValue(response({ unexpected: 'SECRET' }));
      expect((await x.api.watchlistItems(['123456789012']))[0]).toMatchObject({ status: 502 });
    }
  });
  it('invalid IDs never cause network access', async () => {
    const { api, fetcher } = client();
    await expect(api.watchlistItems(['https://localhost'])).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
  });
});
describe('identity and seller observations', () => {
  it.each([
    [
      'Canon EF 22mm F2 STM',
      'Canon EF-S 22mm F2 STM',
      'Canon EF-M 22mm F2 STM',
      'Canon RF 22mm F2 STM',
    ],
    ['Sony E 50mm F1.8', 'Sony FE 50mm F1.8'],
    ['Nikon F 50mm F1.8', 'Nikon Z 50mm F1.8'],
    ['Sigma 30mm F1.4 DG DN', 'Sigma 30mm F1.4 DC DN'],
    ['PILOT MYU 701', 'PILOT MYU Stripe', 'PILOT MYU 90'],
    ['SEIKO 8J41-6140', 'SEIKO 8J41-6141'],
  ])('does not collapse explicit model families: %j', (...titles: string[]) => {
    const ids = titles.map((t) => watchlistIdentity(t));
    expect(ids.every((x) => x.canonicalKey)).toBe(true);
    expect(new Set(ids.map((x) => x.canonicalKey)).size).toBe(titles.length);
  });
  it('unknown model has no signal, Low cannot yield BUY', () => {
    const x = watchlistIdentity('Unknown lens');
    expect(x.canonicalKey).toBeNull();
    expect(x.match.confidence).toBe('Low');
    expect(watchlistIdentity(raw.title).draft.identity).toBe('推定');
  });
  it('groups seller case-insensitively and prices by currency, counts unique sellers only', () => {
    const items = [
      item(),
      item({ sellerUsername: 'EXAMPLE_JAPAN', currency: 'EUR', price: '80' }),
      item({ sellerUsername: 'second' }),
      item({ sellerUsername: null }),
      item({ sellerUsername: 'third', title: 'unknown' }),
    ];
    const s = watchlistSellers(items);
    expect(s[0].count).toBe(2);
    expect(s[0].priceRanges).toHaveLength(2);
    expect(s[0].countries).toEqual([]);
    expect(s[0].shipsFromJapan).toBe(2);
    const signals = sellerSignals(items);
    expect(signals).toHaveLength(1);
    expect(signals[0].count).toBe(2);
    expect(signals[0].basis).toBe('タイトルからの推定');
    expect(watchlistItemSchema.safeParse({ ...items[0], recommendation: 'BUY' }).success).toBe(
      false
    );
  });
});
describe('repository and backups', () => {
  it('partial import, persistent dedup, review, ignore, promote atomically and backup round trip', async () => {
    const repo = await import('../src/server/watchlist'),
      base = await import('../src/server/repository');
    const provider = {
      watchlistItems: vi.fn(async (ids: string[]) =>
        ids.map((itemId) => ({
          itemId,
          item: normalizeWatchlistItem(
            { ...raw, itemId: `v1|${itemId}|0`, legacyItemId: itemId },
            itemId,
            Date.now()
          ),
        }))
      ),
    };
    const input = {
      text: 'https://ebay.com/itm/123456789012\nhttps://ebay.com/itm/123456789013\nhttps://fakeebay.com/itm/123456789014',
    };
    const r = await repo.importWatchlist(input, provider);
    expect(r.items).toHaveLength(2);
    expect(r.errors).toHaveLength(1);
    const id = r.items[0].id;
    repo.updateWatchlist(id, { notes: 'human note', status: 'reviewing' });
    expect(repo.listWatchlist().find((x) => x.id === id)?.status).toBe('reviewing');
    repo.updateWatchlist(id, { status: 'ignored' });
    const again = await repo.importWatchlist(input, provider);
    expect(again.updated).toBe(2);
    expect(repo.listWatchlist()).toHaveLength(2);
    expect(again.items[0]).toMatchObject({
      id,
      notes: 'human note',
      status: 'ignored',
      firstSeenAt: r.items[0].firstSeenAt,
      importedAt: r.items[0].importedAt,
    });
    expect(() =>
      repo.promoteWatchlist(id, { category: 'カメラ・レンズ', price: '', domesticShipping: '0' })
    ).toThrow();
    const unknown = repo.promoteWatchlist(r.items[1].id, {
      category: 'カメラ・レンズ',
      price: null,
      domesticShipping: null,
    });
    expect(unknown.product.price).toBeNull();
    expect(unknown.product.domesticShipping).toBeNull();
    const promoted = repo.promoteWatchlist(id, {
      category: 'カメラ・レンズ',
      price: '9000',
      domesticShipping: '700',
    });
    expect(promoted.product.identity).toBe('推定');
    expect(promoted.product.price).toBe('9000');
    expect(promoted.product.url).toBe('');
    expect(promoted.product.notes).toContain(r.items[0].url);
    expect(promoted.item.linkedProductId).toBe(promoted.product.id);
    expect(
      decisionIntelligence(promoted.product, [], [], settings, scenario).recommendation
    ).not.toBe('BUY');
    expect(
      repo.promoteWatchlist(id, { category: 'カメラ・レンズ', price: '0', domesticShipping: '0' })
        .product.id
    ).toBe(promoted.product.id);
    expect(base.dataset().products).toHaveLength(2);
    expect((await repo.importWatchlist(input, provider)).items[0]).toMatchObject({
      status: 'saved',
      linkedProductId: promoted.product.id,
      notes: 'human note',
    });
    const before = repo.listWatchlist();
    const b = base.backup();
    base.restore(b);
    expect(repo.listWatchlist()).toEqual(before);
    const value = JSON.parse(b.payload);
    delete value.data.watchlist;
    const payload = JSON.stringify(value);
    const legacy = { ...b, payload, sha256: createHash('sha256').update(payload).digest('hex') };
    expect(() => base.validateBackup(legacy)).not.toThrow();
    value.data.watchlist = [before[0], { ...before[0], id: randomUUID() }];
    const duplicate = JSON.stringify(value);
    expect(() =>
      base.validateBackup({
        ...b,
        payload: duplicate,
        sha256: createHash('sha256').update(duplicate).digest('hex'),
      })
    ).toThrow('重複');
    const failed = await repo.importWatchlist(
      { text: 'https://ebay.com/itm/123456789012' },
      { watchlistItems: async () => [{ itemId: '123456789012', error: '終了相当', status: 404 }] }
    );
    expect(failed.errors).toHaveLength(1);
    expect(repo.listWatchlist()).toEqual(before);
  });
});
