import { test, expect } from '@playwright/test';
const headers = { Origin: 'http://127.0.0.1:4317', 'X-JTH-Request': '1' };
test('URL Inbox → seller → review → Product preserves unverified identity and history at 390px', async ({
  page,
  request,
}) => {
  await page.goto('/#ebay-watchlist');
  await expect(
    page.getByRole('heading', { name: 'eBay ウォッチリスト', exact: true })
  ).toBeVisible();
  const paste =
    'Canon https://www.ebay.com/itm/999000000001?tracking=synthetic\nhttps://www.ebay.com/itm/title/999000000002\nhttps://ebay.com.evil.test/itm/999000000003';
  await page.getByLabel('eBayの商品URLを貼る').fill(paste);
  await page.getByRole('button', { name: 'URLから取り込む' }).click();
  await expect(page.getByRole('status')).toContainText('2件取り込み');
  await expect(page.getByRole('status')).toContainText('1件取り込めませんでした');
  await expect(
    page.getByTestId('watchlist-card').filter({ hasText: 'synthetic_japan' })
  ).toHaveCount(2);
  await page.getByRole('button', { name: 'synthetic_japan：2件' }).click();
  await expect(page.getByText(/観測事実：ウォッチした商品 2件/)).toBeVisible();
  await page.getByText('同じ型番を扱うセラー（Seller Signal）').click();
  const observed = (await (await request.get('/api/data')).json()).watchlist as {
    title: string;
    sellerUsername: string | null;
  }[];
  const sellerCount = new Set(
    observed
      .filter((x) => x.title.includes('Canon EF-M 22mm'))
      .map((x) => x.sellerUsername?.toLowerCase())
      .filter(Boolean)
  ).size;
  await expect(
    page
      .locator('details')
      .filter({ hasText: '同じ型番を扱うセラー（Seller Signal）' })
      .locator('p')
      .filter({ hasText: 'synthetic_japan' })
  ).toContainText(`${sellerCount}人`);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page
    .getByTestId('watchlist-card')
    .filter({ hasText: 'synthetic_japan' })
    .first()
    .getByRole('button', { name: 'JTHで調査を開始' })
    .click();
  await expect(page.getByTestId('watchlist-review')).toBeVisible();
  await expect
    .poll(() =>
      page.getByTestId('watchlist-review').evaluate((el) => {
        const r = el.getBoundingClientRect();
        return r.top >= 0 && r.top < innerHeight;
      })
    )
    .toBe(true);
  await expect(page.getByTestId('watchlist-review')).toContainText('Item ID');
  await expect(page.getByTestId('watchlist-review')).toContainText('推定カテゴリー');
  await page.getByRole('button', { name: '閉じる' }).click();
  await page
    .getByTestId('watchlist-card')
    .filter({ hasText: 'synthetic_japan' })
    .first()
    .getByRole('button', { name: 'JTHで調査を開始' })
    .click();
  await expect(page.getByText('Match confidence: Low')).toBeVisible();
  await page.getByRole('button', { name: 'この商品を調査する' }).click();
  await expect(page).toHaveURL(/#product\//);
  await expect(page.locator('.intelligence-summary')).toContainText('SOLD_SAMPLE_TOO_SMALL');
  await expect(page.locator('.intelligence-summary').getByText('BUY', { exact: true })).toHaveCount(
    0
  );
  const productId = page.url().split('#product/')[1];
  const data = await (await request.get('/api/data')).json();
  const product = data.products.find((x: { id: string }) => x.id === productId);
  expect(product.identity).toBe('推定');
  expect(product.price).toBeNull();
  expect(product.domesticShipping).toBeNull();
  expect(product.url).toBe('');
  expect(data.comparables.filter((x: { productId: string }) => x.productId === productId)).toEqual(
    []
  );
  await expect(page.getByRole('heading', { name: '次にやること' })).toBeVisible();
  await expect(page.getByRole('button', { name: '型番・仕様を確認', exact: true })).toBeVisible();
  await page.goto('/#candidates');
  const candidateRow = page.locator('tbody tr').filter({ hasText: product.name });
  await expect(candidateRow).toBeVisible();
  await expect(
    candidateRow.getByRole('button', { name: '型番・仕様を確認', exact: true })
  ).toBeVisible();
  await expect(candidateRow).toContainText('型番がまだ確定していません');
  await candidateRow.getByRole('button', { name: '型番・仕様を確認', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`#product/${productId}$`));
  await page.goto('/#ebay-watchlist');
  await expect(
    page
      .getByTestId('watchlist-card')
      .filter({ hasText: 'synthetic_japan' })
      .getByText('JTH登録済み', { exact: true })
  ).toBeVisible();
  await page.reload();
  await expect(
    page
      .getByTestId('watchlist-card')
      .filter({ hasText: 'synthetic_japan' })
      .getByText('JTH登録済み', { exact: true })
  ).toBeVisible();
  await page.getByLabel('eBayの商品URLを貼る').fill(paste);
  await page.getByRole('button', { name: 'URLから取り込む' }).click();
  await expect(page.getByRole('status')).toContainText('再取得 2件');
  await expect(
    page.getByTestId('watchlist-card').filter({ hasText: 'synthetic_japan' })
  ).toHaveCount(2);
  await expect(
    page
      .getByTestId('watchlist-card')
      .filter({ hasText: 'synthetic_japan' })
      .getByText('JTH登録済み', { exact: true })
  ).toBeVisible();
  await page
    .getByTestId('watchlist-card')
    .filter({ hasText: 'synthetic_japan' })
    .last()
    .getByRole('button', { name: '無視', exact: true })
    .click();
  await expect(
    page.getByTestId('watchlist-card').filter({ hasText: 'synthetic_japan' }).last()
  ).toContainText('IGNORED');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test('watchlist guard, oversized input, unknown IDs and disabled sync are explicit', async ({
  request,
}) => {
  expect(
    (
      await request.post('/api/watchlist/import', {
        headers: { ...headers, Origin: 'https://evil.test' },
        data: { text: 'https://ebay.com/itm/999000000001' },
      })
    ).status()
  ).toBe(403);
  expect(
    (
      await request.post('/api/watchlist/import', { headers, data: { text: 'x'.repeat(20001) } })
    ).status()
  ).toBe(400);
  const invalid = await request.post('/api/watchlist/import', {
    headers,
    data: { text: 'javascript:alert(1)' },
  });
  expect((await invalid.json()).items).toEqual([]);
  expect(
    (
      await request.post('/api/watchlist/00000000-0000-4000-8000-000000000001/review', {
        headers,
        data: {},
      })
    ).status()
  ).toBe(404);
  const sync = await request.post('/api/watchlist/sync', { headers, data: {} });
  expect(sync.status()).toBe(409);
  expect((await sync.json()).error).toContain('追加設定');
});
