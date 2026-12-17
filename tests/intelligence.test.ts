import { describe, it, expect } from 'vitest';
import {
  canonicalProductKey,
  decisionIntelligence,
  marketIntelligence,
  productMatchConfidence,
  scoreProcurementSource,
  type MarketSnapshot,
} from '../src/lib/intelligence';
import { emptyCameraState } from '../src/lib/camera';
import { product, comparable, settings, scenario, NOW } from './fixtures';

describe('Product Identity / match confidence', () => {
  it('完全一致はHighになり、canonical keyが安定する', () => {
    expect(productMatchConfidence(product, comparable()).confidence).toBe('High');
    expect(canonicalProductKey(product)).toBe(
      canonicalProductKey({ ...product, brand: 'ＳＥＩＫＯ', model: '8J41 6140' })
    );
  });
  it('似た型番を別商品としてLowにする', () => {
    const r = productMatchConfidence(product, comparable({ model: '8J41-6141' }));
    expect(r.confidence).toBe('Low');
    expect(r.reasons.join('')).toContain('型番不一致');
  });
  it('付属品差・状態差をconfidence理由に残す', () => {
    const state: NonNullable<typeof product.cameraState> = {
      ...emptyCameraState,
      appearance: '目立つ傷なし',
      appearanceBasis: '実物で確認',
      operation: '自分で動作確認済み',
      optics: '対象外（ボディのみ）',
      opticsBasis: '実物で確認',
      kit: 'ボディのみ',
      kitBasis: '実物で確認',
      accessories: ['バッテリー'],
      accessoriesBasis: '実物で確認',
    };
    const p = { ...product, cameraState: state };
    const c = comparable({
      cameraState: { ...state, accessories: ['充電器'] },
      condition: '故障・部品取り',
    });
    const r = productMatchConfidence(p, c);
    expect(r.reasons.join('')).toMatch(/状態不一致|付属品/);
  });
});

describe('Market intelligence / BUY WATCH SKIP', () => {
  const rich = () => [150, 150, 150, 150, 160, 170].map((x) => comparable({ price: String(x) }));
  it('Sold多数・型番確認済み・下振れ利益ありはBUY候補', () => {
    const r = decisionIntelligence(
      product,
      rich(),
      [],
      settings,
      { ...scenario, saleUsd: '150' },
      NOW
    );
    expect(r.recommendation).toBe('BUY');
    expect(r.market.sampleSize).toBe(6);
    expect(r.redFlags).toEqual([]);
  });
  it('Sold1件はWATCHに寄せる', () => {
    const r = decisionIntelligence(
      product,
      [comparable({ price: '170' })],
      [],
      settings,
      scenario,
      NOW
    );
    expect(r.recommendation).toBe('WATCH');
    expect(r.redFlags).toContain('SOLD_SAMPLE_TOO_SMALL');
  });
  it('確認済み検索でSoldゼロならSKIP', () => {
    const searches = [
      {
        id: '11111111-1111-4111-8111-111111111111',
        productId: product.id,
        query: 'synthetic',
        url: 'https://example.com/search',
        observedAt: NOW.toISOString(),
        days: 30,
        soldCount: 0,
        activeCount: 10,
        complete: true,
        notes: 'synthetic',
      },
    ];
    const r = decisionIntelligence(product, [], searches, settings, scenario, NOW);
    expect(r.recommendation).toBe('SKIP');
  });
  it('Expectedは黒字でもDownside赤字ならSKIP', () => {
    const rows = [10, 20, 200, 210].map((x) => comparable({ price: String(x) }));
    const r = decisionIntelligence(product, rows, [], settings, scenario, NOW);
    expect(r.profits.expectedProfit).not.toBeNull();
    expect(r.profits.downsideProfit).toBeLessThan(0);
    expect(r.redFlags).toContain('NEGATIVE_DOWNSIDE_PROFIT');
    expect(r.recommendation).toBe('SKIP');
  });
  it('売切れメルカリ候補はSource Scoreが高くてもSKIP', () => {
    const p = { ...product, notes: 'メルカリの元画面に「売り切れ」と表示' };
    const source = {
      productIds: [p.id],
      successfulPurchaseCount: 10,
      successfulSaleCount: 10,
      problemCount: 0,
    };
    expect(scoreProcurementSource(source, [p]).score).toBeGreaterThan(75);
    const r = decisionIntelligence(p, rich(), [], settings, scenario, NOW);
    expect(r.redFlags).toContain('LISTING_ALREADY_SOLD');
    expect(r.recommendation).toBe('SKIP');
  });
  it('古い市場証拠にSTALE_SOURCE_DATAを付ける', () => {
    const old = rich().map((x) => ({ ...x, capturedAt: '2026-08-01T00:00:00.000Z' }));
    const r = decisionIntelligence(product, old, [], settings, scenario, NOW);
    expect(r.redFlags).toContain('STALE_SOURCE_DATA');
    expect(r.recommendation).toBe('WATCH');
  });
  it('Product Research集計は需要指標を補えるが、行単位Sold不足を隠さない', () => {
    const snapshot: MarketSnapshot = {
      id: '22222222-2222-4222-8222-222222222222',
      productId: product.id,
      provider: 'Manual Import',
      retrievedAt: NOW.toISOString(),
      query: 'SEIKO 8J41-6140',
      productIdentity: canonicalProductKey(product),
      sourceUrl: 'https://www.ebay.com/sh/research',
      evidence: 'SYNTHETIC TEST',
      metrics: {
        soldCount: 24,
        activeListingCount: 12,
        sellThroughRate: 0.5,
        medianSoldPrice: null,
        averageSoldPrice: 155,
        p25SoldPrice: null,
        p75SoldPrice: null,
        minSoldPrice: 120,
        maxSoldPrice: 190,
        averageShipping: 15,
        lastSoldDate: '2026-09-18',
        sampleSize: 0,
        dataSource: 'eBay Product Research（ユーザー確認・手動記録）',
      },
    };
    const market = marketIntelligence(product, [comparable({ price: '170' })], [], [snapshot], NOW);
    expect(market.soldCount).toBe(24);
    expect(market.averageSoldPrice).toBe(155);
    expect(market.sampleSize).toBe(1);
    const r = decisionIntelligence(
      product,
      [comparable({ price: '170' })],
      [],
      settings,
      scenario,
      NOW,
      [snapshot]
    );
    expect(r.recommendation).toBe('WATCH');
    expect(r.redFlags).toContain('SOLD_SAMPLE_TOO_SMALL');
  });
});
