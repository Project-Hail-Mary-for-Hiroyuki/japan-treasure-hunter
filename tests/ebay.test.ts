import { describe, it, expect, vi } from 'vitest';
import { EbayClient } from '../src/server/ebay';
import { assessment } from '../src/lib/domain';
import { product, comparable, settings, scenario, NOW } from './fixtures';
// Synthetic credentials and listings. These tests never access Keychain or eBay.
const credentials = async () => ({ clientId: 'TEST-ID', clientSecret: 'TEST-SECRET' });
const summary = {
  itemId: 'v1|123456789012|0',
  title: 'SYNTHETIC camera',
  itemWebUrl: 'https://www.ebay.com/itm/123456789012?tracking=test',
  price: { value: '123.45', currency: 'USD' },
  buyingOptions: ['FIXED_PRICE', 'BEST_OFFER'],
  condition: 'Used',
  itemLocation: { country: 'JP' },
  shippingOptions: [{ shippingCost: { value: '99', currency: 'USD' } }],
};
const response = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
function fixture(items: unknown[] = [summary]) {
  let time = NOW.getTime();
  const fetcher = vi
    .fn<typeof fetch>()
    .mockImplementation(async (url) =>
      String(url).includes('/oauth2/')
        ? response({ access_token: 'TEST-TOKEN', expires_in: 7200 })
        : response({ itemSummaries: items, total: 99999 })
    );
  return {
    client: new EbayClient(credentials, fetcher, () => time),
    fetcher,
    advance: (ms: number) => {
      time += ms;
    },
  };
}
describe('eBay出品検索', () => {
  it('公式URL・固定価格・10件制限。秘密と購入者送料と全件数を返さない', async () => {
    const { client, fetcher } = fixture(),
      result = await client.search({ query: 'Canon EOS M body' });
    expect(result.items[0]).toMatchObject({
      kind: 'active',
      price: '123.45',
      url: 'https://www.ebay.com/itm/123456789012',
      condition: 'Used',
    });
    const call = fetcher.mock.calls[1],
      url = new URL(String(call[0]));
    expect(url.origin).toBe('https://api.ebay.com');
    expect(url.searchParams.get('limit')).toBe('10');
    expect(url.searchParams.get('filter')).toBe('buyingOptions:{FIXED_PRICE}');
    expect(call[1]?.redirect).toBe('error');
    expect(JSON.stringify(result)).not.toMatch(/TEST-SECRET|TEST-TOKEN|TEST-ID|shippingCost|99999/);
  });
  it('無効な価格・危険なURL・不明な価格を除外し、無料と捏造しない', async () => {
    const { client } = fixture([
      { ...summary, price: undefined },
      { ...summary, itemWebUrl: 'https://attacker.example/itm/123456789012' },
      { ...summary, price: { value: 'NaN', currency: 'USD' } },
      summary,
    ]);
    const r = await client.search({ query: 'test' });
    expect(r.items).toHaveLength(1);
    expect(r.skipped).toBe(3);
  });
  it('検索結果を二重登録せず、存在しない選択IDを拒否', async () => {
    const { client } = fixture([summary, summary]);
    const r = await client.search({ query: 'test' });
    expect(r.items).toHaveLength(1);
    expect(() => client.selected('forged')).toThrow('期限');
    expect(client.selected(r.items[0].selectionId).price).toBe('123.45');
  });
  it('USD以外・オークションの価格採用を拒否', async () => {
    for (const change of [
      { price: { value: '100', currency: 'GBP' } },
      { buyingOptions: ['AUCTION'] },
    ]) {
      const { client } = fixture([{ ...summary, ...change }]);
      const r = await client.search({ query: 'test' });
      expect(() => client.selected(r.items[0].selectionId)).toThrow('USD');
    }
  });
  it('連打を制限し、トークンを再利用、15分後の採用を拒否', async () => {
    const { client, fetcher, advance } = fixture();
    const r = await client.search({ query: 'test' });
    await expect(client.search({ query: 'test' })).rejects.toThrow('少し待って');
    advance(3000);
    await client.search({ query: 'test' });
    expect(fetcher).toHaveBeenCalledTimes(3);
    advance(15 * 60000);
    expect(() => client.selected(r.items[0].selectionId)).toThrow('期限');
  });
  it('401はトークンを更新し一度だけ再試行', async () => {
    const { client, fetcher } = fixture();
    fetcher
      .mockReset()
      .mockResolvedValueOnce(response({ access_token: 'TEST-TOKEN', expires_in: 7200 }))
      .mockResolvedValueOnce(response({ error: 'DO-NOT-LEAK' }, 401))
      .mockResolvedValueOnce(response({ access_token: 'NEW-TEST-TOKEN', expires_in: 7200 }))
      .mockResolvedValueOnce(response({ itemSummaries: [summary] }));
    expect((await client.search({ query: 'test' })).items).toHaveLength(1);
    expect(fetcher).toHaveBeenCalledTimes(4);
  });
  it('通信失敗・制限は応答原文を漏らさず説明する', async () => {
    for (const status of [403, 429, 500]) {
      const { client, fetcher } = fixture();
      fetcher.mockResolvedValue(response({ error: 'DO-NOT-LEAK' }, status));
      try {
        await client.search({ query: 'test' });
        expect.unreachable();
      } catch (e) {
        expect(String(e)).not.toContain('DO-NOT-LEAK');
        expect(String(e)).toContain('eBay');
      }
    }
  });
  it('空検索は通信しない。正常な0件は0件として返す', async () => {
    const { client, fetcher } = fixture([]);
    await expect(client.search({ query: '' })).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
    expect((await client.search({ query: 'test' })).items).toEqual([]);
  });
  it('実売が十分あっても出品価格の仮試算だけで承認しない', () => {
    const r = assessment(
      product,
      [comparable(), comparable(), comparable()],
      [],
      settings,
      { ...scenario, priceSourceKind: 'active' },
      NOW
    );
    expect(r.blocking.join()).toContain('出品価格');
    expect(r.decision).toBe('要確認');
  });
});
