import {test,expect} from '@playwright/test';

test('自然言語でWeb候補を探し、需要調査フォームへ未確認のまま自動入力する',async({page})=>{
  await page.route('**/api/web-research',r=>r.fulfill({json:{provider:'TEST SearXNG',retrievedAt:'2026-09-28T04:00:00.000Z',plan:{prompt:'ここ3ヶ月でよく売れている中古レンズを調べて',category:'カメラ・レンズ',condition:'中古',periodDays:90,startDate:'2026-07-01',endDate:'2026-09-28',market:'eBay US',searchQueries:['synthetic query'],assumptions:['synthetic']},evidence:[{id:'a',title:'Canon EF 50mm f/1.8 STM Lens',url:'https://www.ebay.com/itm/1',snippet:'synthetic evidence',engine:'test'}],candidates:[{id:'canon',name:'Canon EF 50mm f/1.8 STM',brand:'Canon',model:'EF 50mm f/1.8 STM',query:'Canon EF 50mm f/1.8 STM',category:'カメラ・レンズ',condition:'中古',evidenceIds:['a'],sourceCount:1,rationale:'合成Web検索1件。販売件数・需要はまだ未確認です。',demandVerified:false}],warnings:['Web検索だけでは需要を確定しません。']}}));
  await page.goto('/#demand');
  await page.getByLabel('自然言語の調査依頼').fill('ここ3ヶ月でよく売れている中古レンズを調べて');
  await page.getByRole('button',{name:'Webから候補を探す'}).click();
  await expect(page.getByText('Canon EF 50mm f/1.8 STM',{exact:true})).toBeVisible();
  await expect(page.getByText('需要未確認')).toBeVisible();
  await page.getByRole('button',{name:'需要調査の入力欄へ反映'}).click();
  await expect(page.getByLabel('海外の検索語')).toHaveValue('Canon EF 50mm f/1.8 STM');
  await expect(page.getByLabel('メーカー（機種を絞った場合）')).toHaveValue('Canon');
  await expect(page.getByLabel('型番（不明なら空欄）')).toHaveValue('EF 50mm f/1.8 STM');
  await expect(page.getByLabel('検索対象の状態')).toHaveValue('中古');
  await expect(page.getByLabel('販売期間の開始日（UTC）')).toHaveValue('2026-07-01');
  await expect(page.getByLabel('期間内の販売件数')).toHaveValue('');
  await expect(page.getByLabel('販売と出品で検索範囲・状態・地域・構成が一致し、表示件数と期間の意味を確認した')).not.toBeChecked();
});
