import { test, expect } from '@playwright/test';
test('検索テーマを2件選び、同じ条件でまとめて観測してレーダーへ反映する', async ({ page }) => {
  const tag = Date.now();
  await page.goto('/#demand');
  await expect(page.getByRole('heading', { name: '需要テーマをまとめて調べる' })).toBeVisible();
  for (const q of ['SEIKO DOLCE watch', 'SAILOR 1911 fountain pen']) {
    const label = page.locator('label.theme-card').filter({ hasText: q });
    await label.locator('input[type=checkbox]').check();
  }
  await page.getByRole('button', { name: '選択したテーマをまとめて観測' }).click();
  await page
    .getByLabel('共通の調査範囲')
    .fill('SYNTHETIC batch ' + tag + ' / eBay US / used / single item');
  await page
    .getByLabel('共通の確認メモ')
    .fill('Synthetic E2E data. Same filters checked for sold and active.');
  await page.getByRole('checkbox', { name: '全行で販売と出品の検索範囲' }).check();
  for (const [q, sold, active, median] of [
    ['SEIKO DOLCE watch', '8', '10', '120'],
    ['SAILOR 1911 fountain pen', '6', '8', '140'],
  ] as const) {
    await page.getByLabel(q + ' 販売件数').fill(sold);
    await page.getByLabel(q + ' 現在出品').fill(active);
    await page.getByLabel(q + ' 中央値').fill(median);
    await page
      .getByLabel(q + ' 販売出典URL')
      .fill('https://example.com/sold/' + tag + '/' + encodeURIComponent(q));
    await page
      .getByLabel(q + ' 出品出典URL')
      .fill('https://example.com/active/' + tag + '/' + encodeURIComponent(q));
  }
  await page.getByRole('button', { name: '確認したテーマをまとめて保存' }).click();
  await expect(page.getByRole('status')).toContainText('2件の需要観測');
  await expect(page.locator('.radar-row').filter({ hasText: 'SEIKO DOLCE' }).first()).toContainText(
    '30日売却'
  );
  await expect(page.locator('.radar-row').filter({ hasText: 'SAILOR 1911' }).first()).toContainText(
    '現在出品'
  );
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
