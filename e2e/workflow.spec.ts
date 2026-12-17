import { test, expect } from '@playwright/test';
import sharp from 'sharp';
test('商品を登録し、同定・事例・試算・監視・復旧を完了する', async ({ page, request }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const tag = Date.now();
  await page.goto('/#dashboard');
  await expect(page.getByRole('heading', { name: '小さな発見を、確かな選択に。' })).toBeVisible();
  await page.screenshot({ path: 'test-results/dashboard.png', fullPage: true });
  await page.getByRole('button', { name: '新しい発見を記録' }).click();
  await page.getByLabel('商品名', { exact: true }).fill(`E2E TEST ${tag}`);
  await page.getByLabel('メーカー', { exact: true }).fill('SEIKO');
  await page.getByLabel('型番', { exact: true }).fill('8J41-6140');
  await page.getByLabel('仕様・バリエーション', { exact: true }).fill('白文字盤');
  await page.getByLabel('商品状態', { exact: true }).selectOption('中古・動作確認済み');
  await page.getByLabel('国内商品価格（円）').fill('5000');
  await page.getByLabel('国内送料（円）', { exact: true }).fill('500');
  await page.getByLabel('商品同定の状態').selectOption('確認済み');
  await page
    .getByLabel('同定の確認根拠', { exact: true })
    .fill('E2E合成テスト：裏蓋刻印と仕様を確認したというテスト入力');
  await page.getByRole('button', { name: '商品を登録して調査をはじめる' }).click();
  await expect(page.getByRole('heading', { name: `E2E TEST ${tag}` })).toBeVisible();
  await expect(page.getByText('同定：確認済み')).toBeVisible();
  const productUrl = page.url();
  await page.getByRole('button', { name: '海外の比較事例' }).click();
  await page.getByRole('button', { name: '事例を追加', exact: true }).click();
  await page.getByLabel('比較先の型番').fill('8J41-6140');
  await page.getByLabel('比較先の仕様・バリエーション').fill('白文字盤');
  await page.getByLabel('比較先の商品状態').selectOption('中古・動作確認済み');
  await page.getByLabel('同一商品の確認').selectOption('同一・人間確認済み');
  await page.getByLabel('商品価格（選択した通貨）').fill('100');
  await page.getByLabel('購入者送料（不明なら空欄）').fill('10');
  await page
    .getByLabel('販売日', { exact: true })
    .fill(new Date(Date.now() - 86400000).toISOString().slice(0, 10));
  await page.getByLabel('実際に成約した商品価格を確認した').check();
  await page.getByLabel('出典URL', { exact: true }).fill(`https://example.com/e2e-${tag}`);
  await page.getByLabel('原文・確認根拠', { exact: true }).fill('実市場ではない合成テスト事例');
  await page.getByLabel('同一商品の確認', { exact: true }).selectOption('同一・人間確認済み');
  await page.getByRole('button', { name: '事例を保存' }).click();
  await expect(page.getByText('採用', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '調査と利益', exact: true }).click();
  await page.getByLabel('想定販売価格（USD）', { exact: true }).fill('100');
  await page.getByLabel('販売価格の根拠', { exact: true }).fill('実市場ではないE2E用仮定');
  await page.getByRole('button', { name: 'この試算を保存' }).click();
  await expect(page.getByRole('status')).toContainText('履歴に保存');
  await page.getByLabel('次の状態').selectOption('監視中');
  await page.getByLabel('判断理由', { exact: true }).fill('実売証拠を追加するまで待つ');
  await page.getByRole('button', { name: '状態と理由を記録' }).click();
  await expect(page.getByRole('status')).toContainText('状態を更新');
  await page.getByRole('button', { name: '出典と写真' }).click();
  const image = await sharp({
    create: { width: 10, height: 10, channels: 3, background: '#a5b991' },
  })
    .png()
    .toBuffer();
  await page
    .getByLabel('商品画像')
    .setInputFiles({ name: 'test.png', mimeType: 'image/png', buffer: image });
  await expect(page.getByRole('status')).toContainText('画像を保存');
  await expect(page.getByRole('img', { name: 'test.png' })).toBeVisible();
  await page.reload();
  await expect(page.getByText('監視中', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: '判断の履歴' }).click();
  await expect(page.getByText('実売証拠を追加するまで待つ')).toBeVisible();
  await page.getByRole('button', { name: 'WATCH・監視中', exact: true }).click();
  await expect(
    page.getByRole('button', { name: new RegExp('E2E TEST ' + tag) }).first()
  ).toBeVisible();
  await page.getByRole('button', { name: 'データとバックアップ', exact: true }).click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('link', { name: 'バックアップをダウンロード' }).click();
  const download = await downloadPromise;
  const file = await download.path();
  expect(file).toBeTruthy();
  await page.getByLabel('バックアップファイル').setInputFiles(file!);
  await expect(page.getByText('検証済み', { exact: true })).toBeVisible();
  await page.getByLabel('現在のデータを、このバックアップの内容に置き換える').check();
  await page.getByRole('button', { name: 'この内容で復旧' }).click();
  await expect(page.getByRole('status')).toContainText('復旧しました');
  await page.goto(productUrl);
  await expect(page.getByRole('heading', { name: `E2E TEST ${tag}` })).toBeVisible();
  await page.screenshot({ path: 'test-results/product.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'test-results/mobile.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true
  );
  expect((await page.locator('.detail-title').boundingBox())!.width).toBeGreaterThan(220);
  expect(errors).toEqual([]);
  const rejected = await request.post('/api/products', {
    headers: { Origin: 'https://evil.example', 'X-JTH-Request': '1' },
    data: {},
  });
  expect(rejected.status()).toBe(403);
});
