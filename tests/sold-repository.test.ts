import { beforeAll, it, expect } from 'vitest';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { emptyProduct, type ComparableInput, type Product } from '../src/lib/model';
import { marketStats } from '../src/lib/domain';
import { savedSoldBatches } from '../src/lib/sold-import';
import { researchEstimate } from '../src/lib/research';
import { settings, scenario } from './fixtures';
let repo: typeof import('../src/server/repository');
beforeAll(async () => {
  process.env.JTH_DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'jth-sold-'));
  repo = await import('../src/server/repository');
});
const day = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
function product() {
  return repo.createProduct({
    ...emptyProduct,
    name: 'SYNTHETIC EOS M',
    brand: 'Canon',
    model: 'EOS M',
    category: 'カメラ・レンズ',
    identity: '確認済み',
    identityEvidence: 'SYNTHETIC identity',
    condition: '中古・動作確認済み',
    variant: 'black',
  });
}
function batch(p: Product, count = 1, title = 'Canon EOS M Body Only') {
  return repo.importSoldBatch(p.id, {
    text: Array.from(
      { length: count },
      (_, i) =>
        `Sold ${day}\n${title}\nUS $${100 + i * 10}.00\nBuy It Now\nhttps://www.ebay.com/itm/99999000000${i}`
    ).join('\n\n'),
    query: 'SYNTHETIC Sold only',
    url: 'https://www.ebay.com/sch/i.html?LH_Sold=1',
  });
}
function value(i = 0): ComparableInput {
  return {
    title: 'SYNTHETIC EOS M',
    brand: 'Canon',
    model: 'EOS M',
    variant: 'black',
    condition: '中古・動作確認済み',
    kind: 'sold',
    match: '同一・人間確認済み',
    price: String(100 + i * 10),
    shipping: null,
    currency: 'USD',
    priceConfirmed: true,
    format: '固定価格',
    bestOffer: false,
    bundle: false,
    soldDate: day,
    url: `https://www.ebay.com/itm/99999000000${i}`,
    query: 'SYNTHETIC',
    sourceName: 'SYNTHETIC',
    capturedAt: new Date().toISOString(),
    evidence: 'SYNTHETIC confirmed evidence',
    sellerCountry: '',
    buyerCountry: '',
  };
}
function review(p: Product, batchId: string, index = 0, confirmed = true) {
  return repo.reviewSoldRow(p.id, batchId, {
    action: 'save',
    index,
    revision: repo.dataset().products.find((x) => x.id === p.id)!.revision,
    soldObserved: true,
    same: true,
    priceConfirmed: confirmed,
    value: value(index),
  });
}
it('原文を一括保存しても実売・同定の確認済み情報を増やさない', () => {
  const p = product(),
    before = repo.dataset(),
    b = batch(p, 3),
    after = repo.dataset();
  expect(after.comparables).toEqual(before.comparables);
  expect(after.assertions).toEqual(before.assertions);
  expect(savedSoldBatches(after.sources, p.id)[0].pending).toHaveLength(3);
  expect(batch(p, 3).duplicate).toBe(true);
  expect(repo.dataset()).toEqual(after);
  const original = after.sources.find((s) => s.id === b.sourceId)!;
  review(p, b.sourceId);
  expect(repo.dataset().sources.find((s) => s.id === b.sourceId)).toEqual(original);
  expect(savedSoldBatches(repo.dataset().sources, p.id)[0].pending).toHaveLength(2);
  review(p, b.sourceId);
  expect(repo.dataset().comparables.filter((x) => x.productId === p.id)).toHaveLength(1);
});
it('類似型番とセットを同一商品として承認させない', () => {
  for (const title of ['Canon EOS M10 Body Only', 'Canon EOS M with Lens']) {
    const p = product(),
      b = batch(p, 1, title);
    expect(() => review(p, b.sourceId)).toThrow('一致しません');
    expect(savedSoldBatches(repo.dataset().sources, p.id)[0].pending).toHaveLength(1);
  }
});
it('成約価格未確認は統計に採用せず、確認後は既存事例を修正できる', () => {
  const p = product(),
    b = batch(p);
  review(p, b.sourceId, 0, false);
  expect(marketStats(p, repo.dataset().comparables).count).toBe(0);
  const c = repo.dataset().comparables.find((c) => c.productId === p.id)!;
  const current = repo.dataset().products.find((x) => x.id === p.id)!;
  repo.updateComparable(p.id, c.id, { revision: current.revision, value: value() });
  expect(marketStats(p, repo.dataset().comparables).count).toBe(1);
  expect(() =>
    repo.updateComparable(p.id, c.id, { revision: current.revision, value: value() })
  ).toThrow('再読み込み');
});
it('3件確認後に国内候補の一括試算へ使え、個別送料を引き継ぐ', () => {
  const p = product(),
    b = batch(p, 3);
  for (let i = 0; i < 3; i++) review(p, b.sourceId, i);
  repo.saveSettings({ ...settings, fxDate: new Date().toISOString().slice(0, 10) });
  repo.saveAnalysis(p.id, {
    ...scenario,
    shippingQuote: {
      destination: 'US',
      weightGrams: 800,
      service: 'TEST',
      costYen: '2300',
      packagingYen: '200',
      source: 'TEST QUOTE',
      confirmed: true,
    },
  });
  const data = repo.dataset(),
    row = {
      name: 'SYNTHETIC DOMESTIC',
      brand: 'Canon',
      model: 'EOS M',
      variant: 'black',
      category: 'カメラ・レンズ' as const,
      condition: '中古・動作確認済み' as const,
      price: '3000',
      domesticShipping: '500',
      url: '',
      bundle: false,
      referenceProductId: p.id,
      useReference: true,
      stage: '未選別' as const,
    };
  const r = researchEstimate(row, data);
  expect(r.stats?.count).toBe(3);
  expect(r.stats?.median).toBe(110);
  expect(r.calc).not.toBeNull();
  expect(r.calc?.shipping).toBe(2300);
  const backup = repo.backup();
  repo.restore(backup);
  expect(repo.dataset()).toEqual(data);
});
it('対象外の行も原文を残し、別商品の資料を確認できない', () => {
  const p = product(),
    b = batch(p);
  repo.reviewSoldRow(p.id, b.sourceId, { action: 'dismiss', index: 0, revision: p.revision });
  expect(savedSoldBatches(repo.dataset().sources, p.id)[0].pending).toHaveLength(0);
  const other = product();
  expect(() => review(other, b.sourceId)).toThrow('元の一括資料');
});
it('転記誤りは明示的な人間の修正で解決し、元資料を保持する', () => {
  const p = product(),
    b = batch(p, 1, 'Canon EOS M10 Body Only'),
    original = repo.dataset().sources.find((x) => x.id === b.sourceId);
  expect(() => review(p, b.sourceId)).toThrow('一致しません');
  repo.reviewSoldRow(p.id, b.sourceId, {
    action: 'save',
    index: 0,
    revision: p.revision,
    soldObserved: true,
    transcriptionCorrected: true,
    same: true,
    priceConfirmed: true,
    value: value(),
  });
  expect(repo.dataset().sources.find((x) => x.id === b.sourceId)).toEqual(original);
  expect(marketStats(p, repo.dataset().comparables).count).toBe(1);
  const p2 = product(),
    b2 = batch(p2, 1, 'Canon EOS M10 Body Only');
  expect(() =>
    repo.reviewSoldRow(p2.id, b2.sourceId, {
      action: 'save',
      index: 0,
      revision: p2.revision,
      soldObserved: true,
      transcriptionCorrected: true,
      same: true,
      priceConfirmed: true,
      value: { ...value(), model: 'EOS M10' },
    })
  ).toThrow('一致しません');
});
