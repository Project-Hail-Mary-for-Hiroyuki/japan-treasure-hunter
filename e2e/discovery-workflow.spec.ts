import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { type Dataset, type ResearchCandidate, type MarketProfile } from '../src/lib/model';
import { settings, comparable } from '../tests/fixtures';

// Browser fixtures only. No market observations or user records are created.
function fixture(sales = 2): Dataset {
  const capturedAt = new Date().toISOString();
  const p: MarketProfile = {
    id: randomUUID(),
    brand: 'Canon',
    model: 'EOS M',
    category: 'カメラ・レンズ',
    variant: '黒・検証用',
    condition: '中古・動作確認済み',
    notes: 'SYNTHETIC',
    rarityEvidence: '',
    rarityUrl: '',
    revision: 1,
    createdAt: capturedAt,
    updatedAt: capturedAt,
    sources: [],
    comparables: [],
  };
  p.comparables = Array.from({ length: sales }, (_, i) =>
    comparable({
      productId: p.id,
      brand: p.brand,
      model: p.model,
      variant: p.variant,
      price: String(100 + i * 100),
      capturedAt,
      soldDate: new Date(Date.now() - 86400000).toISOString().slice(0, 10),
    })
  );
  const r: ResearchCandidate = {
    id: randomUUID(),
    name: 'SYNTHETIC Canon EOS M 候補1',
    brand: p.brand,
    model: p.model,
    category: p.category,
    variant: p.variant,
    condition: p.condition,
    price: '1000',
    domesticShipping: '0',
    bundle: false,
    url: 'https://example.com/synthetic',
    referenceProductId: null,
    useReference: false,
    stage: '未選別',
    revision: 1,
    fingerprint: randomUUID(),
    raw: 'SYNTHETIC ONLY',
    query: 'SYNTHETIC',
    searchUrl: '',
    capturedAt,
    updatedAt: capturedAt,
    productId: null,
  };
  return {
    watchedSellers: [],
    sellerListings: [],
    sellerListingEvents: [],
    watchlist: [],
    marketSnapshots: [],
    treasures: [],
    procurementSources: [],
    saleOutcomes: [],
    demandObservations: [],
    marketProfiles: [p],
    research: [
      r,
      { ...r, id: randomUUID(), name: 'SYNTHETIC Canon EOS M 候補2' },
      { ...r, id: randomUUID(), name: 'SYNTHETIC Canon EOS M10', model: 'EOS M10' },
    ],
    products: [],
    comparables: [],
    sources: [],
    assertions: [],
    history: [],
    searches: [],
    analyses: [],
    cameraCatalog: [],
    settings: { ...settings, fxDate: capturedAt.slice(0, 10) },
  };
}

test('相場不足の機種をまとめて既存資料へ誘導し、確認事項で絞り込む', async ({ page }) => {
  const data = fixture();
  await page.route('**/api/data', (r) => r.fulfill({ json: data }));
  await page.goto('/#discover');
  const guide = page.locator('.discovery-guide'),
    first = guide.locator('li').first();
  await expect(guide).toContainText('0 / 3 件を仮計算できます');
  await expect(first).toContainText('2件の候補に関係');
  await expect(first).toContainText('最低あと1件');
  await first.getByRole('button', { name: '登録済みの相場を補う' }).click();
  await expect(page.getByRole('heading', { name: 'Canon EOS M の海外相場' })).toBeVisible();
  await page.goto('/#discover');
  await guide.getByRole('button', { name: '実売相場の調査待ち · 3件' }).click();
  await expect(page.getByLabel('発見候補の絞り込み')).toHaveValue('実売相場の調査待ち');
  await page.getByRole('button', { name: '状態の絞り込みを解除' }).click();
  await expect(page.getByLabel('発見候補の絞り込み')).toHaveValue('すべて');
  await guide.locator('li').nth(1).getByRole('button', { name: 'この条件の相場を作る' }).click();
  await expect(page.getByLabel('相場の型番', { exact: true })).toHaveValue('EOS M10');
  await expect(page.getByLabel('比較する仕様', { exact: true })).toHaveValue(
    data.research[2].variant
  );
  await page.goto('/#discover');
  await page.screenshot({ path: 'test-results/discovery-workflow-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(guide.locator('li').first().getByRole('button')).toBeVisible();
  await page.screenshot({ path: 'test-results/discovery-workflow-mobile.png', fullPage: true });
});

test('価格差候補から詳細入力へ直行しても未確認の同定と送料を勝手に承認しない', async ({ page }) => {
  const data = fixture(3);
  data.research[0].domesticShipping = null;
  await page.route('**/api/data', (r) => r.fulfill({ json: data }));
  await page.goto('/#discover');
  await page.getByLabel('国内送料が不明な候補の仮送料（円）').fill('500');
  const row = page.getByRole('row').filter({ hasText: data.research[0].name });
  await expect(row).toContainText('価格差候補（仮）');
  await row.getByRole('button', { name: '個体の詳細確認へ' }).click();
  await expect(page.getByRole('heading', { name: 'この商品を詳しく調べる' })).toBeVisible();
  await expect(page.getByLabel('商品名', { exact: true })).toHaveValue(data.research[0].name);
  await expect(page.getByLabel('商品同定の状態')).toHaveValue('推定');
  await expect(page.getByLabel('国内送料（円）', { exact: true })).toHaveValue('');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('需要観測・実売相場・国内候補をTreasure候補パイプラインでつなぐ', async ({ page }) => {
  const data = fixture(3),
    capturedAt = new Date().toISOString();
  data.demandObservations = [
    {
      id: randomUUID(),
      category: 'カメラ・レンズ',
      query: 'Canon EOS M body',
      brand: 'Canon',
      model: 'EOS M',
      condition: '中古',
      scope: 'SYNTHETIC SAME SCOPE',
      startDate: new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10),
      endDate: capturedAt.slice(0, 10),
      observedDate: capturedAt.slice(0, 10),
      soldCount: 12,
      soldUnit: '成約出品数',
      activeCount: 10,
      medianUsd: '150',
      soldUrl: 'https://www.ebay.com/sh/research',
      activeUrl: 'https://www.ebay.com/sh/research',
      evidence: 'SYNTHETIC',
      comparableScope: true,
      createdAt: capturedAt,
    },
  ];
  await page.route('**/api/data', (r) => r.fulfill({ json: data }));
  await page.goto('/#demand');
  const pipeline = page
    .locator('.panel')
    .filter({ has: page.getByRole('heading', { name: 'Treasure候補パイプライン' }) });
  await expect(pipeline).toContainText('Canon EOS M');
  await expect(pipeline).toContainText('価格差候補を確認');
  await expect(pipeline).toContainText('国内候補');
  await pipeline.getByRole('button', { name: '価格差候補を見る' }).click();
  await expect(page.getByRole('heading', { name: /お宝/ })).toBeVisible();
});
