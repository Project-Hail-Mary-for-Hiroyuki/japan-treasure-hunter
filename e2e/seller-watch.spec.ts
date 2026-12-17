import { test, expect } from '@playwright/test';
const headers = { Origin: 'http://127.0.0.1:4317', 'X-JTH-Request': '1' };
test('two sellers → new/price-down/missing → Watchlist → unverified JTH Product at 390px', async ({
  page,
  request,
}) => {
  await page.goto('/#seller-watch');
  await expect(page.getByRole('heading', { name: 'セラー分析', exact: true })).toBeVisible();
  for (const seller of ['synthetic_seller_a', 'synthetic_seller_b']) {
    await page.getByLabel('セラーIDまたはeBayセラーページURL').fill(seller);
    await page.getByRole('button', { name: '登録', exact: true }).click();
    await expect(page.getByTestId('seller-card').filter({ hasText: seller })).toBeVisible();
  }
  await page.getByRole('button', { name: 'すべて更新' }).click();
  await expect(page.getByRole('status').filter({ hasText: '2人の更新が完了しました' })).toBeVisible(
    { timeout: 30000 }
  );
  await expect(
    page.getByTestId('seller-card').filter({ hasText: 'synthetic_seller_a' })
  ).toContainText('2件');
  await expect(
    page.getByTestId('seller-card').filter({ hasText: 'synthetic_seller_b' })
  ).toContainText('1件');
  await page.getByRole('button', { name: '全セラーに戻る' }).click();
  await expect(page.getByTestId('seller-listing')).toHaveCount(3);
  await page.getByRole('button', { name: 'すべて更新' }).click();
  await expect(page.getByRole('status').filter({ hasText: '2人の更新が完了しました' })).toBeVisible(
    { timeout: 30000 }
  );
  await expect(page.getByTestId('seller-listing')).toHaveCount(1);
  await expect(page.getByTestId('seller-listing')).toContainText('999000000013');
  await page.getByLabel('表示する変化').selectOption('PRICE_DOWN');
  await expect(page.getByTestId('seller-listing')).toHaveCount(1);
  await expect(page.getByTestId('seller-listing')).toContainText('USD 99');
  await page.getByLabel('表示する変化').selectOption('MISSING');
  await expect(page.getByTestId('seller-listing')).toHaveCount(1);
  await expect(page.getByTestId('seller-listing')).toContainText('売れたとは限りません');
  await expect(page.getByTestId('seller-listing')).not.toContainText('販売済み');
  await page.getByLabel('表示する変化').selectOption('NEW');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByTestId('seller-listing').getByRole('button', { name: 'JTHで調査を開始' }).click();
  await expect(page).toHaveURL(/#ebay-watchlist\//);
  await expect(page.getByTestId('watchlist-review')).toBeVisible();
  await expect(page.getByTestId('watchlist-review')).toContainText('推定カテゴリー');
  await page.getByRole('button', { name: 'この商品を調査する' }).click();
  await expect(page).toHaveURL(/#product\//);
  const data = await (await request.get('/api/data')).json(),
    id = page.url().split('#product/')[1],
    product = data.products.find((x: { id: string }) => x.id === id);
  expect(product.identity).not.toBe('確認済み');
  expect(product.price).toBeNull();
  expect(product.domesticShipping).toBeNull();
  expect(data.comparables.filter((x: { productId: string }) => x.productId === id)).toEqual([]);
  await expect(page.locator('.intelligence-summary').getByText('BUY', { exact: true })).toHaveCount(
    0
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test('seller registration guard and forged seller URL', async ({ request }) => {
  expect(
    (
      await request.post('/api/seller-watch', {
        headers: { ...headers, Origin: 'https://evil.test' },
        data: { seller: 'example' },
      })
    ).status()
  ).toBe(403);
  for (const seller of [
    'https://ebay.com.evil.test/usr/a',
    'javascript:alert(1)',
    'https://www.ebay.com/str/my-store',
  ]) {
    const result = await request.post('/api/seller-watch', { headers, data: { seller } });
    expect(result.status()).toBe(400);
  }
});
