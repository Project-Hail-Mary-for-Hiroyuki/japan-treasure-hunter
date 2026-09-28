import {describe,it,expect} from 'vitest';
import {candidateToDemand,extractWebCandidates,planWebResearch,type WebEvidence,type WebResearchResult} from '../src/lib/research-assistant';

const NOW=new Date('2026-09-28T04:00:00.000Z');
describe('natural language web research',()=>{
  it('ここ３ヶ月・中古レンズを90日の需要調査計画へ変換する',()=>{
    const p=planWebResearch('ここ３ヶ月でよく売れている中古レンズを調べて',NOW);
    expect(p.category).toBe('カメラ・レンズ');expect(p.condition).toBe('中古');expect(p.periodDays).toBe(90);expect(p.startDate).toBe('2026-07-01');expect(p.endDate).toBe('2026-09-28');expect(p.searchQueries.some(q=>q.includes('Canon'))).toBe(true);
  });
  it('Web結果から複数メーカーの型番候補を作るが需要確認済みにはしない',()=>{
    const plan=planWebResearch('ここ3ヶ月の中古レンズ',NOW),evidence:WebEvidence[]=[
      {id:'a',title:'Canon EF 50mm f/1.8 STM Lens For EOS',url:'https://www.ebay.com/itm/1',snippet:'',engine:'test'},
      {id:'b',title:'Nikon AF-S NIKKOR 50mm f/1.8G Lens',url:'https://www.ebay.com/itm/2',snippet:'',engine:'test'},
      {id:'c',title:'Sony FE 85mm F1.8 Lens',url:'https://www.ebay.com/itm/3',snippet:'',engine:'test'},
    ];
    const rows=extractWebCandidates(evidence,plan);expect(rows.map(x=>x.brand)).toEqual(['Canon','Nikon','Sony']);expect(rows.every(x=>x.demandVerified===false)).toBe(true);
  });
  it('候補を需要入力へ反映してもSold件数と比較範囲は未確認のまま',()=>{
    const plan=planWebResearch('ここ3ヶ月の中古レンズ',NOW),evidence:WebEvidence[]=[{id:'a',title:'Canon EF 50mm f/1.8 STM Lens',url:'https://www.ebay.com/itm/1',snippet:'',engine:'test'}],candidate=extractWebCandidates(evidence,plan)[0];
    const result:WebResearchResult={provider:'TEST',retrievedAt:NOW.toISOString(),plan,evidence,candidates:[candidate],warnings:[]};const d=candidateToDemand(candidate,result);
    expect(d.soldCount).toBeNull();expect(d.activeCount).toBeNull();expect(d.comparableScope).toBe(false);expect(d.evidence).toContain('需要は未確認');expect(d.query).toContain('Canon');
  });
});
