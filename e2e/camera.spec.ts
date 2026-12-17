import { test, expect } from '@playwright/test';
const headers = { Origin: 'http://127.0.0.1:4317', 'X-JTH-Request': '1' };
test('機種選択と保存状態を保存・編集し、元画像と並べて確認できる', async ({ page, request }) => {
  await page.goto('/#new');
  await page.getByLabel('カテゴリー', { exact: true }).selectOption('カメラ・レンズ');
  await page.getByLabel('メーカーで絞る', { exact: true }).selectOption('Canon');
  await page.getByLabel('カメラの種類', { exact: true }).selectOption('ミラーレス');
  await page.getByLabel('発売年代', { exact: true }).selectOption('2010');
  await page.getByLabel('登録済みの機種', { exact: true }).selectOption('canon-eos-m10');
  await expect(page.getByLabel('型番', { exact: true })).toHaveValue('EOS M10');
  await page.getByLabel('登録済みの機種', { exact: true }).selectOption('canon-eos-m');
  await expect(page.getByLabel('型番', { exact: true })).toHaveValue('EOS M');
  await expect(page.getByLabel('商品同定の状態', { exact: true })).toHaveValue('推定');
  const name = 'SYNTHETIC CAMERA ' + Date.now();
  await page.getByLabel('商品名', { exact: true }).fill(name);
  await page.getByLabel('外観', { exact: true }).selectOption('小傷あり');
  await page.getByLabel('外観の判断元', { exact: true }).selectOption('写真で判断');
  await page.getByLabel('動作の確認', { exact: true }).selectOption('出品者が動作確認済み');
  await page.getByLabel('セット内容', { exact: true }).selectOption('ボディのみ');
  await page.getByLabel('セット内容の判断元', { exact: true }).selectOption('出品者の説明');
  await page.getByText('光学系・付属品・状態メモ', { exact: true }).click();
  await page.getByLabel('光学系', { exact: true }).selectOption('対象外（ボディのみ）');
  await page.getByLabel('バッテリー', { exact: true }).check();
  await page.getByLabel('付属品の判断元', { exact: true }).selectOption('出品者の説明');
  await page.getByRole('button', { name: '商品を登録して調査をはじめる', exact: true }).click();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  const data = await (await request.get('/api/data')).json(),
    p = data.products.find((x: { name: string }) => x.name === name);
  expect(p).toMatchObject({
    catalogId: 'canon-eos-m',
    identity: '推定',
    condition: '中古・動作確認済み',
    cameraState: {
      appearance: '小傷あり',
      appearanceBasis: '写真で判断',
      accessories: ['バッテリー'],
    },
  });
  // Synthetic image only; isolated test-data database.
  await page.setContent(
    '<body style="background:white;color:#222;padding:60px;font:32px sans-serif">SYNTHETIC CAMERA PHOTO<br>Canon EOS M<br>TEST ONLY</body>'
  );
  const screenshot = await page.screenshot();
  expect(
    (
      await request.post(`/api/products/${p.id}/images`, {
        headers,
        data: { base64: screenshot.toString('base64'), description: 'TEST ONLY', url: '' },
      })
    ).ok()
  ).toBe(true);
  await page.goto('about:blank');
  await page.goto('/#product/' + p.id);
  await page.getByRole('button', { name: '商品を編集', exact: true }).click();
  await expect(page.getByLabel('外観', { exact: true })).toHaveValue('小傷あり');
  await expect(page.getByRole('img', { name: '登録済みの商品画像' })).toBeVisible();
  await page.screenshot({ path: 'test-results/camera-review-desktop.png', fullPage: true });
  await page.getByLabel('外観', { exact: true }).selectOption('傷・塗装剥がれが多い');
  await page.getByRole('button', { name: '変更を保存', exact: true }).click();
  await expect(
    page.getByText('外観：傷・塗装剥がれが多い（写真で判断）', { exact: true })
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByText('外観：傷・塗装剥がれが多い（写真で判断）', { exact: true })
  ).toBeVisible();
  await page.getByRole('button', { name: '商品を編集', exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/camera-review-mobile.png', fullPage: true });
});
test('登録のない機種を未知の年のまま追加し、検索から再利用できる', async ({ page, request }) => {
  await page.goto('/#new');
  await page.getByLabel('カテゴリー', { exact: true }).selectOption('カメラ・レンズ');
  await page.getByRole('button', { name: '一覧にない機種を追加', exact: true }).click();
  const model = 'TEST-' + Date.now();
  await page.getByLabel('追加するメーカー', { exact: true }).fill('SYNTHETIC');
  await page.getByLabel('追加する機種名', { exact: true }).fill(model);
  await page.getByLabel('追加する種類', { exact: true }).selectOption('フィルムカメラ');
  await page.getByRole('button', { name: '機種を追加して選択', exact: true }).click();
  await expect(page.getByText('選択中：SYNTHETIC ' + model, { exact: true })).toBeVisible();
  const catalog = await (await request.get('/api/camera-catalog')).json(),
    item = catalog.find((x: { model: string }) => x.model === model);
  expect(item.year).toBeNull();
  expect(item.sourceKind).toBe('ユーザー登録');
  await page.reload();
  await page.getByLabel('カテゴリー', { exact: true }).selectOption('カメラ・レンズ');
  await page.getByLabel('機種を検索', { exact: true }).fill(model);
  await page.getByLabel('登録済みの機種', { exact: true }).selectOption(item.id);
  await expect(page.getByLabel('型番', { exact: true })).toHaveValue(model);
  await page.getByRole('button', { name: '商品を登録して調査をはじめる', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'SYNTHETIC ' + model, exact: true })
  ).toBeVisible();
});
