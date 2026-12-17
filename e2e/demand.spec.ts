import { test, expect } from '@playwright/test';
test('海外需要から国内調査へ進み、再観測の不明と履歴を保存する', async ({ page, request }) => {
  const before = await (await request.get('/api/data')).json(),
    query = 'SYNTHETIC DEMAND ' + Date.now();
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '海外で売れている分野から探す。' })).toBeVisible();
  await page.getByRole('button', { name: '需要の観測を追加' }).click();
  await page.getByLabel('海外の検索語', { exact: true }).fill(query);
  await page
    .getByLabel('調査範囲・絞り込み', { exact: true })
    .fill('Synthetic US / used bodies / no sets');
  await page.getByLabel('期間内の販売件数', { exact: true }).fill('10');
  await page.getByLabel('確認日時点の出品数', { exact: true }).fill('10');
  await page
    .getByLabel('販売集計の出典URL', { exact: true })
    .fill('https://example.com/synthetic-sold');
  await page
    .getByLabel('出品数の出典URL', { exact: true })
    .fill('https://example.com/synthetic-active');
  await page
    .getByLabel('元画面の集計・確認メモ', { exact: true })
    .fill('架空のテスト資料。実際の市場データではありません。');
  await page.getByRole('checkbox', { name: '販売と出品で検索範囲' }).check();
  await page.getByRole('button', { name: '需要の観測を保存', exact: true }).click();
  const card = page.locator('.demand-card').filter({ hasText: query });
  await expect(card).toContainText('国内調査を優先（暫定）');
  await expect(page.getByRole('heading', { name: '需要レーダー' })).toBeVisible();
  const radar = page.locator('.radar-row').filter({ hasText: query });
  await expect(radar).toContainText('30日売却 10件');
  await expect(radar).toContainText('現在出品 10件');
  await page.reload();
  await expect(card).toContainText('国内調査を優先（暫定）');
  expect((await (await request.get('/api/data')).json()).products).toEqual(before.products);
  await page.screenshot({ path: 'test-results/demand-desktop.png', fullPage: true });
  await card.getByRole('button', { name: '同じ条件で再調査' }).click();
  await expect(page.getByLabel('期間内の販売件数', { exact: true })).toHaveValue('');
  await page.getByLabel('元画面の集計・確認メモ', { exact: true }).fill('再確認中：値はまだ不明');
  await page.getByRole('button', { name: '需要の観測を保存', exact: true }).click();
  await expect(card).toContainText('データ不足');
  await card.getByText('確認内容と観測履歴（2件）', { exact: true }).click();
  await expect(card).toContainText('架空のテスト資料');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({
    path: 'test-results/demand-mobile.png',
    fullPage: true,
    animations: 'disabled',
  });
  await card.getByRole('button', { name: '国内の検索結果を取り込む' }).click();
  await expect(page.getByLabel('検索語・絞り込み条件')).toHaveValue(query);
});
