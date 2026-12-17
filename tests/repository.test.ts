import { beforeAll, describe, it, expect } from 'vitest';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { product, comparable, settings, scenario } from './fixtures';
import { randomUUID } from 'node:crypto';
import type { EbayListing } from '../src/lib/ebay';
let repo: typeof import('../src/server/repository');
let csv: typeof import('../src/server/csv');
beforeAll(async () => {
  process.env.JTH_DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'jth-test-'));
  repo = await import('../src/server/repository');
  csv = await import('../src/server/csv');
});
function input() {
  const {
    id: _id,
    status: _status,
    createdAt: _createdAt,
    updatedAt: _updatedAt,
    revision: _revision,
    ...value
  } = product;
  return value;
}
describe('ローカル保存・原文・復旧', () => {
  it('APIの出品資料と試算を保存するが実売・確認済み主張を増やさない', () => {
    const p = repo.createProduct(input());
    const before = repo.dataset();
    const listing: EbayListing = {
      selectionId: randomUUID(),
      itemId: 'v1|123456789012|0',
      title: 'SYNTHETIC API LISTING',
      url: 'https://www.ebay.com/itm/123456789012',
      price: '120',
      currency: 'USD',
      condition: 'Used',
      sellerCountry: 'JP',
      buyingOptions: ['FIXED_PRICE'],
      query: 'SYNTHETIC',
      capturedAt: new Date().toISOString(),
      marketplace: 'EBAY_US',
      kind: 'active',
    };
    const result = repo.saveEbayTrial(p.id, listing, {
      revision: p.revision,
      buyerShippingUsd: '17',
      buyerTaxUsd: '2',
    });
    const after = repo.dataset();
    expect(result.scenario).toMatchObject({
      saleUsd: '120',
      buyerShippingUsd: '17',
      buyerTaxUsd: '2',
      priceSourceKind: 'active',
    });
    expect(after.comparables).toEqual(before.comparables);
    expect(after.assertions).toEqual(before.assertions);
    expect(after.settings).toEqual(before.settings);
    const source = after.sources.find((s) => s.id === result.scenario.priceSourceId)!;
    expect(JSON.parse(source.raw)).toEqual(listing);
    expect(source.query).toContain('FIXED_PRICE');
    expect(after.analyses.find((a) => a.id === result.analysisId)?.input.scenario).toEqual(
      result.scenario
    );
    expect(() =>
      repo.saveEbayTrial(p.id, listing, {
        revision: p.revision,
        buyerShippingUsd: '0',
        buyerTaxUsd: '0',
      })
    ).toThrow('再読み込み');
    expect(repo.dataset()).toEqual(after);
    const backup = repo.backup();
    repo.restore(backup);
    expect(repo.dataset()).toEqual(after);
  });
  it('商品・出典・主張・状態履歴を同じtransactionで保存', () => {
    const p = repo.createProduct(input()),
      d = repo.dataset();
    expect(d.products.find((x) => x.id === p.id)).toBeTruthy();
    expect(d.sources.filter((x) => x.productId === p.id)).toHaveLength(1);
    expect(d.assertions.filter((x) => x.productId === p.id)).toHaveLength(5);
    expect(d.history.filter((x) => x.productId === p.id)).toHaveLength(1);
  });
  it('古いリビジョンからの上書きを防止', () => {
    const p = repo.createProduct(input());
    repo.updateProduct(p.id, { ...input(), notes: 'update' }, 1);
    expect(() => repo.updateProduct(p.id, input(), 1)).toThrow('別の画面');
  });
  it('Sold証拠の重複を防止し出典を孤立させない', () => {
    const p = repo.createProduct(input());
    const {
      id: _id,
      productId: _productId,
      sourceId: _sourceId,
      createdAt: _createdAt,
      ...c
    } = comparable({
      url: 'https://www.ebay.com/itm/123456789012?utm_source=one',
    });
    repo.createComparable(p.id, c);
    const before = repo.dataset().sources.length;
    expect(() =>
      repo.createComparable(p.id, {
        ...c,
        url: 'https://www.ebay.com/itm/title/123456789012?utm_source=two',
      })
    ).toThrow('登録済み');
    expect(repo.dataset().sources).toHaveLength(before);
  });
  it('不十分なデータで仕入れ候補へ変更できない', () => {
    const p = repo.createProduct(input());
    expect(() =>
      repo.changeStatus(p.id, { status: '仕入れ候補', reason: 'test', revision: 1, scenario })
    ).toThrow();
  });
  it('計算保存後の設定変更は過去の計算を改変しない', () => {
    const p = repo.createProduct(input());
    repo.saveSettings(settings);
    const a = repo.saveAnalysis(p.id, scenario);
    repo.saveSettings({ ...settings, fx: '200' });
    const old = repo.dataset().analyses.find((x) => x.id === a.id)!;
    expect((old.input.settings as typeof settings).fx).toBe('100');
  });
  it('バックアップを検証し完全に復旧する', () => {
    const before = repo.dataset(),
      b = repo.backup();
    expect(repo.validateBackup(b).products).toBe(before.products.length);
    repo.createProduct({ ...input(), name: 'after backup' });
    repo.restore(b);
    expect(repo.dataset()).toEqual(before);
  });
  it('破損したバックアップは既存データを変更しない', () => {
    const before = repo.dataset(),
      b = repo.backup();
    expect(() => repo.restore({ ...b, payload: b.payload + ' ' })).toThrow('チェックサム');
    expect(repo.dataset()).toEqual(before);
  });
  it('CSVの一行に不正があれば全件登録しない', () => {
    const before = repo.dataset().products.length;
    expect(() => csv.importCsv('name,price\nvalid,300\ninvalid,-10')).toThrow('3行目');
    expect(repo.dataset().products).toHaveLength(before);
  });
  it('CSVのカンマ・改行・式を安全に処理', () => {
    const rows = csv.previewCsv('name,price,notes\n"test, item",100,"line1\nline2"');
    expect(rows[0].notes).toBe('line1\nline2');
    const data = repo.dataset();
    expect(csv.exportCsv({ ...data, products: [{ ...product, name: '=1+1' }] })).toContain("'=1+1");
  });
});
