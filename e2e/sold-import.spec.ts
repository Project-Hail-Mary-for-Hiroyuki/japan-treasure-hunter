import { test, expect } from '@playwright/test';
import { emptyProduct } from '../src/lib/model';
const headers = { Origin: 'http://127.0.0.1:4317', 'X-JTH-Request': '1' };
test('Sold資料を一括保存、相違を確認して採用、商品別送料で試算する', async ({ page, request }) => {
  const day = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const response = await request.post('/api/products', {
    headers,
    data: {
      ...emptyProduct,
      name: 'SYNTHETIC Sold Flow ' + Date.now(),
      brand: 'Canon',
      model: 'EOS M',
      category: 'カメラ・レンズ',
      condition: '中古・動作確認済み',
      variant: 'black',
      identity: '確認済み',
      identityEvidence: 'SYNTHETIC ONLY',
      price: '5000',
      domesticShipping: '500',
    },
  });
  const p = await response.json();
  expect(response.ok()).toBe(true);
  await page.goto('/#product/' + p.id);
  await page.getByRole('button', { name: /海外の比較事例/ }).click();
  await page.getByText('文章・スクリーンショットを取り込む', { exact: true }).click();
  const cards = ['Canon EOS M Body Only', 'Canon EOS M10 Body Only', 'Canon EOS M with Lens']
    .map(
      (name, i) =>
        `Sold ${day}\n${name}\nUS $${100 + i * 20}.00\nBuy It Now\nhttps://www.ebay.com/itm/99999100000${i}`
    )
    .join('\n\n');
  await page.getByLabel('Sold検索結果を貼り付け', { exact: true }).fill(cards);
  await page.getByRole('button', { name: '取り込み内容を確認', exact: true }).click();
  await expect(page.getByText('型番が候補と異なります', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: '3件を未確認で保存', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('3件を未確認');
  let data = await (await request.get('/api/data')).json();
  expect(data.comparables.filter((c: { productId: string }) => c.productId === p.id)).toHaveLength(
    0
  );
  await page.getByRole('button', { name: 'この行を確認', exact: true }).first().click();
  await page.getByLabel('比較先の仕様', { exact: true }).fill('black');
  await page.getByLabel('比較先の状態', { exact: true }).selectOption('中古・動作確認済み');
  await page
    .getByLabel('確認した根拠', { exact: true })
    .fill('SYNTHETIC: 型番・黒仕様・動作・単品・実売価格を照合したテスト');
  await page.getByLabel('Sold表示と販売日を元資料で確認した', { exact: true }).check();
  await page.getByLabel('表示価格ではなく実際の成約商品価格を確認した', { exact: true }).check();
  await page
    .getByLabel('候補と型番・仕様・状態が同じ単品であることを確認した', { exact: true })
    .check();
  await page.getByRole('button', { name: 'この行の確認内容を保存', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('確認内容を保存');
  data = await (await request.get('/api/data')).json();
  const c = data.comparables.find((c: { productId: string }) => c.productId === p.id);
  expect(c).toMatchObject({
    match: '同一・人間確認済み',
    priceConfirmed: true,
    price: '100.00',
    shipping: null,
  });
  await page.getByRole('button', { name: 'この行を確認', exact: true }).first().click();
  await expect(
    page.getByLabel('候補と型番・仕様・状態が同じ単品であることを確認した', { exact: true })
  ).toBeDisabled();
  await page.getByRole('button', { name: '調査と利益', exact: true }).click();
  await page.getByLabel('想定販売価格（USD）', { exact: true }).fill('100');
  await page.getByLabel('販売価格の根拠', { exact: true }).fill('SYNTHETIC trial only');
  await page.getByText('この商品の送料・梱包重量を設定', { exact: true }).click();
  await page.getByLabel('共通設定とは別の送料で試算する', { exact: true }).check();
  await page.getByLabel('発送先の国・地域', { exact: true }).fill('US / TEST');
  await page.getByLabel('梱包後の重量（g）', { exact: true }).fill('800');
  await page.getByLabel('配送会社・サービス', { exact: true }).fill('SYNTHETIC CARRIER');
  await page.getByLabel('この商品の国際送料（円）', { exact: true }).fill('2345');
  await page.getByLabel('この商品の梱包費（円）', { exact: true }).fill('200');
  await page
    .getByLabel('配送見積もりの確認元・日付', { exact: true })
    .fill('SYNTHETIC QUOTE ' + day);
  await page.getByLabel('発送条件と送料見積もりを確認した', { exact: true }).check();
  const before = data.settings;
  await page.getByRole('button', { name: 'この試算を保存', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('計算根拠');
  await page.reload();
  await expect(page.getByLabel('この商品の国際送料（円）', { exact: true })).toHaveValue('2345');
  data = await (await request.get('/api/data')).json();
  expect(data.settings).toEqual(before);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: /海外の比較事例/ }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test('Sold画像のローカルOCR原文と画像をバックアップに保持する', async ({ page, request }) => {
  test.setTimeout(60000);
  const day = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  await page.setContent(
    `<body style="background:white;color:black;font:32px -apple-system;line-height:2;padding:50px"><p>Sold ${day}</p><p>Canon EOS M Body Only</p><p>US $125.00</p><p>Buy It Now</p><p>TEST DATA ONLY</p></body>`
  );
  const image = await page.screenshot();
  const created = await request.post('/api/products', {
    headers,
    data: {
      ...emptyProduct,
      name: 'SYNTHETIC Sold OCR ' + Date.now(),
      brand: 'Canon',
      model: 'EOS M',
    },
  });
  const p = await created.json();
  await page.goto('/#product/' + p.id);
  await page.getByRole('button', { name: /海外の比較事例/ }).click();
  await page.getByText('文章・スクリーンショットを取り込む', { exact: true }).click();
  await page
    .getByLabel('Sold検索結果の画像', { exact: true })
    .setInputFiles({ name: 'synthetic-sold.png', mimeType: 'image/png', buffer: image });
  await expect(page.getByRole('status')).toContainText('文字を読み取りました', { timeout: 30000 });
  await expect(page.getByLabel('Sold検索結果を貼り付け', { exact: true })).toHaveValue(
    /Canon EOS M/
  );
  await page.getByRole('button', { name: '取り込み内容を確認', exact: true }).click();
  await page.getByRole('button', { name: '1件を未確認で保存', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('1件を未確認');
  const data = await (await request.get('/api/data')).json(),
    source = data.sources.find(
      (s: { productId: string; fileHash: string | null }) => s.productId === p.id && s.fileHash
    );
  expect(source.fileHash).toBeTruthy();
  expect(JSON.parse(source.raw).ocr.rawText).toContain('Canon EOS M');
  expect((await request.get('/api/images/' + source.fileHash)).ok()).toBe(true);
  const backup = await (await request.get('/api/backup')).json();
  expect(
    JSON.parse(backup.payload).images.some((x: { hash: string }) => x.hash === source.fileHash)
  ).toBe(true);
});
