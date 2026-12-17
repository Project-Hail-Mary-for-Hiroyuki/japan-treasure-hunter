import { it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { discover, marketProduct } from '../src/lib/discovery';
import {
  discoveryResearchQueue,
  discoveryProgress,
  discoveryAction,
} from '../src/lib/discovery-workflow';
import { type Dataset, type MarketProfile, type ResearchCandidate } from '../src/lib/model';
import { product, comparable, settings, NOW } from './fixtures';
function data(): Dataset {
  const p: MarketProfile = {
    id: randomUUID(),
    brand: 'Canon',
    model: 'EOS M',
    category: 'カメラ・レンズ',
    variant: 'black',
    condition: '中古・動作確認済み',
    notes: 'SYNTHETIC',
    rarityEvidence: '',
    rarityUrl: '',
    revision: 1,
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    sources: [],
    comparables: [],
  };
  p.comparables = [100, 200, 300].map((price) =>
    comparable({
      productId: p.id,
      brand: p.brand,
      model: p.model,
      variant: p.variant,
      price: String(price),
    })
  );
  const r: ResearchCandidate = {
    id: randomUUID(),
    name: 'SYNTHETIC Canon EOS M',
    brand: 'Canon',
    model: 'EOS M',
    category: p.category,
    variant: '',
    condition: null,
    price: '1000',
    domesticShipping: '0',
    bundle: null,
    url: 'https://example.com/synthetic',
    referenceProductId: null,
    useReference: false,
    stage: '未選別',
    revision: 1,
    fingerprint: randomUUID(),
    raw: 'SYNTHETIC ONLY',
    query: 'SYNTHETIC',
    searchUrl: '',
    capturedAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    productId: null,
  };
  return {
    watchedSellers: [],
    sellerListings: [],
    sellerListingEvents: [],
    watchlist: [],
    marketSnapshots: [],
    treasures: [],
    procurementSources: [],
    saleOutcomes: [],
    demandObservations: [],
    marketProfiles: [p],
    research: [r],
    products: [],
    comparables: [],
    sources: [],
    assertions: [],
    history: [],
    searches: [],
    analyses: [],
    cameraCatalog: [],
    settings: { ...settings },
  };
}
it('独立した海外相場から下位25%価格で候補を発見し、元データを変更しない', () => {
  const d = data(),
    before = structuredClone(d),
    r = discover(d, NOW)[0];
  expect(r.entry?.stats.q1).toBe(150);
  expect(r.calc?.net).toBe(10550);
  expect(r.calc?.buyLimit).toBe(8550);
  expect(r.status).toBe('価格差候補（仮）');
  expect(d).toEqual(before);
  expect(d.products).toHaveLength(0);
  expect(marketProduct(d.marketProfiles[0]).price).toBe('0');
});
it('EOS MとM10を混ぜない・商品名と抽出型番の矛盾も止める', () => {
  const d = data();
  d.research[0].name = 'Canon EOS M10';
  expect(discover(d, NOW)[0].calc).toBeNull();
  d.research[0].model = 'EOS M10';
  expect(discover(d, NOW)[0].status).toBe('実売相場の調査待ち');
});
it('文字からの機種候補もブランドと具体型番が一意な場合だけ', () => {
  const d = data();
  d.research[0].model = '';
  d.research[0].brand = '';
  expect(discover(d, NOW)[0].calc).not.toBeNull();
  d.research[0].name = 'Canon EOS M10';
  expect(discover(d, NOW)[0].status).toBe('型番の確認が必要');
});
it('既知の仕様・状態・セットが違う場合は計算しない', () => {
  for (const patch of [
    { variant: 'silver' },
    { condition: '故障・部品取り' as const },
    { bundle: true },
  ]) {
    const d = data();
    Object.assign(d.research[0], patch);
    expect(discover(d, NOW)[0].status).toBe('条件が異なる');
    expect(discover(d, NOW)[0].calc).toBeNull();
  }
});
it('複数の比較条件では高値を自動選択しない', () => {
  const d = data();
  d.marketProfiles.push({
    ...structuredClone(d.marketProfiles[0]),
    id: randomUUID(),
    variant: 'silver',
  });
  expect(discover(d, NOW)[0].status).toBe('比較条件を選ぶ');
  expect(
    discover(d, NOW, { choices: { [d.research[0].id]: d.marketProfiles[0].id } })[0].calc
  ).not.toBeNull();
});
it('未確認・出品価格・別通貨・期限外の販売事例で件数を水増ししない', () => {
  for (const patch of [
    { match: '未確認' as const },
    { kind: 'active' as const },
    { currency: 'JPY' as const },
    { soldDate: '2025-01-01' },
    { priceConfirmed: false },
  ]) {
    const d = data();
    Object.assign(d.marketProfiles[0].comparables[0], patch);
    const r = discover(d, NOW)[0];
    expect(r.calc).toBeNull();
    expect(r.status).toBe('実売相場の調査待ち');
    expect(r.reasons.join('')).toContain('希少品か需要不足かは未判定');
  }
});
it('不明の送料は0円にせず、利用者の仮定だけ一時利用', () => {
  const d = data();
  d.research[0].domesticShipping = null;
  expect(discover(d, NOW)[0].status).toBe('国内価格・送料を確認');
  expect(discover(d, NOW, { shipping: '500' })[0].calc?.net).toBe(10050);
  expect(discover(d, NOW, { shipping: '-1' })[0].calc).toBeNull();
  expect(d.research[0].domesticShipping).toBeNull();
});
it('古い国内価格・為替を現在の利益と扱わない', () => {
  const d = data();
  d.research[0].capturedAt = '2026-09-01T00:00:00Z';
  expect(discover(d, NOW)[0].status).toBe('国内価格が古い');
  d.research[0].capturedAt = NOW.toISOString();
  d.settings.fxDate = '2026-09-01';
  expect(discover(d, NOW)[0].status).toBe('為替を更新');
});
it('費用未確認では価格差候補と認定しない', () => {
  const d = data();
  d.settings.ratesConfirmed = false;
  expect(discover(d, NOW)[0].status).toBe('費用の確認が必要');
});
it('見送り・詳細登録済みを除外し、有望な個体を利益順に表示', () => {
  const d = data(),
    r = d.research[0];
  d.research.push(
    { ...r, id: randomUUID(), price: '2000' },
    { ...r, id: randomUUID(), stage: '見送り' },
    { ...r, id: randomUUID(), productId: product.id }
  );
  const found = discover(d, NOW);
  expect(found).toHaveLength(2);
  expect(found[0].row.id).toBe(r.id);
});

it('相場調査は関係する候補数順にし、同じ資料の実売件数を足し合わせない', () => {
  const d = data();
  d.marketProfiles[0].comparables = d.marketProfiles[0].comparables.slice(0, 2);
  const r = d.research[0];
  d.research.push(
    { ...r, id: randomUUID() },
    { ...r, id: randomUUID(), name: 'Canon EOS M10', model: 'EOS M10' }
  );
  const before = structuredClone(d),
    queue = discoveryResearchQueue(discover(d, NOW));
  expect(queue).toHaveLength(2);
  expect(queue[0].candidateIds).toHaveLength(2);
  expect(queue[0].soldCount).toBe(2);
  expect(queue[0].missingSales).toBe(1);
  expect(queue[0].action.id).toBe(d.marketProfiles[0].id);
  expect(queue[0].action.view).toBe('markets');
  expect(d).toEqual(before);
});
it('相場がない場合も既知の仕様・状態と不明を別の調査にする', () => {
  const d = data();
  d.marketProfiles = [];
  const r = d.research[0];
  d.research.push(
    { ...r, id: randomUUID(), variant: 'silver' },
    { ...r, id: randomUUID(), condition: '故障・部品取り' },
    { ...r, id: randomUUID(), stage: '見送り' },
    { ...r, id: randomUUID(), model: '', name: '不明な商品' }
  );
  const queue = discoveryResearchQueue(discover(d, NOW));
  expect(queue).toHaveLength(3);
  expect(queue.every((q) => q.candidateIds.length === 1)).toBe(true);
});
it('異なる参照条件を自動選択せず、費用未確認を計算可能率に含めない', () => {
  const d = data();
  d.marketProfiles.push({
    ...structuredClone(d.marketProfiles[0]),
    id: randomUUID(),
    variant: 'silver',
  });
  const ambiguous = discover(d, NOW);
  expect(discoveryResearchQueue(ambiguous)).toHaveLength(0);
  expect(discoveryAction(ambiguous[0]).view).toBe('select');
  d.marketProfiles.pop();
  d.settings.ratesConfirmed = false;
  const blocked = discover(d, NOW);
  expect(blocked[0].calc).not.toBeNull();
  expect(discoveryProgress(blocked).calculable).toBe(0);
  expect(discoveryAction(blocked[0]).view).toBe('settings');
});
it('比較可能率は利益判定と区別し、空集合でも有限。詳細確認へ進んでも承認しない', () => {
  const d = data(),
    found = discover(d, NOW);
  expect(discoveryProgress(found).percent).toBe(100);
  expect(discoveryProgress([]).percent).toBe(0);
  expect(discoveryAction(found[0]).view).toBe('research-detail');
  expect(d.research[0].stage).toBe('未選別');
  d.research[0].category = null;
  expect(discoveryAction(discover(d, NOW)[0]).view).toBe('research');
});

it('参照先が同じでも仕様不明と仕様確認済みの候補を一緒にしない', () => {
  const d = data();
  d.marketProfiles[0].comparables = [];
  d.research.push({ ...d.research[0], id: randomUUID(), variant: d.marketProfiles[0].variant });
  expect(discoveryResearchQueue(discover(d, NOW))).toHaveLength(2);
});
