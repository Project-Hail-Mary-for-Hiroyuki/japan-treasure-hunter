import { test, expect } from '@playwright/test';

test('自然言語でWeb候補を探し、需要調査フォームへ未確認のまま自動入力する', async ({ page }) => {
  expect(page.viewportSize()).toEqual({ width: 1440, height: 1100 });
  await page.route('**/api/web-research', (r) =>
    r.fulfill({
      json: {
        provider: 'TEST SearXNG',
        retrievedAt: '2026-09-28T04:00:00.000Z',
        plan: {
          prompt: 'ここ3ヶ月でよく売れている中古レンズを調べて',
          category: 'カメラ・レンズ',
          condition: '中古',
          periodDays: 90,
          startDate: '2026-07-01',
          endDate: '2026-09-28',
          market: 'eBay US',
          searchQueries: ['synthetic query'],
          assumptions: ['synthetic'],
        },
        evidence: [
          {
            id: 'a',
            title: 'Canon EF 50mm f/1.8 STM Lens',
            url: 'https://www.ebay.com/itm/1',
            snippet: 'synthetic evidence',
            engine: 'test',
          },
        ],
        candidates: [
          {
            id: 'canon',
            name: 'Canon EF 50mm f/1.8 STM',
            brand: 'Canon',
            model: 'EF 50mm f/1.8 STM',
            query: 'Canon EF 50mm f/1.8 STM',
            category: 'カメラ・レンズ',
            condition: '中古',
            evidenceIds: ['a'],
            sourceCount: 1,
            rationale: '合成Web検索1件。販売件数・需要はまだ未確認です。',
            demandVerified: false,
          },
        ],
        warnings: ['Web検索だけでは需要を確定しません。'],
      },
    })
  );
  await page.goto('/#demand');
  await page.getByLabel('自然言語の調査依頼').fill('ここ3ヶ月でよく売れている中古レンズを調べて');
  await page.getByRole('button', { name: 'Webから候補を探す' }).click();
  await expect(page.getByText('Canon EF 50mm f/1.8 STM', { exact: true })).toBeVisible();
  await expect(page.getByText('需要未確認')).toBeVisible();
  await page.getByRole('button', { name: '需要調査の入力欄へ反映' }).click();
  await expect(page.getByLabel('海外の検索語')).toHaveValue('Canon EF 50mm f/1.8 STM');
  await expect(page.getByLabel('メーカー（機種を絞った場合）')).toHaveValue('Canon');
  await expect(page.getByLabel('型番（不明なら空欄）')).toHaveValue('EF 50mm f/1.8 STM');
  await expect(page.getByLabel('検索対象の状態')).toHaveValue('中古');
  await expect(page.getByLabel('販売期間の開始日（UTC）')).toHaveValue('2026-07-01');
  await expect(page.getByLabel('期間内の販売件数')).toHaveValue('');
  await expect(page.getByLabel('確認日時点の出品数')).toHaveValue('');
  await expect(
    page.getByLabel(
      '販売と出品で検索範囲・状態・地域・構成が一致し、表示件数と期間の意味を確認した'
    )
  ).not.toBeChecked();
});

test('390pxスマホ幅でもWeb候補から需要欄へ反映して未確認状態を維持する', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/web-research', (r) =>
    r.fulfill({
      json: {
        provider: 'TEST SearXNG',
        retrievedAt: '2026-09-28T04:00:00.000Z',
        plan: {
          prompt: '過去2週間で注目されているSonyの中古レンズ',
          category: 'カメラ・レンズ',
          condition: '中古',
          periodDays: 14,
          startDate: '2026-09-15',
          endDate: '2026-09-28',
          market: 'eBay US',
          searchQueries: ['synthetic mobile query'],
          assumptions: ['synthetic'],
        },
        evidence: [
          {
            id: 'sony',
            title: 'Trending Sony FE 85mm F1.8 Lens',
            url: 'https://example.com/sony',
            snippet: 'popular best selling article, synthetic only',
            engine: 'test',
          },
        ],
        candidates: [
          {
            id: 'sony-fe',
            name: 'Sony FE 85mm F1.8',
            brand: 'Sony',
            model: 'FE 85mm F1.8',
            query: 'Sony FE 85mm F1.8',
            category: 'カメラ・レンズ',
            condition: '中古',
            evidenceIds: ['sony'],
            sourceCount: 1,
            rationale: 'Web検索1件で商品名候補を確認。販売件数・需要はまだ未確認です。',
            demandVerified: false,
          },
        ],
        warnings: ['Web検索結果だけでは「よく売れている」と確定しません。'],
      },
    })
  );
  await page.goto('/#demand');
  await page.getByLabel('自然言語の調査依頼').fill('過去2週間で注目されているSonyの中古レンズ');
  await page.getByRole('button', { name: 'Webから候補を探す' }).click();
  await expect(page.getByText('Sony FE 85mm F1.8', { exact: true })).toBeVisible();
  await expect(page.getByText('需要未確認')).toBeVisible();
  await page.getByRole('button', { name: '需要調査の入力欄へ反映' }).click();
  await expect(page.getByLabel('海外の検索語')).toHaveValue('Sony FE 85mm F1.8');
  await expect(page.getByLabel('メーカー（機種を絞った場合）')).toHaveValue('Sony');
  await expect(page.getByLabel('型番（不明なら空欄）')).toHaveValue('FE 85mm F1.8');
  await expect(page.getByLabel('販売期間の開始日（UTC）')).toHaveValue('2026-09-15');
  await expect(page.getByLabel('期間内の販売件数')).toHaveValue('');
  await expect(page.getByLabel('確認日時点の出品数')).toHaveValue('');
  await expect(
    page.getByLabel(
      '販売と出品で検索範囲・状態・地域・構成が一致し、表示件数と期間の意味を確認した'
    )
  ).not.toBeChecked();
});
