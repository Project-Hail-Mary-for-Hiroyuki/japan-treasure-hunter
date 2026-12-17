import { it, expect, vi } from 'vitest';
import { randomUUID, createHash } from 'node:crypto';
vi.hoisted(() => {
  const fs = require('node:fs'),
    os = require('node:os'),
    path = require('node:path');
  process.env.JTH_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'jth-reference-migration-'));
});
it('migrates a populated v8 DB and old JSON backups without changing existing IDs or product rows', async () => {
  const storage = await import('../src/server/db'),
    r = await import('../src/server/seller-watch'),
    base = await import('../src/server/repository');
  const seller = r.registerSeller({ seller: 'old_seller' }).seller,
    at = new Date().toISOString();
  const item = {
    id: randomUUID(),
    sellerId: seller.id,
    ebayItemId: '777000000099',
    title: 'Canon EF 50mm F1.8 STM',
    url: 'https://www.ebay.com/itm/777000000099',
    price: '99',
    currency: 'USD',
    condition: 'Used',
    category: 'Lens',
    itemLocationCountry: 'JP',
    firstSeenAt: at,
    lastSeenAt: at,
    status: 'MISSING',
    lastEvent: 'MISSING',
    priceChangedAt: null,
    linkedProductId: null,
    canonicalCandidateKey: null,
    identityConfidence: 'Low',
    rawRelevantFields: { buyingOptions: ['FIXED_PRICE'] },
    updatedAt: at,
  };
  const legacySeller = { ...seller } as Record<string, unknown>;
  delete legacySeller.sellerType;
  delete legacySeller.identityVerification;
  storage
    .sqlite()
    .prepare('UPDATE watched_sellers SET data=? WHERE id=?')
    .run(JSON.stringify(legacySeller), seller.id);
  storage
    .sqlite()
    .prepare(
      'INSERT INTO seller_listings(id,seller_id,ebay_item_id,linked_product_id,data) VALUES(?,?,?,?,?)'
    )
    .run(item.id, seller.id, item.ebayItemId, null, JSON.stringify(item));
  storage.sqlite().pragma('user_version = 8');
  storage.sqlite().close();
  vi.resetModules();
  const next = await import('../src/server/db'),
    nextRepo = await import('../src/server/repository'),
    sellers = await import('../src/server/seller-watch');
  expect(next.sqlite().pragma('user_version', { simple: true })).toBe(10);
  expect(sellers.listSellerWatch().sellers[0]).toMatchObject({
    id: seller.id,
    sellerType: 'sourcing',
    identityVerification: 'unknown',
  });
  expect(sellers.listSellerWatch().listings[0]).toMatchObject({
    id: item.id,
    status: 'MISSING',
    shipping: null,
    previousPrice: null,
    descriptionStudy: null,
    savedReference: null,
  });
  const backup = nextRepo.backup(),
    payload = JSON.parse(backup.payload);
  payload.data.watchedSellers = [legacySeller];
  payload.data.sellerListings = [item];
  const raw = JSON.stringify(payload);
  nextRepo.restore({
    ...backup,
    payload: raw,
    sha256: createHash('sha256').update(raw).digest('hex'),
  });
  expect(sellers.listSellerWatch().sellers[0].sellerType).toBe('sourcing');
  expect(sellers.listSellerWatch().listings[0].savedReference).toBeNull();
  expect(nextRepo.dataset().products).toEqual([]);
});
