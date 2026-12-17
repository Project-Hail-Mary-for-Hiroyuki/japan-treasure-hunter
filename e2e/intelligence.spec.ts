import { test, expect } from '@playwright/test';

test('Treasure保存・市場スナップショット・仕入れ先評価を保存して再読込できる', async ({ page }) => {
  const tag = Date.now();
  const name = `INTEL TEST ${tag}`;
  const sourceName = `TEST SHOP ${tag}`;

  await page.goto('/#new');
  await page.getByLabel('商品名', { exact: true }).fill(name);
  await page.getByLabel('メーカー', { exact: true }).fill('Canon');
  await page.getByLabel('型番', { exact: true }).fill('EF-M 22mm F2 STM');
  await page.getByLabel('仕様・バリエーション', { exact: true }).fill('Black');
  await page.getByLabel('商品状態', { exact: true }).selectOption('中古・動作確認済み');
  await page.getByLabel('国内商品価格（円）').fill('17500');
  await page.getByLabel('商品同定の状態').selectOption('確認済み');
  await page.getByLabel('同定の確認根拠', { exact: true }).fill('E2E合成テスト：型番を人間が確認');
  await page.getByRole('button', { name: '商品を登録して調査をはじめる' }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();

  await page.getByRole('button', { name: '再仕入れしたい型番に保存' }).click();
  await expect(page.getByRole('status')).toContainText('再仕入れしたい型番に保存');

  await page.getByRole('button', { name: '海外の比較事例' }).click();
  await page.getByRole('button', { name: '集計を記録' }).click();
  await page.getByLabel('Product Research Sold件数').fill('18');
  await page.getByLabel('Active件数（表示される場合）').fill('12');
  await page.getByLabel('Sell-through %').fill('60');
  await page.getByLabel('平均Sold価格 USD').fill('129');
  await page.getByLabel('最低Sold価格 USD').fill('109');
  await page.getByLabel('最高Sold価格 USD').fill('142');
  await page.getByLabel('画面で確認した内容').fill('E2E合成テスト：90日・中古・単品・同型番の集計');
  await page.getByRole('button', { name: '確認した集計を保存' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Product Researchの集計' })
  ).toBeVisible();
  await expect(page.getByText('Product Research手動記録 ／ Sold 18件')).toBeVisible();
  await page.getByRole('button', { name: '市場スナップショット' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: '市場データをスナップショット保存' })
  ).toBeVisible();

  await page
    .locator('aside.sidebar nav')
    .first()
    .getByRole('button', { name: '海外相場', exact: true })
    .click();
  await page.getByRole('button', { name: '再仕入れしたい型番', exact: true }).click();
  await expect(page.getByRole('button', { name })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name })).toBeVisible();
  await page.getByText('国内4市場で探す').click();
  await expect(page.getByRole('link', { name: /メルカリ/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Yahoo!オークション/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /ハードオフ/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /楽天市場/ })).toBeVisible();
  await page.getByRole('button', { name: '検索結果を取り込む' }).click();
  await expect(page.getByLabel('検索語・絞り込み条件')).toHaveValue('Canon EF-M 22mm F2 STM Black');
  await page
    .locator('aside.sidebar nav')
    .first()
    .getByRole('button', { name: '海外相場', exact: true })
    .click();
  await page.getByRole('button', { name: '再仕入れしたい型番', exact: true }).click();

  await page.getByRole('button', { name, exact: true }).click();
  await page.getByRole('button', { name: '出典と写真', exact: true }).click();
  await page.getByText('国内の仕入れ先情報を記録する（任意）', { exact: true }).click();
  await page.getByLabel('関連する商品').selectOption({ label: name });
  await page.getByLabel('出品者・店舗名').fill(sourceName);
  await page.getByLabel('出品者・店舗URL').fill(`https://example.com/source-${tag}`);
  await page.getByLabel('購入成功回数').fill('2');
  await page.getByLabel('販売成功回数').fill('1');
  await page.getByLabel('実利益合計（円）').fill('6500');
  await page.getByRole('button', { name: '仕入れ先を保存' }).click();
  await expect(page.getByRole('heading', { name: sourceName })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: '出典と写真', exact: true }).click();
  await page.getByText('国内の仕入れ先情報を記録する（任意）', { exact: true }).click();
  await expect(page.getByRole('heading', { name: sourceName })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true
  );
});
