import { test, expect } from '@playwright/test';
import { emptyProduct, defaultSettings } from '../src/lib/model';

test('まとめて保存し、未知の送料を保ったまま一括試算・詳細化できる', async ({ page, request }) => {
  const tag = Date.now(),
    origin = 'http://127.0.0.1:4317';
  const headers = { Origin: origin, 'X-JTH-Request': '1' };
  const post = async (path: string, data: unknown) => {
    const r = await request.post('/api' + path, { headers, data });
    expect(r.ok(), await r.text()).toBe(true);
    return r.json();
  };
  // All amounts, listings and market observations below are synthetic, in test-data only.
  const reference = await post('/products', {
    ...emptyProduct,
    name: 'SYNTHETIC reference ' + tag,
    category: 'カメラ・レンズ',
    brand: 'Canon',
    model: 'EOS M',
    variant: 'テスト仕様 ' + tag,
    condition: '中古・動作確認済み',
    identity: '確認済み',
    identityEvidence: '合成テスト・刻印確認のシナリオ',
  });
  const capturedAt = new Date().toISOString(),
    soldDate = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  for (let i = 0; i < 3; i++)
    await post(`/products/${reference.id}/comparables`, {
      title: 'SYNTHETIC sold',
      brand: 'Canon',
      model: 'EOS M',
      variant: reference.variant,
      condition: reference.condition,
      kind: 'sold',
      match: '同一・人間確認済み',
      price: String(100 + i * 10),
      shipping: '0',
      currency: 'USD',
      priceConfirmed: true,
      format: '固定価格',
      bestOffer: false,
      bundle: false,
      soldDate,
      sellerCountry: 'JP',
      buyerCountry: 'US',
      url: `https://example.com/test/${tag}/${i}`,
      sourceName: '合成テスト',
      query: 'テスト検索',
      capturedAt,
      evidence: '架空の販売事例・実市場ではない',
    });
  await post('/settings', {
    ...defaultSettings,
    fx: '100',
    fxDate: capturedAt.slice(0, 10),
    fxSource: '合成テスト',
    ratesConfirmed: true,
    feesSource: '合成テスト設定',
  });
  await page.goto('/#research');
  await expect(
    page.getByRole('heading', { name: 'まとめて見て、気になるものだけ。' })
  ).toBeVisible();
  if (await page.getByRole('button', { name: '検索結果を追加', exact: true }).isVisible())
    await page.getByRole('button', { name: '検索結果を追加', exact: true }).click();
  const first = `TEST ONLY Canon EOS M ${tag}`,
    second = `TEST ONLY SEIKO 7015-6010 ${tag}`;
  const text = `${first}\n¥1,000\nhttps://example.com/item/${tag}/1\n\n${second}\n¥2,000\nhttps://example.com/item/${tag}/2`;
  await page.getByLabel('検索結果を貼り付け', { exact: true }).fill(text);
  await page.getByLabel('検索語・絞り込み条件').fill('合成テストだけ');
  await page.getByRole('button', { name: '一覧に読み取る' }).click();
  await page.getByRole('button', { name: '2件を候補として保存' }).click();
  await expect(page.getByRole('status')).toContainText('2件を保存');
  await page.getByLabel('まとめて調査の検索').fill(String(tag));
  const row = page.getByRole('row').filter({ hasText: first });
  await expect(row).toContainText('送料 不明');
  await row.getByRole('button', { name: '参照先・条件を選ぶ' }).click();
  await page.getByLabel('参照する過去の調査').selectOption(reference.id);
  await page.getByRole('button', { name: '候補の補足を保存' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.getByLabel('同じ型番の調査がある候補をまとめて仮計算').check();
  await expect(row).not.toContainText('仮利益 ￥');
  await page.getByLabel('国内送料が不明な候補には、仮の送料を使う').check();
  await expect(row).toContainText('仮利益');
  await expect(row).toContainText('国内送料は0円の仮定');
  let saved = await (await request.get('/api/data')).json();
  expect(
    saved.research.find((r: { name: string }) => r.name === first).domesticShipping
  ).toBeNull();
  await page.screenshot({ path: 'test-results/research-list.png', fullPage: true });
  await page.reload();
  await page.getByLabel('まとめて調査の検索').fill(String(tag));
  await expect(row).toContainText('送料 不明');
  await row.getByRole('button', { name: '詳細を確認', exact: true }).click();
  await page
    .getByLabel(
      '商品情報を照合し、参照先と型番・仕様・状態が同じ単品であることを確認した。採用済み実売事例を引き継ぐ'
    )
    .check();
  await page.getByLabel('仕様・バリエーション', { exact: true }).fill(reference.variant);
  await page.getByLabel('商品状態', { exact: true }).selectOption(reference.condition);
  await page.getByLabel('国内送料（円）', { exact: true }).fill('0');
  await page.getByRole('button', { name: '商品を登録して調査をはじめる' }).click();
  await expect(page.getByRole('heading', { name: first })).toBeVisible();
  await expect(page.getByText('同定：推定', { exact: true })).toBeVisible();
  saved = await (await request.get('/api/data')).json();
  const promoted = saved.research.find((r: { name: string }) => r.name === first);
  expect(
    saved.comparables.filter((c: { productId: string }) => c.productId === promoted.productId)
  ).toHaveLength(3);
  await page.goto('/#research');
  await expect(
    page.getByRole('heading', { name: 'まとめて見て、気になるものだけ。' })
  ).toBeVisible();
  if (await page.getByRole('button', { name: '検索結果を追加', exact: true }).isVisible())
    await page.getByRole('button', { name: '検索結果を追加', exact: true }).click();
  await page.getByLabel('検索結果を貼り付け', { exact: true }).fill(text);
  await page.getByRole('button', { name: '一覧に読み取る' }).click();
  await page.getByRole('button', { name: '2件を候補として保存' }).click();
  await expect(page.getByRole('status')).toContainText('重複2件');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('貼り付けたリンク付き検索カードをHTMLを実行せず読み取る', async ({ page }) => {
  await page.goto('/#research');
  await expect(
    page.getByRole('heading', { name: 'まとめて見て、気になるものだけ。' })
  ).toBeVisible();
  if (await page.getByRole('button', { name: '検索結果を追加', exact: true }).isVisible())
    await page.getByRole('button', { name: '検索結果を追加', exact: true }).click();
  await page.getByLabel('検索結果を貼り付け', { exact: true }).evaluate((el) => {
    const transfer = new DataTransfer();
    transfer.setData('text/plain', 'fallback');
    transfer.setData(
      'text/html',
      '<a href="https://jp.mercari.com/item/m99999001"><span>Canon EOS M</span><span>¥29,000</span></a><a href="https://jp.mercari.com/item/m99999002"><span>SEIKO 7015-6010</span><span>¥50,000</span></a><script>window.pasteWasExecuted=true</script>'
    );
    el.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true })
    );
  });
  await page.getByRole('button', { name: '一覧に読み取る' }).click();
  await expect(page.getByRole('button', { name: '2件を候補として保存' })).toBeVisible();
  expect(await page.evaluate(() => 'pasteWasExecuted' in window)).toBe(false);
});
