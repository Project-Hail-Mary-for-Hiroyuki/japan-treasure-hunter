import { describe, it, expect } from 'vitest';
import {
  parseCopiedResults,
  referenceOptions,
  researchEstimate,
  listingUrl,
} from '../src/lib/research';
import { researchInput, type Dataset } from '../src/lib/model';
import { product, comparable, settings, NOW } from './fixtures';
const data: Dataset = {
  watchedSellers: [],
  sellerListings: [],
  sellerListingEvents: [],
  watchlist: [],
  marketSnapshots: [],
  treasures: [],
  procurementSources: [],
  saleOutcomes: [],
  demandObservations: [],
  marketProfiles: [],
  cameraCatalog: [],
  products: [product],
  comparables: [comparable(), comparable({ price: '110' }), comparable({ price: '90' })],
  sources: [],
  assertions: [],
  history: [],
  searches: [],
  analyses: [],
  research: [],
  settings,
};
const row = () => ({
  ...parseCopiedResults('SEIKO 8J41-6140\n¥5,000\n送料込み').rows[0],
  useReference: true,
  referenceProductId: product.id,
});
describe('検索結果の一括抽出', () => {
  it('商品名→価格の連続カードを分け、URLを保つ', () => {
    const { rows } = parseCopiedResults(
      'Canon EOS M\n¥29,000\nhttps://jp.mercari.com/item/m111\nSEIKO 8J41-6140\n¥5,000\nhttps://jp.mercari.com/item/m222'
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      name: 'Canon EOS M',
      model: 'EOS M',
      price: '29000',
      domesticShipping: null,
      url: 'https://jp.mercari.com/item/m111',
    });
  });
  it('価格→商品名の検索カードと送料を扱う', () => {
    const { rows } = parseCopiedResults(
      '¥\n29,000\nCanon EOS M\n送料込み\n¥5,000\nSEIKO 8J41-6140'
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ price: '29000', domesticShipping: '0', model: 'EOS M' });
    expect(rows[1].price).toBe('5000');
  });
  it('URLなしのタイトル・価格ペアを分離', () => {
    expect(parseCopiedResults('Canon EOS M\n¥29000\nSEIKO 7015-6010\n¥10000').rows).toHaveLength(2);
  });
  it('価格が商品名と同じ行でも商品を分離', () => {
    expect(
      parseCopiedResults('Canon EOS M ¥29000\nSEIKO 7015-6010 ¥10000').rows.map((r) => r.price)
    ).toEqual(['29000', '10000']);
  });
  it('URLが先にある場合も価格と対応させる', () => {
    expect(
      parseCopiedResults(
        'https://example.com/1\nCanon EOS M\n¥29000\nhttps://example.com/2\nSEIKO 7015-6010\n¥10000'
      ).rows.map((r) => [r.url, r.price])
    ).toEqual([
      ['https://example.com/1', '29000'],
      ['https://example.com/2', '10000'],
    ]);
  });
  it('表の数値価格を扱い、型番を価格にはしない', () => {
    expect(
      parseCopiedResults('商品名\t価格\tURL\nCanon EOS M\t29000\thttps://example.com/1').rows[0]
        .price
    ).toBe('29000');
    expect(parseCopiedResults('SEIKO 7015-6010').rows[0].price).toBeNull();
  });
  it('同一行に複数の価格があれば選ばず不明', () => {
    expect(parseCopiedResults('Canon EOS M ¥29,000 ¥30,000').rows[0].price).toBeNull();
  });
  it('省略単位・小数・価格帯を安い金額と誤認しない', () => {
    for (const price of ['¥2万', '¥1.5万', '¥29,000.00', '¥29,000〜30,000'])
      expect(parseCopiedResults('Canon EOS M ' + price).rows[0].price).toBeNull();
  });
  it('セット・故障品を識別し、動作確認済みと推測しない', () => {
    expect(parseCopiedResults('Canon EOS M レンズセット ジャンク\n¥10000').rows[0]).toMatchObject({
      bundle: true,
      condition: '故障・部品取り',
    });
    expect(parseCopiedResults('Canon EOS M 動作確認済み\n¥10000').rows[0].condition).toBeNull();
  });
  it('無料と着払いが矛盾するなら送料不明', () => {
    expect(
      parseCopiedResults('Canon EOS M\n¥29000\n送料込み\n着払い').rows[0].domesticShipping
    ).toBeNull();
  });
  it('大量入力を制限し、認証情報入りURLを拒否', () => {
    expect(() => parseCopiedResults('a'.repeat(100001))).toThrow();
    expect(listingUrl('https://user:secret@example.com')).toBe('');
    expect(listingUrl('javascript:alert(1)')).toBe('');
  });
});
describe('型番別の調査再利用', () => {
  it('表記差は一致させるが、型番・メーカー違いは除外', () => {
    expect(referenceOptions({ ...row(), model: '8j41 6140' }, data)).toHaveLength(1);
    expect(referenceOptions({ ...row(), model: '8J41-6141' }, data)).toHaveLength(0);
    expect(referenceOptions({ ...row(), brand: 'CITIZEN' }, data)).toHaveLength(0);
  });
  it('不明な国内送料をゼロ扱いしない', () => {
    expect(researchEstimate({ ...row(), domesticShipping: null }, data, NOW).calc).toBeNull();
  });
  it('人間が条件付き試算を選ぶまでは利益を出さない', () => {
    expect(researchEstimate({ ...row(), useReference: false }, data, NOW).calc).toBeNull();
  });
  it('セットや異なる状態・仕様には同じ型番でも利益を出さない', () => {
    for (const patch of [
      { bundle: true },
      { condition: '故障・部品取り' as const },
      { variant: '黒文字盤' },
    ])
      expect(researchEstimate({ ...row(), ...patch }, data, NOW).calc).toBeNull();
  });
  it('3件以上の証拠で仮計算、期限外・出品価格は除外', () => {
    expect(researchEstimate(row(), data, NOW).calc?.net).toBe(1875); // P25:105 USD; no median-based inflation
    expect(
      researchEstimate(
        row(),
        { ...data, comparables: [...data.comparables.slice(0, 2), comparable({ kind: 'active' })] },
        NOW
      ).calc
    ).toBeNull();
    expect(researchEstimate(row(), data, new Date('2027-01-01')).calc).toBeNull();
  });
  it('複数仕様なら自動的に一つを選ばない', () => {
    expect(
      researchEstimate(
        { ...row(), referenceProductId: null },
        {
          ...data,
          products: [
            product,
            { ...product, id: '22222222-2222-4222-8222-222222222222', variant: '黒文字盤' },
          ],
        },
        NOW
      ).reference
    ).toBeNull();
  });
  it('欠けた型番や確認済みでない商品の調査は再利用しない', () => {
    expect(referenceOptions({ ...row(), model: '7223' }, data)).toHaveLength(0);
    expect(
      referenceOptions(row(), { ...data, products: [{ ...product, identity: '推定' }] })
    ).toHaveLength(0);
  });
  it('補足の入力は未知の金額を許容し、不正な金額は拒否', () => {
    expect(
      researchInput.safeParse({ ...researchInput.strip().parse(row()), price: null }).success
    ).toBe(true);
    expect(
      researchInput.safeParse({ ...researchInput.strip().parse(row()), price: '-1' }).success
    ).toBe(false);
  });
});
