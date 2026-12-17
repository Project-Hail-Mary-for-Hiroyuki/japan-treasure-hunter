import { describe, it, expect } from 'vitest';
import {
  profit,
  assessment,
  marketStats,
  exclusionReason,
  normalizeModel,
  nextResearchStep,
} from '../src/lib/domain';
import { product, settings, scenario, comparable, NOW } from './fixtures';
import { productInput, settingsSchema } from '../src/lib/model';
describe('利益計算（AIを使わない）', () => {
  it('手計算に一致する・安全余裕を実費と分離する', () => {
    const p = profit(product, settings, scenario);
    expect(p).toMatchObject({
      gross: 11000,
      acquisition: 5600,
      ebay: 1100,
      fixed: 100,
      shipping: 1000,
      packaging: 100,
      costs: 7900,
      beforeReserve: 3100,
      reserve: 550,
      net: 2550,
      margin: 23.2,
      breakEven: 70,
      buyLimit: 4550,
      requiredSales: 4,
    });
  });
  it('購入者税を売上に加えず手数料だけ増やす', () => {
    const r = profit(product, settings, { ...scenario, buyerTaxUsd: '10' });
    expect(r.gross).toBe(11000);
    expect(r.net).toBe(2450);
    expect(r.breakEven).toBe(71.18);
  });
  it('購入者税を基礎額から除く設定が効く', () => {
    expect(
      profit(
        product,
        { ...settings, feesIncludeBuyerTax: false },
        { ...scenario, buyerTaxUsd: '10' }
      ).net
    ).toBe(2550);
  });
  it('損益分岐の価格では赤字にならない', () => {
    const r = profit(product, settings, scenario);
    expect(
      profit(product, settings, { ...scenario, saleUsd: String(r.breakEven) }).net
    ).toBeGreaterThanOrEqual(0);
    expect(
      profit(product, settings, { ...scenario, saleUsd: String(r.breakEven! - 0.01) }).net
    ).toBeLessThanOrEqual(0);
  });
  it('仕入上限では目標利益を残す', () => {
    const r = profit(product, settings, scenario);
    expect(profit({ ...product, price: String(r.buyLimit) }, settings, scenario).net).toBe(3000);
  });
  it('0除算と赤字の仕入上限を処理する', () => {
    const r = profit(product, settings, { ...scenario, saleUsd: '0', buyerShippingUsd: '0' });
    expect(r.margin).toBeNull();
    expect(r.buyLimit).toBeNull();
    expect(r.requiredSales).toBeNull();
  });
  it('高すぎる変動費率を拒否する', () =>
    expect(settingsSchema.safeParse({ ...settings, ebayPercent: 98 }).success).toBe(false));
});
describe('比較前の商品同定', () => {
  it('全半角・空白・ハイフンを正規化する', () =>
    expect(normalizeModel('８Ｊ４１ ６１４０')).toBe(normalizeModel('8J41-6140')));
  it('類似型番は人間が同一と指定しても除外する', () =>
    expect(exclusionReason(product, comparable({ model: '8J41-6030' }))).toContain('型番'));
  it.each([
    { variant: '黒文字盤' },
    { condition: '故障・部品取り' as const },
    { bundle: true },
    { priceConfirmed: false },
    { currency: 'EUR' as const },
    { kind: 'completed_unsold' as const },
  ])('異なる条件を統計に混ぜない: %j', (patch) =>
    expect(exclusionReason(product, comparable(patch))).not.toBeNull()
  );
  it('シリーズ型番だけでは比較できない', () =>
    expect(exclusionReason({ ...product, model: '7223' }, comparable({ model: '7223' }))).toContain(
      'シリーズ'
    ));
  it('推定を確認済みとして自動保存しない', () => {
    const {
      id: _id,
      status: _status,
      createdAt: _createdAt,
      updatedAt: _updatedAt,
      revision: _revision,
      ...input
    } = product;
    expect(productInput.parse({ ...input, identity: '推定' }).identity).toBe('推定');
    expect(productInput.safeParse({ ...input, identityEvidence: '' }).success).toBe(false);
  });
});
describe('統計と判定', () => {
  it('中央値・平均・送料不明を区別', () => {
    const cs = [
      comparable({ price: '100', shipping: null }),
      comparable({ price: '200' }),
      comparable({ price: '300' }),
    ];
    const m = marketStats(product, cs, NOW);
    expect(m).toMatchObject({
      count: 3,
      median: 200,
      mean: 200,
      q1: 150,
      q3: 250,
      totalMedian: 260,
      knownShippingCount: 2,
    });
  });
  it('90日を超える事例を最近の相場に混ぜない', () =>
    expect(marketStats(product, [comparable({ soldDate: '2025-01-01' })], NOW).count).toBe(0));
  it('外れ値を無断削除しない', () => {
    const cs = [100, 101, 102, 103, 10000].map((price) => comparable({ price: String(price) }));
    const m = marketStats(product, cs, NOW);
    expect(m.count).toBe(5);
    expect(m.outliers).toHaveLength(1);
  });
  it('Soldゼロはゼロ点や需要ゼロにしない', () => {
    const a = assessment(product, [], [], settings, scenario, NOW);
    expect(a.score).toBeNull();
    expect(a.decision).toBe('要確認');
    expect(a.reasons.join('')).toContain('不明');
  });
  it('高利益でも未確認の商品は仕入れ候補にならない', () => {
    const a = assessment(
      { ...product, identity: '推定' },
      [comparable(), comparable(), comparable()],
      [],
      settings,
      { ...scenario, saleUsd: '1000' },
      NOW
    );
    expect(a.decision).toBe('要確認');
    expect(a.score).toBeLessThanOrEqual(64);
  });
  it('重大リスクは点数によって打ち消せない', () =>
    expect(
      assessment(
        { ...product, blocked: true },
        [comparable(), comparable(), comparable()],
        [],
        settings,
        scenario,
        NOW
      ).blocking.join('')
    ).toContain('重大リスク'));
  it('古い為替と仮料率は候補承認を止める', () => {
    const a = assessment(
      product,
      [comparable(), comparable(), comparable()],
      [],
      { ...settings, fxDate: '2026-01-01', ratesConfirmed: false },
      scenario,
      NOW
    );
    expect(a.blocking.join('')).toContain('7日');
    expect(a.blocking.join('')).toContain('仮定');
  });
  it('価格根拠を逸脱した高値を推奨しない', () => {
    const a = assessment(
      product,
      [comparable(), comparable(), comparable()],
      [],
      settings,
      { ...scenario, saleUsd: '200' },
      NOW
    );
    expect(a.blocking.join('')).toContain('上回っています');
  });
  it('未観測の市場件数を低需要による見送りと混同しない', () => {
    const a = assessment(
      product,
      [comparable(), comparable(), comparable()],
      [],
      settings,
      scenario,
      NOW
    );
    expect(a.recommendation).toBe('WATCH');
    expect(a.ratio).toBeNull();
    expect(a.reasons.join('')).toContain('需要');
  });
});
describe('次にやること', () => {
  it('不足情報から次の調査を1つに絞る', () => {
    expect(nextResearchStep({ ...product, model: '' }, [], NOW).key).toBe('identity');
    expect(nextResearchStep({ ...product, price: null }, [], NOW).key).toBe('domestic');
    expect(nextResearchStep(product, [], NOW).key).toBe('sold');
    expect(nextResearchStep(product, [comparable(), comparable(), comparable()], NOW).key).toBe(
      'profit'
    );
  });
});
