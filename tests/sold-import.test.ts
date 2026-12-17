import { it, expect } from 'vitest';
import { parseSoldText, mismatchWarnings, modelHints } from '../src/lib/sold-import';
import { profit, assessment, effectiveSettings } from '../src/lib/domain';
import { scenarioSchema } from '../src/lib/model';
import { product, settings, scenario, NOW } from './fixtures';
const card = (title = 'Canon EOS M Body Only', price = 'US $199.99', extra = '') =>
  `Sold Sep 20, 2026\n${title}\nPre-Owned\n${price}\nBuy It Now\n${extra}\nhttps://www.ebay.com/itm/999990000001`;
it('複数のSoldカードを区切り、送料を商品価格と混同しない', () => {
  const rows = parseSoldText(
    card(undefined, undefined, '+ US $25.00 shipping') +
      '\n\n' +
      card('Canon EOS M10 Body Only', 'US $299.99')
  );
  expect(rows).toHaveLength(2);
  expect(rows[0]).toMatchObject({
    title: 'Canon EOS M Body Only',
    model: 'EOS M',
    price: '199.99',
    shipping: '25.00',
    soldDate: '2026-09-20',
    currency: 'USD',
    bundle: false,
    kind: 'sold',
  });
  expect(mismatchWarnings(rows[1], { brand: 'Canon', model: 'EOS M' })).toContain(
    '型番が候補と異なります'
  );
});
it('販売日・金額・単品構成・通貨が不明なら推測で埋めない', () => {
  const r = parseSoldText('Canon EOS M\n$123.45\nBest Offer accepted')[0];
  expect(r).toMatchObject({
    soldDate: null,
    currency: null,
    bundle: null,
    shipping: null,
    offer: true,
    kind: 'unknown',
  });
  expect(r.warnings.join()).toContain('成約額');
  expect(parseSoldText(card(undefined, 'US $100.00\nUS $200.00'))[0].price).toBeNull();
  expect(parseSoldText('Sold Sep 20\nCanon EOS M\nUS $99.00')[0].soldDate).toBeNull();
});
it('SoldとCompleted、終了・未成約を同一視しない', () => {
  expect(parseSoldText('Completed\nCanon EOS M\nUS $90')[0].kind).toBe('unknown');
  expect(parseSoldText('Not sold\nCanon EOS M\nUS $90')[0].kind).not.toBe('sold');
});
it('USD以外・無効日付・無料条件を保守的に扱う', () => {
  expect(parseSoldText(card(undefined, '£125.00', 'Free shipping'))[0]).toMatchObject({
    currency: 'GBP',
    shipping: '0',
  });
  expect(parseSoldText(card().replace('Sep 20, 2026', 'Feb 30, 2026'))[0].soldDate).toBeNull();
  expect(
    parseSoldText(card(undefined, undefined, 'Free shipping on eligible orders'))[0].shipping
  ).toBeNull();
});
it('類似EOSとセット品を検出、知らない型番を推定しない', () => {
  expect(modelHints('Canon EOS M50 Mark II')).toEqual(['EOS M50 MARK II']);
  const r = parseSoldText(card('Canon EOS M with EF-M 22mm Lens'))[0];
  expect(r.bundle).toBe(true);
  expect(mismatchWarnings(r, { brand: 'Canon', model: 'EOS M' }).join()).toContain('セット');
  expect(modelHints('日本製オールドレンズ')).toEqual([]);
});
it('入力数・長さを制限する', () => {
  expect(() => parseSoldText(Array(21).fill(card()).join('\n\n'))).toThrow('20件');
  expect(() => parseSoldText('x'.repeat(20001))).toThrow('20,000');
});
it('商品別送料は共通設定を変更せず利益・仕入上限に反映する', () => {
  const quote = {
    destination: 'US (SYNTHETIC)',
    weightGrams: 800,
    service: 'TEST CARRIER',
    costYen: '2000',
    packagingYen: '200',
    source: 'SYNTHETIC QUOTE',
    confirmed: true,
  };
  const v = { ...scenario, shippingQuote: quote };
  expect(scenarioSchema.safeParse(v).success).toBe(true);
  const base = profit(product, settings, scenario),
    next = profit(product, settings, v);
  expect(next.net).toBe(base.net - 1100);
  expect(next.buyLimit).toBe(base.buyLimit! - 1100);
  expect(next.shipping).toBe(2000);
  expect(settings.internationalShipping).toBe('1000');
  expect(effectiveSettings(settings, v).internationalShipping).toBe('2000');
  expect(
    assessment(
      product,
      [],
      [],
      settings,
      { ...v, shippingQuote: { ...quote, confirmed: false } },
      NOW
    ).blocking.join()
  ).toContain('送料見積もり');
  expect(
    scenarioSchema.safeParse({ ...v, shippingQuote: { ...quote, weightGrams: 0 } }).success
  ).toBe(false);
});
it('商品名がSold日付より前にあるカードの価格とタイトルをずらさない', () => {
  const rows = parseSoldText(
    'Canon EOS M Body Only\nSold Sep 20, 2026\nUS $100.00\nhttps://www.ebay.com/itm/999990000001\n\nCanon EOS M10 Body Only\nSold Sep 21, 2026\nUS $200.00\nhttps://www.ebay.com/itm/999990000002'
  );
  expect(rows).toHaveLength(2);
  expect(rows[0]).toMatchObject({
    model: 'EOS M',
    price: '100.00',
    url: 'https://www.ebay.com/itm/999990000001',
  });
  expect(rows[1]).toMatchObject({ model: 'EOS M10', price: '200.00' });
});
