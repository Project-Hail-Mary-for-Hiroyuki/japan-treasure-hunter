import { test, expect } from '@playwright/test';
const headers = { Origin: 'http://127.0.0.1:4317', 'X-JTH-Request': '1' };
test('reference candidates → editable seller → official details → patterns → existing JTH analysis → delete', async ({
  page,
  request,
}) => {
  await page.route('https://i.ebayimg.com/**', (route) =>
    route.fulfill({
      contentType: 'image/png',
      body: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6kwAAAAASUVORK5CYII=',
        'base64'
      ),
    })
  );
  await page.goto('/#seller-watch');
  await page.getByRole('button', { name: '参考セラー', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: '初期参考セラー候補', exact: true })
  ).toBeVisible();
  await expect(page.getByRole('button', { name: '登録欄へ反映' })).toHaveCount(6);
  await page.getByRole('button', { name: '登録欄へ反映' }).first().click();
  await expect(page.getByLabel('ストアページに表示されるセラーIDを確認して入力')).toHaveValue('');
  await page.getByLabel('セラーIDまたはeBayセラーページURL').fill('synthetic_reference');
  await page.getByLabel('セラー表示名').fill('研究用カメラ店');
  await page.getByRole('button', { name: '登録', exact: true }).click();
  let card = page.getByTestId('seller-card').filter({ hasText: 'synthetic_reference' });
  await expect(card).toContainText('参考セラー');
  await card.getByRole('button', { name: '編集・メモ・タグ' }).click();
  await card.getByLabel('表示名', { exact: true }).fill('編集した参考店');
  await card.getByLabel('国（確認した情報）').fill('JP');
  await card.getByLabel('タグ（カンマ区切り）').fill('Camera, Lens, Pricing Study');
  await card.getByRole('button', { name: '保存', exact: true }).click();
  await expect(card).toContainText('編集した参考店');
  await expect(card).toContainText('国：JP');
  await card.getByRole('button', { name: '最新情報を取得' }).click();
  await expect(page.getByRole('status').filter({ hasText: '1件確認' })).toBeVisible();
  await card.getByRole('button', { name: '商品を見る' }).click();
  const item = page.getByTestId('seller-listing');
  await expect(item).toHaveCount(1);
  await expect(item).toContainText('合計 USD 99.00');
  await expect(item).toContainText('Item ID：999000000031');
  await expect(item.locator('img')).toBeVisible();
  await item.getByText('出品の説明を参考にする', { exact: true }).click();
  await item.getByText('販売方法を研究する', { exact: true }).click();
  await expect(item).toContainText('Seller Claim：Near Mint');
  await expect(item).toContainText('Unknown（不明）');
  await item.getByRole('button', { name: '説明・詳細をAPIで取得' }).click();
  await expect(item).toContainText('Slight（少量の記述）');
  await expect(item).toContainText('No（なしの記述）');
  await expect(item).toContainText('Yes（あり）');
  await expect(item).toContainText('返品：受付あり');
  await item.getByRole('button', { name: 'この出品を参考にする' }).click();
  await expect(item.getByTestId('saved-listing-reference')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: '参考セラー', exact: true }).click();
  await page.getByLabel('表示する変化').selectOption('all');
  await item.getByText('出品の説明を参考にする', { exact: true }).click();
  await item.getByText('販売方法を研究する', { exact: true }).click();
  await expect(item.getByTestId('saved-listing-reference')).toBeVisible();
  await page.getByText('参考セラーの出品を比較する（実売ではありません）', { exact: true }).click();
  await page.getByLabel('比較する型番候補').selectOption({ index: 1 });
  await expect(page.locator('.seller-comparison-scroll tbody')).toContainText('99.00');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: 'test-results/reference-seller-desktop.png',
    fullPage: true,
    animations: 'disabled',
  });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: 'test-results/reference-seller-mobile.png',
    fullPage: true,
    animations: 'disabled',
  });
  await item.getByRole('button', { name: 'JTHで調査を開始', exact: true }).click();
  await expect(page.getByTestId('watchlist-review')).toBeVisible();
  await expect(page.getByTestId('watchlist-review')).toContainText('推定カテゴリー');
  await page.getByRole('button', { name: 'この商品を調査する' }).click();
  await expect(page).toHaveURL(/#product\//);
  const productId = page.url().split('#product/')[1];
  await page.goto('/#seller-watch');
  await page.getByRole('button', { name: '参考セラー', exact: true }).click();
  card = page.getByTestId('seller-card').filter({ hasText: 'synthetic_reference' });
  await card.getByRole('button', { name: '削除', exact: true }).click();
  await card.getByRole('button', { name: 'セラーと履歴を削除' }).click();
  await expect(card).toHaveCount(0);
  const data = await (await request.get('/api/data')).json(),
    product = data.products.find((x: { id: string }) => x.id === productId);
  expect(product.identity).toBe('推定');
  expect(product.price).toBeNull();
  expect(product.domesticShipping).toBeNull();
  expect(
    data.comparables.filter((x: { productId: string }) => x.productId === productId)
  ).toHaveLength(0);
});
test('reference write APIs keep same-origin guards, unknown IDs and bad inputs return controlled errors', async ({
  request,
}) => {
  for (const action of ['research', 'reference', 'unreference']) {
    expect(
      (
        await request.post(
          `/api/seller-watch/listings/00000000-0000-4000-8000-000000000000/${action}`,
          { headers: { ...headers, Origin: 'https://evil.test' }, data: {} }
        )
      ).status()
    ).toBe(403);
    expect(
      (
        await request.post(
          `/api/seller-watch/listings/00000000-0000-4000-8000-000000000000/${action}`,
          { headers, data: {} }
        )
      ).status()
    ).toBe(404);
  }
  expect(
    (
      await request.post('/api/seller-watch', {
        headers,
        data: { seller: 'some_id', sellerType: 'invalid' },
      })
    ).status()
  ).toBe(400);
});
