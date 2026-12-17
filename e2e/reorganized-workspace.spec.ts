import { test, expect } from '@playwright/test';

test('four main workspaces preserve legacy entry points and settings', async ({ page }) => {
  await page.goto('/');
  const nav = page.locator('aside.sidebar nav').first();
  await expect(nav.getByRole('button')).toHaveCount(4);
  for (const label of ['探す', 'セラー分析', '候補一覧', '海外相場'])
    await expect(nav.getByRole('button', { name: label, exact: true })).toBeVisible();
  await nav.getByRole('button', { name: '候補一覧', exact: true }).click();
  await page.getByRole('button', { name: 'eBay受信箱', exact: true }).click();
  await expect(page).toHaveURL(/#ebay-watchlist$/);
  await page.getByRole('button', { name: 'WATCH・監視中', exact: true }).click();
  await expect(page).toHaveURL(/#watch$/);
  for (const route of [
    'compare',
    'inventory',
    'research',
    'discover',
    'treasures',
    'sources',
    'dashboard',
  ]) {
    await page.goto('/#' + route);
    await expect(page.locator('main')).not.toContainText('商品が見つかりません');
    await expect(page.locator('main h1')).toBeVisible();
  }
  await page.getByRole('button', { name: '接続設定', exact: true }).click();
  await expect(page).toHaveURL(/#connections$/);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
