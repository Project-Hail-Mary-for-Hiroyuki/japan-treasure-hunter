import { test, expect } from '@playwright/test';
test('実際のMac文字認識から確認して登録・再表示できる', async ({ page }) => {
  test.setTimeout(60000);
  // Synthetic shop screenshot. Not an actual Mercari page or market price.
  await page.setViewportSize({ width: 1100, height: 1000 });
  await page.setContent(
    `<html lang="ja"><body style="margin:0;background:#fff;font:28px -apple-system,sans-serif;color:#222"><main style="padding:70px;line-height:2"><div style="font-size:18px">架空の商品画面・自動テスト用</div><h1 style="font-size:36px">SEIKO DOLCE 8J41-6140</h1><p style="font-size:52px">¥8,500</p><p>送料込み（出品者負担）</p><hr><p>商品の状態</p><p>目立った傷や汚れなし</p><p>ケースと文字盤の写真を確認してください</p></main></body></html>`
  );
  const screenshot = await page.screenshot();
  await page.goto('/#new');
  await page
    .getByLabel('登録用スクリーンショット')
    .setInputFiles({ name: 'synthetic-mercari.png', mimeType: 'image/png', buffer: screenshot });
  await expect(page.getByText('読み取り結果を確認してください', { exact: true })).toBeVisible({
    timeout: 30000,
  });
  await expect(page.getByLabel('読み取り候補：型番', { exact: true })).toHaveValue('8J41-6140');
  await expect(page.getByLabel('読み取り候補：国内商品価格', { exact: true })).toHaveValue('8500');
  await expect(page.getByLabel('読み取り候補：国内送料', { exact: true })).toHaveValue('0');
  await expect(page.getByRole('button', { name: '商品を登録して調査をはじめる' })).toBeDisabled();
  await page.screenshot({ path: 'test-results/screenshot-review.png', fullPage: true });
  await page.getByRole('button', { name: '候補を入力欄に反映する' }).click();
  await expect(page.getByLabel('国内商品価格（円）', { exact: true })).toHaveValue('8500');
  await expect(page.getByRole('button', { name: '商品を登録して調査をはじめる' })).toBeDisabled();
  const title = 'OCR E2E ' + Date.now();
  await page.getByLabel('商品名', { exact: true }).fill(title);
  await page.getByLabel('商品名・価格・送料・状態を画像と照合し、必要な修正をした').check();
  await page.getByLabel('国内商品価格（円）', { exact: true }).fill('8300');
  await expect(page.getByRole('button', { name: '商品を登録して調査をはじめる' })).toBeDisabled();
  await page.getByLabel('商品名・価格・送料・状態を画像と照合し、必要な修正をした').check();
  await page.getByRole('button', { name: '商品を登録して調査をはじめる' }).click();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  await expect(page.getByText('同定：推定', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '出典と写真' }).click();
  await expect(page.getByRole('img', { name: '登録元のスクリーンショット' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
});
test('文字のない画像はエラーになり、登録を作らない', async ({ page }) => {
  await page.setContent('<body style="margin:0;background:white"></body>');
  const screenshot = await page.screenshot();
  await page.goto('/#new');
  await page
    .getByLabel('登録用スクリーンショット')
    .setInputFiles({ name: 'blank.png', mimeType: 'image/png', buffer: screenshot });
  await expect(
    page.getByRole('alert').filter({ hasText: '文字が見つかりませんでした' })
  ).toBeVisible({ timeout: 30000 });
  await expect(page.getByLabel('商品名', { exact: true })).toHaveValue('');
});
