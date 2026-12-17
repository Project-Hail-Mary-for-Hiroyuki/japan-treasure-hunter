import { test, expect } from '@playwright/test';
import { emptyProduct } from '../src/lib/model';

test('eBay出品価格を選んで仮試算へ反映し、再読込後も区別する', async ({ page, request }) => {
  const headers = { Origin: 'http://127.0.0.1:4317', 'X-JTH-Request': '1' };
  const created = await request.post('/api/products', {
    headers,
    data: {
      ...emptyProduct,
      name: 'SYNTHETIC eBay UI ' + Date.now(),
      brand: 'Canon',
      model: 'EOS M',
      category: 'カメラ・レンズ',
      price: '5000',
    },
  });
  const product = await created.json();
  expect(created.ok()).toBe(true);
  const listing = {
    selectionId: '00000000-0000-4000-8000-000000000001',
    itemId: 'v1|123456789012|0',
    title: 'SYNTHETIC API CAMERA',
    url: 'https://www.ebay.com/itm/123456789012',
    price: '123.45',
    currency: 'USD',
    condition: 'Used',
    sellerCountry: 'JP',
    buyingOptions: ['FIXED_PRICE', 'BEST_OFFER'],
    query: 'Canon EOS M',
    capturedAt: new Date().toISOString(),
    marketplace: 'EBAY_US',
    kind: 'active',
  };
  await page.route('**/api/ebay/search', (route) =>
    route.fulfill({
      json: { items: [listing], skipped: 0, query: listing.query, capturedAt: listing.capturedAt },
    })
  );
  await page.route('**/api/ebay/apply', async (route) => {
    const input = route.request().postDataJSON();
    expect(input.selectionId).toBe(listing.selectionId);
    expect(input.buyerShippingUsd).toBe('12');
    expect(input.buyerTaxUsd).toBe('3');
    // API adapter is tested separately. UI test uses synthetic data and the real persistence endpoint.
    const scenario = {
      saleUsd: listing.price,
      buyerShippingUsd: input.buyerShippingUsd,
      buyerTaxUsd: input.buyerTaxUsd,
      priceSourceKind: 'active',
      priceEvidence: 'SYNTHETIC 出品価格の仮試算',
    };
    const saved = await request.post(`/api/products/${product.id}/analysis`, {
      headers,
      data: scenario,
    });
    expect(saved.ok()).toBe(true);
    await route.fulfill({ json: { scenario } });
  });
  await page.goto('/#product/' + product.id);
  await page.getByLabel('購入者から受け取る送料（USD）', { exact: true }).fill('12');
  await page.getByLabel('eBayが徴収する購入者税（USD）', { exact: true }).fill('3');
  await page.getByRole('button', { name: 'eBayで検索する', exact: true }).click();
  await expect(page.getByText(listing.title, { exact: true })).toBeVisible();
  await expect(page.getByLabel('想定販売価格（USD）', { exact: true })).toHaveValue('0');
  await page.getByRole('button', { name: 'この出品を選ぶ', exact: true }).click();
  const apply = page.getByRole('button', { name: 'この価格で仮試算を保存', exact: true });
  await expect(apply).toBeDisabled();
  await page
    .getByRole('checkbox', {
      name: '出品価格による仮試算であり、同一商品・実売価格は未確認であることを理解しました',
    })
    .check();
  await apply.click();
  await expect(page.getByLabel('想定販売価格（USD）', { exact: true })).toHaveValue('123.45');
  await page.reload();
  await expect(page.getByLabel('想定販売価格（USD）', { exact: true })).toHaveValue('123.45');
  await expect(page.getByLabel('価格の種類', { exact: true })).toHaveValue('active');
  await expect(page.getByLabel('購入者から受け取る送料（USD）', { exact: true })).toHaveValue('12');
  await expect(
    page.getByText(
      '出品価格による仮試算です。実際に売れた価格を確認するまで仕入れ候補にはできません。'
    )
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('キーの値を表示せず設定状態を示す。別サイトと偽の選択を拒否', async ({ page, request }) => {
  await page.route('**/api/ebay/status', (route) => route.fulfill({ json: { configured: true } }));
  await page.route('**/api/ebay/check', (route) => route.fulfill({ json: { connected: true } }));
  await page.goto('/#connections');
  await expect(page.getByText('キー設定済み', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'eBayとの接続を確認', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('認証に成功');
  const forged = await request.post('/api/ebay/apply', {
    headers: { Origin: 'http://127.0.0.1:4317', 'X-JTH-Request': '1' },
    data: {
      productId: '00000000-0000-4000-8000-000000000002',
      selectionId: '00000000-0000-4000-8000-000000000001',
      revision: 1,
      buyerShippingUsd: '0',
      buyerTaxUsd: '0',
    },
  });
  expect(forged.status()).toBe(409);
  const denied = await request.post('/api/ebay/credentials', {
    headers: { Origin: 'https://example.com', 'X-JTH-Request': '1' },
    data: { clientId: 'SYNTHETIC', clientSecret: 'SYNTHETIC' },
  });
  expect(denied.status()).toBe(403);
});
