import { test, expect } from '@playwright/test';
const headers = { Origin: 'http://127.0.0.1:4317', 'X-JTH-Request': '1' };
test.afterEach(async ({ request }) => {
  const data = await (await request.get('/api/data')).json();
  for (const seller of data.watchedSellers.filter((s: { sellerUsername: string }) =>
    s.sellerUsername.startsWith('sales_e2e_')
  ))
    await request.post(`/api/seller-watch/${seller.id}/delete`, { headers, data: {} });
});

test('seller evidence is confirmed, priced, corrected and excluded without changing Products', async ({
  page,
  request,
}) => {
  const username = `sales_e2e_${Date.now()}`;
  await page.goto('/#seller-watch');
  await page.getByLabel('セラーIDまたはeBayセラーページURL').fill(username);
  await page.getByRole('button', { name: '登録', exact: true }).click();
  const card = page.getByTestId('seller-card').filter({ hasText: username });
  await card.getByRole('button', { name: '販売実績を分析', exact: true }).click();
  const panel = page.getByTestId('seller-sales');
  await expect(panel.getByText('販売資料がまだありません', { exact: true })).toBeVisible();
  const before = await (await request.get('/api/data')).json();
  await panel.getByRole('button', { name: '販売資料を追加', exact: true }).click();
  await panel
    .getByLabel('セラー販売資料の原文')
    .fill(
      'Canon EOS M Body Only\nSold ' +
        new Date().toISOString().slice(0, 10) +
        '\nUSD 200\nhttps://www.ebay.com/itm/888000000123'
    );
  await panel.getByRole('button', { name: '資料を読み取る', exact: true }).click();
  await panel.getByRole('button', { name: 'この資料を確認する', exact: true }).click();
  await expect(panel.getByLabel('登録セラー本人の販売資料と確認した')).not.toBeChecked();
  await expect(panel.getByLabel('希望価格ではなく実際の成約価格を確認した')).not.toBeChecked();
  await panel.getByLabel('販売資料の仕様・セット内容').fill('Body only');
  await panel.getByLabel('販売資料の商品状態').fill('Used');
  await panel.getByLabel('この資料で確認できた販売数量').fill('2');
  await panel.getByLabel('登録セラー本人の販売資料と確認した').check();
  await panel.getByLabel('成約と販売日を確認した').check();
  await panel.getByLabel('希望価格ではなく実際の成約価格を確認した').check();
  await panel.getByLabel('メーカー・型番・仕様・状態を確認した').check();
  await panel.getByRole('button', { name: '販売資料を保存', exact: true }).click();
  await expect(panel.getByRole('status')).toContainText('販売資料を保存');
  await expect(panel.locator('.seller-summary')).toContainText('確認済み成約資料1件');
  await expect(panel.getByRole('link', { name: 'メルカリで探す', exact: true })).toHaveAttribute(
    'href',
    /mercari.*Canon/
  );
  await expect(panel.getByRole('cell', { name: /USD 400/ })).toBeVisible();
  await page.reload();
  await page
    .getByTestId('seller-card')
    .filter({ hasText: username })
    .getByRole('button', { name: '販売実績を分析', exact: true })
    .click();
  await panel.getByRole('button', { name: '確認・修正', exact: true }).click();
  await panel.getByLabel('商品1点の実際の成約価格（不明なら空欄）').fill('180');
  await expect(panel.getByLabel('希望価格ではなく実際の成約価格を確認した')).not.toBeChecked();
  await panel.getByLabel('希望価格ではなく実際の成約価格を確認した').check();
  await panel.getByRole('button', { name: '販売資料を保存', exact: true }).click();
  await expect(panel.getByRole('cell', { name: /USD 360/ })).toBeVisible();
  await panel.getByRole('button', { name: '確認・修正', exact: true }).click();
  await panel.getByLabel('この資料を集計から除外する').check();
  await panel.getByLabel('販売資料を除外する理由').fill('SYNTHETIC cancelled record');
  await panel.getByRole('button', { name: '販売資料を保存', exact: true }).click();
  await expect(panel.locator('.seller-summary')).toContainText('確認済み成約資料0件');
  const after = await (await request.get('/api/data')).json();
  expect(after.products).toEqual(before.products);
  expect(after.comparables).toEqual(before.comparables);
  const stored = after.sellerListingEvents.find(
    (e: { saleEvidence?: { sellerUsername: string } }) =>
      e.saleEvidence?.sellerUsername === username
  );
  expect(stored.price).toBeNull();
  expect(stored.saleRevisions).toHaveLength(2);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/seller-sales-mobile.png', fullPage: true });
});
