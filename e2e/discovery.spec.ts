import { test, expect } from '@playwright/test';
import { settings } from '../tests/fixtures';

test('仕入れ商品を作らず海外相場を蓄積し、国内の複数候補から価格差を探す', async ({
  page,
  request,
}) => {
  const tag = Date.now(),
    headers = { Origin: 'http://127.0.0.1:4317', 'X-JTH-Request': '1' };
  const post = async (path: string, data: unknown) => {
    const r = await request.post('/api' + path, { headers, data });
    expect(r.ok(), await r.text()).toBe(true);
    return r.json();
  };
  const get = async () => (await request.get('/api/data')).json();
  const before = await get(),
    variant = '合成テスト仕様 ' + tag;
  await page.goto('/#discover');
  await expect(
    page.getByRole('heading', { name: '国内と海外の価格差から、お宝を探す。' })
  ).toBeVisible();
  if (!(await page.getByRole('button', { name: '海外相場を蓄積する', exact: true }).isVisible()))
    await page.getByText('新しい候補を探す・カテゴリー別の検索入口', { exact: true }).click();
  await page.getByRole('button', { name: '海外相場を蓄積する', exact: true }).click();
  await page.getByRole('button', { name: '海外相場を登録', exact: true }).click();
  await page.getByLabel('相場のカテゴリー', { exact: true }).selectOption('カメラ・レンズ');
  await page.getByLabel('相場のメーカー', { exact: true }).fill('Canon');
  await page.getByLabel('相場の型番', { exact: true }).fill('EOS M');
  await page.getByLabel('比較する仕様', { exact: true }).fill(variant);
  await expect(page.getByLabel('国内商品価格（円）', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '相場の比較条件を保存', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Canon EOS M の海外相場', exact: true })
  ).toBeVisible();
  const profile = (await get()).marketProfiles.find(
    (p: { variant: string }) => p.variant === variant
  );
  expect(profile).toBeTruthy();
  expect((await get()).products).toEqual(before.products);
  // Explicitly synthetic market cases, isolated test-data. Never real purchases/sales.
  const soldDate = new Date(Date.now() - 86400000).toISOString().slice(0, 10),
    capturedAt = new Date().toISOString();
  let current = profile;
  for (let i = 0; i < 3; i++)
    current = await post(`/market-profiles/${profile.id}/comparables`, {
      revision: current.revision,
      value: {
        title: 'SYNTHETIC ONLY Canon EOS M',
        brand: 'Canon',
        model: 'EOS M',
        variant,
        condition: '中古・動作確認済み',
        kind: 'sold',
        match: '同一・人間確認済み',
        price: String(100 + i * 100),
        shipping: '0',
        currency: 'USD',
        priceConfirmed: true,
        format: '固定価格',
        bestOffer: false,
        bundle: false,
        soldDate,
        sellerCountry: 'JP',
        buyerCountry: 'US',
        url: `https://example.com/discovery-test/${tag}/${i}`,
        sourceName: '合成テスト',
        query: 'SYNTHETIC ONLY',
        capturedAt,
        evidence: '架空の検証用資料。実市場データではない',
      },
    });
  await page.reload();
  await expect(page.getByText('$200.00', { exact: true })).toBeVisible();
  await post('/settings', { ...settings, fxDate: capturedAt.slice(0, 10) });
  await page.goto('/#research');
  await expect(
    page.getByRole('heading', { name: 'まとめて見て、気になるものだけ。' })
  ).toBeVisible();
  if (await page.getByRole('button', { name: '検索結果を追加', exact: true }).isVisible())
    await page.getByRole('button', { name: '検索結果を追加', exact: true }).click();
  const first = `SYNTHETIC Canon EOS M ${tag}`,
    second = `SYNTHETIC Canon EOS M10 ${tag}`;
  await page
    .getByLabel('検索結果を貼り付け', { exact: true })
    .fill(
      `${first}\n¥1,000\nhttps://example.com/domestic/${tag}/1\n\n${second}\n¥1,000\nhttps://example.com/domestic/${tag}/2`
    );
  await page.getByLabel('検索語・絞り込み条件').fill('合成データ：広いカメラ検索');
  await page.getByRole('button', { name: '一覧に読み取る' }).click();
  await page.getByRole('button', { name: '2件を候補として保存' }).click();
  await expect(page.getByRole('status')).toContainText('2件を保存');
  await page.getByRole('button', { name: 'お宝を探すへ', exact: true }).click();
  const row = page.getByRole('row').filter({ hasText: first });
  const choice = row.getByRole('combobox');
  if (await choice.count()) await choice.selectOption(profile.id);
  await expect(row).toContainText('国内価格・送料を確認');
  await page.getByLabel('国内送料が不明な候補の仮送料（円）', { exact: true }).fill('500');
  await expect(row).toContainText('価格差候補（仮）');
  await expect(row).toContainText('10,050');
  const other = page.getByRole('row').filter({ hasText: second });
  await expect(other).not.toContainText('価格差候補（仮）');
  await row.getByRole('button', { name: '詳しく調べる候補に残す', exact: true }).click();
  await expect(row).toContainText('詳しく調べる');
  const after = await get();
  expect(after.products).toEqual(before.products);
  expect(
    after.research.find((r: { name: string }) => r.name === first).domesticShipping
  ).toBeNull();
  await page.screenshot({ path: 'test-results/discovery-desktop.png', fullPage: true });
  await row.getByRole('button', { name: '型番・価格を補足する', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.goto('/#discover');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    page.getByRole('heading', { name: '国内と海外の価格差から、お宝を探す。' })
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/discovery-mobile.png', fullPage: true });
});
