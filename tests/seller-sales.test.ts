import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { sellerSalesStats, sellerSaleDraft, type SellerSaleInput } from '../src/lib/seller-sales';

const directory = mkdtempSync(path.join(os.tmpdir(), 'jth-seller-sales-'));
beforeAll(() => vi.stubEnv('JTH_DATA_DIR', directory));
afterAll(async () => {
  const { sqlite } = await import('../src/server/db');
  sqlite().close();
  vi.unstubAllEnvs();
  rmSync(directory, { recursive: true, force: true });
});
async function fixture(name: string) {
  const sellers = await import('../src/server/seller-watch'),
    sales = await import('../src/server/seller-sales');
  const seller = sellers.registerSeller({ seller: name }).seller;
  const date = new Date().toISOString().slice(0, 10);
  const input: SellerSaleInput = {
    sellerUsername: name,
    ebayItemId: '123456789012',
    title: 'SYNTHETIC Canon EOS M body',
    soldDate: date,
    actualPrice: '100',
    currency: 'USD',
    quantity: 2,
    brand: 'Canon',
    model: 'EOS M',
    variant: 'Body only',
    condition: 'Used',
    sourceUrl: 'https://www.ebay.com/itm/123456789012',
    query: 'SYNTHETIC seller ' + name,
    raw: 'SYNTHETIC SOLD RECORD, not actual market data',
    retrievedAt: new Date().toISOString(),
    sourceRecordId: '',
    sellerConfirmed: true,
    saleConfirmed: true,
    priceConfirmed: true,
    identityConfirmed: true,
    excluded: false,
    exclusionReason: '',
  };
  return { seller, input, sellers, sales, date };
}
describe('seller sales evidence', () => {
  it('keeps actual prices separate and never creates Products or Sold comparables', async () => {
    const { seller, input, sales } = await fixture('sale_fixture_a');
    const event = sales.saveSellerSale(seller.id, input);
    expect(event.price).toBeNull();
    expect(event.currency).toBeNull();
    expect(event.saleEvidence?.actualPrice).toBe('100');
    const { dataset } = await import('../src/server/repository');
    expect(dataset().products).toHaveLength(0);
    expect(dataset().comparables).toHaveLength(0);
    expect(dataset().saleOutcomes).toHaveLength(0);
  });
  it('requires matching seller, source Item ID and valid dates', async () => {
    const { seller, input, sales } = await fixture('sale_fixture_b');
    expect(() =>
      sales.saveSellerSale(seller.id, { ...input, sellerUsername: 'someone_else' })
    ).toThrow('一致');
    expect(() =>
      sales.saveSellerSale(seller.id, {
        ...input,
        sourceUrl: 'https://www.ebay.com/itm/123456789099',
      })
    ).toThrow('一致');
    expect(() =>
      sales.saveSellerSale(seller.id, { ...input, retrievedAt: '2099-01-01T00:00:00Z' })
    ).toThrow('未来');
    expect(() => sales.saveSellerSale(seller.id, { ...input, soldDate: '2099-01-01' })).toThrow(
      '販売日'
    );
    expect(() =>
      sales.saveSellerSale(seller.id, { ...input, sourceUrl: 'https://ebay.com.evil.test/x' })
    ).toThrow();
  });
  it('does not count unknown, unconfirmed or MISSING evidence as sales', async () => {
    const { seller, input, sales, sellers, date } = await fixture('sale_fixture_c');
    const event = sales.saveSellerSale(seller.id, {
      ...input,
      sellerConfirmed: false,
      saleConfirmed: false,
      actualPrice: null,
      priceConfirmed: false,
      quantity: null,
    });
    const missing = {
      ...event,
      id: '11111111-1111-4111-8111-111111111111',
      kind: 'MISSING' as const,
      saleEvidence: undefined,
    };
    const stats = sellerSalesStats(
      [...sellers.listSellerWatch().events, missing],
      seller.id,
      date,
      date
    );
    expect(stats.count).toBe(0);
    expect(stats.pending).toHaveLength(1);
    expect(stats.currencies).toEqual([]);
  });
  it('deduplicates same-item/date records even with another source URL', async () => {
    const { seller, input, sales } = await fixture('sale_fixture_d');
    sales.saveSellerSale(seller.id, input);
    expect(() =>
      sales.saveSellerSale(seller.id, { ...input, sourceUrl: 'https://www.ebay.com/sh/research' })
    ).toThrow('保存済み');
    expect(() => sales.saveSellerSale(seller.id, { ...input, actualPrice: '500' })).toThrow(
      '保存済み'
    );
  });
  it('separates distinct source transaction rows and currencies without guessing quantities', async () => {
    const { seller, input, sales, sellers, date } = await fixture('sale_fixture_e');
    sales.saveSellerSale(seller.id, { ...input, sourceRecordId: 'transaction-one' });
    sales.saveSellerSale(seller.id, {
      ...input,
      sourceRecordId: 'transaction-two',
      actualPrice: '300',
      quantity: null,
    });
    sales.saveSellerSale(seller.id, {
      ...input,
      sourceRecordId: 'transaction-three',
      currency: 'EUR',
      actualPrice: '50',
      quantity: 1,
    });
    const stats = sellerSalesStats(sellers.listSellerWatch().events, seller.id, date, date);
    expect(stats.count).toBe(3);
    expect(stats.knownQuantity).toBe(3);
    expect(stats.unknownQuantityRecords).toBe(1);
    expect(stats.currencies.find((c) => c.currency === 'USD')).toMatchObject({
      median: 200,
      average: 200,
      min: 100,
      max: 300,
      knownQuantityRevenue: 200,
      unknownQuantityRecords: 1,
    });
    expect(stats.currencies.find((c) => c.currency === 'EUR')).toMatchObject({
      knownQuantityRevenue: 50,
    });
    expect(stats.products[0].count).toBe(3);
  });
  it('can count a confirmed sale with an unknown Best Offer price without inventing price statistics', async () => {
    const { seller, input, sales, sellers, date } = await fixture('sale_fixture_f');
    sales.saveSellerSale(seller.id, {
      ...input,
      actualPrice: null,
      currency: null,
      priceConfirmed: false,
    });
    const stats = sellerSalesStats(sellers.listSellerWatch().events, seller.id, date, date);
    expect(stats.count).toBe(1);
    expect(stats.currencies).toEqual([]);
    expect(() =>
      sales.saveSellerSale(seller.id, { ...input, sourceRecordId: 'different', actualPrice: null })
    ).toThrow('金額');
  });
  it('keeps original evidence on correction and supports exclusion with conflict protection', async () => {
    const { seller, input, sales, sellers, date } = await fixture('sale_fixture_g');
    const original = sales.saveSellerSale(seller.id, input);
    const corrected = sales.saveSellerSale(seller.id, {
      ...input,
      eventId: original.id,
      revision: 1,
      actualPrice: '150',
    });
    expect(corrected.saleRevisions?.[0].actualPrice).toBe('100');
    expect(corrected.saleEvidence?.revision).toBe(2);
    expect(() =>
      sales.saveSellerSale(seller.id, { ...input, eventId: original.id, revision: 1 })
    ).toThrow('変更');
    sales.saveSellerSale(seller.id, {
      ...input,
      eventId: original.id,
      revision: 2,
      excluded: true,
      exclusionReason: 'SYNTHETIC cancellation',
    });
    expect(sellerSalesStats(sellers.listSellerWatch().events, seller.id, date, date).count).toBe(0);
    expect(() => sellers.editSeller(seller.id, { sellerUsername: 'replacement_id' })).toThrow(
      '取得履歴'
    );
  });
  it('backs up, restores, rejects duplicates and reads backups with no sales fields', async () => {
    const { seller, input, sales, sellers } = await fixture('sale_fixture_h');
    sales.saveSellerSale(seller.id, input);
    const repo = await import('../src/server/repository');
    const before = repo.dataset();
    const b = repo.backup();
    repo.restore(b);
    expect(repo.dataset()).toEqual(before);
    const { createHash } = await import('node:crypto');
    const content = JSON.parse(b.payload);
    const event = content.data.sellerListingEvents.find(
      (e: { sellerId: string }) => e.sellerId === seller.id
    );
    content.data.sellerListingEvents.push({ ...event, id: '22222222-2222-4222-8222-222222222222' });
    const payload = JSON.stringify(content);
    expect(() =>
      repo.validateBackup({
        ...b,
        payload,
        sha256: createHash('sha256').update(payload).digest('hex'),
      })
    ).toThrow('重複');
    expect(sellers.listSellerWatch().events.length).toBe(before.sellerListingEvents.length);
    const legacy = JSON.parse(b.payload);
    legacy.data.sellerListingEvents = legacy.data.sellerListingEvents.filter(
      (e: { kind: string }) => e.kind !== 'SALE_EVIDENCE'
    );
    const legacyPayload = JSON.stringify(legacy);
    expect(() =>
      repo.validateBackup({
        ...b,
        payload: legacyPayload,
        sha256: createHash('sha256').update(legacyPayload).digest('hex'),
      })
    ).not.toThrow();
  });
  it('uses the existing Sold parser for editable drafts without confirming Best Offer prices', () => {
    const drafts = sellerSaleDraft(
      'Canon EOS M Body Only\nSold 2026-09-10\nUSD 200\nBest offer accepted\nhttps://www.ebay.com/itm/123456789012'
    );
    expect(drafts[0].ebayItemId).toBe('123456789012');
    expect(drafts[0].row.offer).toBe(true);
  });
});
