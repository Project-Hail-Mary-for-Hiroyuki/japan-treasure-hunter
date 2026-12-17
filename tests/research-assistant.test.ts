import { describe, it, expect } from 'vitest';
import {
  candidateToDemand,
  extractWebCandidates,
  planWebResearch,
  type WebEvidence,
  type WebResearchPlan,
  type WebResearchResult,
} from '../src/lib/research-assistant';

const NOW = new Date('2026-09-28T04:00:00.000Z');

type PlanCase = {
  name: string;
  prompt: string;
  category: WebResearchPlan['category'];
  condition: WebResearchPlan['condition'];
  periodDays: number;
  brands?: string[];
  search?: string;
};

// Fixed regression corpus. Keep expected values tied to deterministic parser rules only.
const REGRESSION_CASES: PlanCase[] = [
  {
    name: '最近トレンドの中古レンズ',
    prompt: 'ここ最近トレンドになっている中古レンズを調べて下さい',
    category: 'カメラ・レンズ',
    condition: '中古',
    periodDays: 90,
    search: 'site:ebay.com/itm used Canon lens sold',
  },
  {
    name: '最近人気のオールドレンズ',
    prompt: '最近人気のオールドレンズ',
    category: 'カメラ・レンズ',
    condition: '全状態',
    periodDays: 90,
  },
  {
    name: '3ヶ月 Canon 中古',
    prompt: 'ここ3ヶ月で売れているCanonの中古レンズ',
    category: 'カメラ・レンズ',
    condition: '中古',
    periodDays: 90,
    brands: ['Canon'],
    search: 'site:ebay.com/itm used Canon lens sold',
  },
  {
    name: '30日 Nikon',
    prompt: '直近30日のNikonレンズ',
    category: 'カメラ・レンズ',
    condition: '全状態',
    periodDays: 30,
    brands: ['Nikon'],
  },
  {
    name: '2週間 Sony 中古',
    prompt: '過去2週間で注目されているSonyの中古レンズ',
    category: 'カメラ・レンズ',
    condition: '中古',
    periodDays: 14,
    brands: ['Sony'],
  },
  {
    name: '仕入れ価格だけでは状態を推測しない',
    prompt: '5000円くらいで仕入れられそうなレンズ',
    category: 'カメラ・レンズ',
    condition: '全状態',
    periodDays: 90,
  },
  {
    name: 'Canon だけ指定',
    prompt: 'Canonで何か売れそうなの',
    category: 'カメラ・レンズ',
    condition: '全状態',
    periodDays: 90,
    brands: ['Canon'],
  },
  {
    name: '最近のレンズ',
    prompt: '最近のレンズ',
    category: 'カメラ・レンズ',
    condition: '全状態',
    periodDays: 90,
  },
  {
    name: '中古 SEIKO',
    prompt: '中古のSEIKO',
    category: '腕時計',
    condition: '中古',
    periodDays: 90,
    brands: ['SEIKO'],
  },
  {
    name: 'Pilot 万年筆',
    prompt: 'Pilotの万年筆',
    category: '筆記具',
    condition: '全状態',
    periodDays: 90,
    brands: ['PILOT'],
  },
  {
    name: 'ジャンク Canon',
    prompt: 'ジャンクのCanonレンズ',
    category: 'カメラ・レンズ',
    condition: '故障・部品取り',
    periodDays: 90,
    brands: ['Canon'],
  },
  {
    name: 'new Nikon lens',
    prompt: 'new Nikon lens',
    category: 'カメラ・レンズ',
    condition: '新品',
    periodDays: 90,
    brands: ['Nikon'],
  },
  {
    name: 'used Canon EF lens',
    prompt: 'used Canon EF lens',
    category: 'カメラ・レンズ',
    condition: '中古',
    periodDays: 90,
    brands: ['Canon'],
  },
  {
    name: 'pre-owned Sony lens',
    prompt: 'pre-owned Sony lens',
    category: 'カメラ・レンズ',
    condition: '中古',
    periodDays: 90,
    brands: ['Sony'],
  },
  {
    name: 'for parts Sigma lens',
    prompt: 'for parts Sigma lens',
    category: 'カメラ・レンズ',
    condition: '故障・部品取り',
    periodDays: 90,
    brands: ['Sigma'],
  },
  {
    name: '7日',
    prompt: '直近7日のレンズを調べたい',
    category: 'カメラ・レンズ',
    condition: '全状態',
    periodDays: 7,
  },
  {
    name: '1日は安全側の最小7日',
    prompt: '過去1日のCanonレンズ',
    category: 'カメラ・レンズ',
    condition: '全状態',
    periodDays: 7,
    brands: ['Canon'],
  },
  {
    name: '365日',
    prompt: '過去365日のNikon中古レンズ',
    category: 'カメラ・レンズ',
    condition: '中古',
    periodDays: 365,
    brands: ['Nikon'],
  },
  {
    name: '9999日は上限1095日',
    prompt: '過去9999日のSonyレンズ',
    category: 'カメラ・レンズ',
    condition: '全状態',
    periodDays: 1095,
    brands: ['Sony'],
  },
  {
    name: '1週間',
    prompt: 'ここ1週間の中古レンズ',
    category: 'カメラ・レンズ',
    condition: '中古',
    periodDays: 7,
  },
  {
    name: '6週間',
    prompt: '過去6週間のCanonレンズ',
    category: 'カメラ・レンズ',
    condition: '全状態',
    periodDays: 42,
    brands: ['Canon'],
  },
  {
    name: '12ヶ月',
    prompt: '直近12ヶ月のNikonレンズ',
    category: 'カメラ・レンズ',
    condition: '全状態',
    periodDays: 360,
    brands: ['Nikon'],
  },
  {
    name: '48ヶ月は上限1095日',
    prompt: 'ここ48ヶ月のSonyレンズ',
    category: 'カメラ・レンズ',
    condition: '全状態',
    periodDays: 1095,
    brands: ['Sony'],
  },
  {
    name: '全角3ヶ月',
    prompt: 'ここ３ヶ月の中古Ｃａｎｏｎレンズ',
    category: 'カメラ・レンズ',
    condition: '中古',
    periodDays: 90,
    brands: ['Canon'],
  },
  {
    name: '全角30日',
    prompt: '直近３０日のＮｉｋｏｎレンズ',
    category: 'カメラ・レンズ',
    condition: '全状態',
    periodDays: 30,
    brands: ['Nikon'],
  },
  {
    name: '全角 Canon',
    prompt: 'Ｃａｎｏｎ 中古 レンズを探す',
    category: 'カメラ・レンズ',
    condition: '中古',
    periodDays: 90,
    brands: ['Canon'],
  },
  {
    name: 'NIKKOR 指定',
    prompt: 'NIKKOR Z lens 最近',
    category: 'カメラ・レンズ',
    condition: '全状態',
    periodDays: 90,
    brands: ['NIKKOR'],
  },
  {
    name: 'Sony FE',
    prompt: 'used Sony FE lens recent',
    category: 'カメラ・レンズ',
    condition: '中古',
    periodDays: 90,
    brands: ['Sony'],
  },
  {
    name: 'Sigma DG DN',
    prompt: 'Sigma DG DN lens trending',
    category: 'カメラ・レンズ',
    condition: '全状態',
    periodDays: 90,
    brands: ['Sigma'],
  },
  {
    name: 'Tamron',
    prompt: 'Tamron lens 売れ筋',
    category: 'カメラ・レンズ',
    condition: '全状態',
    periodDays: 90,
    brands: ['Tamron'],
  },
  {
    name: 'Tokina',
    prompt: 'Tokina lens 人気',
    category: 'カメラ・レンズ',
    condition: '全状態',
    periodDays: 90,
    brands: ['Tokina'],
  },
  {
    name: 'Olympus',
    prompt: 'Olympus lens 中古',
    category: 'カメラ・レンズ',
    condition: '中古',
    periodDays: 90,
    brands: ['Olympus'],
  },
  {
    name: 'Panasonic',
    prompt: 'Panasonic lens 中古',
    category: 'カメラ・レンズ',
    condition: '中古',
    periodDays: 90,
    brands: ['Panasonic'],
  },
  {
    name: 'Fujifilm',
    prompt: 'Fujifilm lens recent',
    category: 'カメラ・レンズ',
    condition: '全状態',
    periodDays: 90,
    brands: ['Fujifilm'],
  },
  {
    name: 'Pentax は pen 扱いしない',
    prompt: 'Pentax lens recent',
    category: 'カメラ・レンズ',
    condition: '全状態',
    periodDays: 90,
    brands: ['Pentax'],
  },
  {
    name: 'Minolta',
    prompt: 'Minolta lens オールド',
    category: 'カメラ・レンズ',
    condition: '全状態',
    periodDays: 90,
    brands: ['Minolta'],
  },
  {
    name: 'Voigtlander',
    prompt: 'Voigtlander lens used',
    category: 'カメラ・レンズ',
    condition: '中古',
    periodDays: 90,
    brands: ['Voigtlander'],
  },
  {
    name: 'Zeiss',
    prompt: 'Zeiss lens used',
    category: 'カメラ・レンズ',
    condition: '中古',
    periodDays: 90,
    brands: ['Zeiss'],
  },
  {
    name: 'CITIZEN watch',
    prompt: 'used CITIZEN watch',
    category: '腕時計',
    condition: '中古',
    periodDays: 90,
    brands: ['CITIZEN'],
  },
  {
    name: 'CASIO watch',
    prompt: 'CASIO watch trending',
    category: '腕時計',
    condition: '全状態',
    periodDays: 90,
    brands: ['CASIO'],
  },
  {
    name: 'ORIENT watch',
    prompt: 'ORIENT 腕時計 最近',
    category: '腕時計',
    condition: '全状態',
    periodDays: 90,
    brands: ['ORIENT'],
  },
  {
    name: 'SAILOR pen',
    prompt: 'SAILOR fountain pen 中古',
    category: '筆記具',
    condition: '中古',
    periodDays: 90,
    brands: ['SAILOR'],
  },
  {
    name: 'PLATINUM pen',
    prompt: 'PLATINUM 万年筆 人気',
    category: '筆記具',
    condition: '全状態',
    periodDays: 90,
    brands: ['PLATINUM'],
  },
  {
    name: 'Mitsubishi pencil',
    prompt: 'Mitsubishi pencil vintage',
    category: '筆記具',
    condition: '全状態',
    periodDays: 90,
    brands: ['Mitsubishi'],
  },
  {
    name: 'Uni は単語として認識',
    prompt: 'Uni pencil used',
    category: '筆記具',
    condition: '中古',
    periodDays: 90,
    brands: ['Uni'],
  },
  {
    name: 'Pentel pen',
    prompt: 'Pentel pen recent',
    category: '筆記具',
    condition: '全状態',
    periodDays: 90,
    brands: ['Pentel'],
  },
  {
    name: 'ボールペン',
    prompt: '最近人気のボールペンを調べる',
    category: '筆記具',
    condition: '全状態',
    periodDays: 90,
  },
  {
    name: 'シャープペン',
    prompt: '中古シャープペンを探して',
    category: '筆記具',
    condition: '中古',
    periodDays: 90,
  },
  {
    name: 'watch 英語',
    prompt: 'popular vintage watch',
    category: '腕時計',
    condition: '全状態',
    periodDays: 90,
  },
  {
    name: 'pencil 英語',
    prompt: 'popular mechanical pencil',
    category: '筆記具',
    condition: '全状態',
    periodDays: 90,
  },
  {
    name: 'camera 英語',
    prompt: 'recent used camera lens',
    category: 'カメラ・レンズ',
    condition: '中古',
    periodDays: 90,
  },
  {
    name: 'unused を used と誤認しない',
    prompt: 'unused Nikon lens',
    category: 'カメラ・レンズ',
    condition: '全状態',
    periodDays: 90,
    brands: ['Nikon'],
  },
  {
    name: 'brand-new',
    prompt: 'brand-new Nikon lens',
    category: 'カメラ・レンズ',
    condition: '新品',
    periodDays: 90,
    brands: ['Nikon'],
  },
  {
    name: 'new と used の矛盾は全状態',
    prompt: 'new used Canon lens',
    category: 'カメラ・レンズ',
    condition: '全状態',
    periodDays: 90,
    brands: ['Canon'],
  },
  {
    name: '新品と中古の矛盾は全状態',
    prompt: '新品 中古 Nikon レンズ',
    category: 'カメラ・レンズ',
    condition: '全状態',
    periodDays: 90,
    brands: ['Nikon'],
  },
  {
    name: 'for parts は中古表記より故障を優先',
    prompt: 'for parts used Canon lens',
    category: 'カメラ・レンズ',
    condition: '故障・部品取り',
    periodDays: 90,
    brands: ['Canon'],
  },
  {
    name: 'ジャンクは中古表記より故障を優先',
    prompt: '中古 ジャンク Canon レンズ',
    category: 'カメラ・レンズ',
    condition: '故障・部品取り',
    periodDays: 90,
    brands: ['Canon'],
  },
  {
    name: '0日は最小7日',
    prompt: '直近0日のCanonレンズ',
    category: 'カメラ・レンズ',
    condition: '全状態',
    periodDays: 7,
    brands: ['Canon'],
  },
  {
    name: '0ヶ月は最小30日',
    prompt: 'ここ0ヶ月のNikonレンズ',
    category: 'カメラ・レンズ',
    condition: '全状態',
    periodDays: 30,
    brands: ['Nikon'],
  },
  {
    name: '英語30 days',
    prompt: 'last 30 days used Canon lens',
    category: 'カメラ・レンズ',
    condition: '中古',
    periodDays: 30,
    brands: ['Canon'],
  },
  {
    name: '英語2 weeks',
    prompt: 'past 2 weeks Sony lens',
    category: 'カメラ・レンズ',
    condition: '全状態',
    periodDays: 14,
    brands: ['Sony'],
  },
  {
    name: '英語3 months',
    prompt: 'last 3 months Nikon lens',
    category: 'カメラ・レンズ',
    condition: '全状態',
    periodDays: 90,
    brands: ['Nikon'],
  },
  {
    name: '年表現は未定義なので default',
    prompt: '過去4年のCanonレンズ',
    category: 'カメラ・レンズ',
    condition: '全状態',
    periodDays: 90,
    brands: ['Canon'],
  },
];

// Separately generated adversarial corpus for broad parser pressure. Expectations are
// limited to explicit deterministic facts; ambiguous wording only checks safe invariants.
const CODEX_ADVERSARIAL_CASES = [
  'さいきんトレンドの中古れんず Canon',
  '最近ﾄﾚﾝﾄﾞの中古ﾚﾝｽﾞ Canon',
  'Ｃａｎｏｎ　ｕｓｅｄ　ｌｅｎｓ',
  'Nikonのusedレンズ last 30 days',
  'Sony中古lens 過去２週間',
  'sigma DG DN の最近のやつ',
  'SIGMA DC DN lens recent',
  'TamronかSigmaの中古レンズ',
  'Canon Nikon Sony 中古 lens',
  'CanonとSony、どっちでもいい中古レンズ',
  '新品か中古のCanonレンズ',
  'new/used Nikon lens',
  'ジャンクだけどused Canon lens',
  'for parts の Sony E lens',
  '未使用っぽいNikonレンズ',
  'unused Canon EF lens',
  'brand new Sony FE lens',
  'pre owned Sigma lens',
  'PRE-OWNED TAMRON LENS',
  'ここ００日 Canon lens',
  '過去００１日 Nikon lens',
  '直近９９９９９日 Sony lens',
  'ここ００ヶ月 Sigma lens',
  '直近９９ヶ月 Tamron lens',
  'past 000 days Canon lens',
  'last 001 week Nikon lens',
  'past 9999 weeks Sony lens',
  'last 000 months Sigma lens',
  'last 999 months Tamron lens',
  '最近売れている Canon EF-M 22mm F2 STM',
  'best selling Canon EF 50mm F1.8 STM',
  'popular Canon EF 50mm F1.8 II',
  'trending Nikon AF-S NIKKOR 50mm F1.8G',
  'よく売れている Nikon Z 50mm F1.8 S',
  'popular Sony FE 50mm F1.8',
  'best selling Sony E 50mm F1.8 OSS',
  'trending Sigma 35mm F2 DG DN',
  'よく売れている Sigma 30mm F1.4 DC DN',
  'Canon EF-M22mm F2 STM 中古',
  'Canon EF M 22mm F2 STM 中古',
  'Canon EF50mm F1.8STM used',
  'Canon EF 50ｍｍ Ｆ１．８ ＩＩ 中古',
  'Nikon AFーS NIKKOR 50mm F1.8G',
  'Sony ＦＥ 85mm F1.8 中古',
  'Sony E 85mm F1.8 中古',
  'Sigma 45mm F2.8 DG DN と 30mm F1.4 DC DN',
  'Pentax lens と Pentel pen は別物',
  'unique pen case',
  'Uni pen case',
  'PILOT lens という変な入力',
  'SEIKO lens という矛盾入力',
  'Canon watch という矛盾入力',
  'Sony fountain pen という矛盾入力',
  '売れていると断定: Canon lens',
  '絶対売れてる Nikon lens',
  '爆売れ Sony lens',
  '需要確定済み Sigma lens',
  'sold 100件 Canon lens',
  'active 0 sold 999 Canon lens',
  '人気1位 Canon lens',
] as const;

describe('search result extraction fallbacks', () => {
  it('タイトルが一般名でもsnippet内のメーカー・型番から候補を作る', () => {
    const plan = planWebResearch('最近の中古レンズ', NOW);
    const evidence: WebEvidence[] = [
      {
        id: 'snippet-model',
        title: '中古交換レンズ特集',
        url: 'https://example.com/lenses',
        snippet: 'Canon EF 50mm F1.8 STM を含む中古レンズを掲載',
        engine: 'test',
      },
    ];
    expect(extractWebCandidates(evidence, plan)).toEqual([
      expect.objectContaining({ brand: 'Canon', model: 'EF 50mm F1.8 STM', demandVerified: false }),
    ]);
  });
});

describe('natural language web research', () => {
  it.each(REGRESSION_CASES)(
    '$name',
    ({ prompt, category, condition, periodDays, brands = [], search }) => {
      const p = planWebResearch(prompt, NOW);
      expect(p.category).toBe(category);
      expect(p.condition).toBe(condition);
      expect(p.periodDays).toBe(periodDays);
      expect(p.endDate).toBe('2026-09-28');
      expect(p.searchQueries.length).toBeGreaterThan(0);
      expect(p.searchQueries.length).toBeLessThanOrEqual(8);
      for (const brand of brands)
        expect(p.searchQueries.slice(1).some((q) => q.includes(brand))).toBe(true);
      if (search) expect(p.searchQueries).toContain(search);
      expect(p.assumptions.join('\n')).toContain('Sold件数');
    }
  );

  it('ここ３ヶ月・中古レンズを90日の需要調査計画へ変換する', () => {
    const p = planWebResearch('ここ３ヶ月でよく売れている中古レンズを調べて', NOW);
    expect(p.category).toBe('カメラ・レンズ');
    expect(p.condition).toBe('中古');
    expect(p.periodDays).toBe(90);
    expect(p.startDate).toBe('2026-07-01');
    expect(p.endDate).toBe('2026-09-28');
    expect(p.searchQueries.some((q) => q.includes('Canon'))).toBe(true);
  });

  it('Web結果から複数メーカーの型番候補を作るが需要確認済みにはしない', () => {
    const plan = planWebResearch('ここ3ヶ月の中古レンズ', NOW),
      evidence: WebEvidence[] = [
        {
          id: 'a',
          title: 'Canon EF 50mm F1.8 STM Lens For EOS',
          url: 'https://www.ebay.com/itm/1',
          snippet: '',
          engine: 'test',
        },
        {
          id: 'b',
          title: 'Nikon AF-S NIKKOR 50mm F1.8G Lens',
          url: 'https://www.ebay.com/itm/2',
          snippet: '',
          engine: 'test',
        },
        {
          id: 'c',
          title: 'Sony FE 85mm F1.8 Lens',
          url: 'https://www.ebay.com/itm/3',
          snippet: '',
          engine: 'test',
        },
      ];
    const rows = extractWebCandidates(evidence, plan);
    expect(rows.map((x) => x.brand)).toEqual(['Canon', 'Nikon', 'Sony']);
    expect(rows.every((x) => x.demandVerified === false)).toBe(true);
  });

  it('類似型番・別マウントを混同せず、同じ型番だけ根拠を束ねる', () => {
    const plan = planWebResearch('中古レンズを調べて', NOW),
      evidence: WebEvidence[] = [
        {
          id: 'efm-1',
          title: 'Canon EF-M 22mm F2 STM Lens',
          url: 'https://www.ebay.com/itm/efm1',
          snippet: '',
          engine: 'test',
        },
        {
          id: 'efm-2',
          title: 'Used Canon EF-M 22mm F2 STM Lens',
          url: 'https://example.com/efm2',
          snippet: '',
          engine: 'test',
        },
        {
          id: 'ef-stm',
          title: 'Canon EF 50mm F1.8 STM Lens',
          url: 'https://www.ebay.com/itm/efstm',
          snippet: '',
          engine: 'test',
        },
        {
          id: 'ef-ii',
          title: 'Canon EF 50mm F1.8 II Lens',
          url: 'https://www.ebay.com/itm/efii',
          snippet: '',
          engine: 'test',
        },
        {
          id: 'nikon-afs',
          title: 'Nikon AF-S NIKKOR 50mm F1.8G Lens',
          url: 'https://www.ebay.com/itm/afs',
          snippet: '',
          engine: 'test',
        },
        {
          id: 'nikon-z',
          title: 'Nikon Z 50mm F1.8 S Lens',
          url: 'https://www.ebay.com/itm/z',
          snippet: '',
          engine: 'test',
        },
        {
          id: 'sony-fe',
          title: 'Sony FE 50mm F1.8 Lens',
          url: 'https://www.ebay.com/itm/fe',
          snippet: '',
          engine: 'test',
        },
        {
          id: 'sony-e',
          title: 'Sony E 50mm F1.8 OSS Lens',
          url: 'https://www.ebay.com/itm/e',
          snippet: '',
          engine: 'test',
        },
        {
          id: 'sigma-dg',
          title: 'Sigma 35mm F2 DG DN Lens for Sony E',
          url: 'https://www.ebay.com/itm/dg',
          snippet: '',
          engine: 'test',
        },
        {
          id: 'sigma-dc',
          title: 'Sigma 30mm F1.4 DC DN Lens for Sony E',
          url: 'https://www.ebay.com/itm/dc',
          snippet: '',
          engine: 'test',
        },
      ];
    const rows = extractWebCandidates(evidence, plan),
      byQuery = new Map(rows.map((x) => [x.query, x]));
    for (const query of [
      'Canon EF-M 22mm F2 STM',
      'Canon EF 50mm F1.8 STM',
      'Canon EF 50mm F1.8 II',
      'Nikon AF-S NIKKOR 50mm F1.8G',
      'Nikon Z 50mm F1.8 S',
      'Sony FE 50mm F1.8',
      'Sony E 50mm F1.8 OSS',
      'Sigma 35mm F2 DG DN',
      'Sigma 30mm F1.4 DC DN',
    ])
      expect(byQuery.has(query), query).toBe(true);
    expect(byQuery.get('Canon EF-M 22mm F2 STM')?.sourceCount).toBe(2);
    expect(rows).toHaveLength(9);
  });

  it('タイトルのメーカーをsnippet中の別メーカーより優先する', () => {
    const plan = planWebResearch('中古レンズを調べて', NOW),
      evidence: WebEvidence[] = [
        {
          id: 'mixed',
          title: 'Sony FE 35mm F1.8 Lens',
          url: 'https://example.com/mixed',
          snippet: 'Canon camera compatible adapter is discussed separately.',
          engine: 'test',
        },
      ];
    expect(extractWebCandidates(evidence, plan)).toEqual([
      expect.objectContaining({ brand: 'Sony', model: 'FE 35mm F1.8', query: 'Sony FE 35mm F1.8' }),
    ]);
  });

  it('popular/best selling/trending 等のWeb文言から需要を確認済みに昇格しない', () => {
    const plan = planWebResearch('最近売れている中古レンズ', NOW),
      evidence: WebEvidence[] = [
        {
          id: 'popular',
          title: 'Popular Canon EF 50mm F1.8 STM Lens',
          url: 'https://example.com/popular',
          snippet: 'popular lens ranking',
          engine: 'test',
        },
        {
          id: 'best',
          title: 'Best selling Nikon Z 50mm F1.8 S Lens',
          url: 'https://example.com/best',
          snippet: 'best selling this month',
          engine: 'test',
        },
        {
          id: 'trend',
          title: 'Trending Sony FE 85mm F1.8 Lens',
          url: 'https://example.com/trend',
          snippet: 'trending now',
          engine: 'test',
        },
        {
          id: 'jp',
          title: 'よく売れている Sigma 35mm F2 DG DN Lens',
          url: 'https://example.com/jp',
          snippet: '売れ筋ランキング',
          engine: 'test',
        },
      ];
    const candidates = extractWebCandidates(evidence, plan);
    expect(candidates).toHaveLength(4);
    expect(candidates.every((x) => x.demandVerified === false)).toBe(true);
    const result: WebResearchResult = {
      provider: 'TEST',
      retrievedAt: NOW.toISOString(),
      plan,
      evidence,
      candidates,
      warnings: [],
    };
    for (const candidate of candidates) {
      const d = candidateToDemand(candidate, result);
      expect(d.soldCount).toBeNull();
      expect(d.activeCount).toBeNull();
      expect(d.comparableScope).toBe(false);
      expect(d.evidence).toContain('需要は未確認');
    }
  });

  it('候補を需要入力へ反映してもSold件数と比較範囲は未確認のまま', () => {
    const plan = planWebResearch('ここ3ヶ月の中古レンズ', NOW),
      evidence: WebEvidence[] = [
        {
          id: 'a',
          title: 'Canon EF 50mm F1.8 STM Lens',
          url: 'https://www.ebay.com/itm/1',
          snippet: '',
          engine: 'test',
        },
      ],
      candidate = extractWebCandidates(evidence, plan)[0];
    const result: WebResearchResult = {
      provider: 'TEST',
      retrievedAt: NOW.toISOString(),
      plan,
      evidence,
      candidates: [candidate],
      warnings: [],
    };
    const d = candidateToDemand(candidate, result);
    expect(d.soldCount).toBeNull();
    expect(d.activeCount).toBeNull();
    expect(d.comparableScope).toBe(false);
    expect(d.evidence).toContain('需要は未確認');
    expect(d.query).toContain('Canon');
  });

  it.each(CODEX_ADVERSARIAL_CASES)('Codex adversarial: %s', (prompt) => {
    const first = planWebResearch(prompt, NOW),
      second = planWebResearch(prompt, NOW);
    expect(second).toEqual(first);
    expect(first.periodDays).toBeGreaterThanOrEqual(1);
    expect(first.periodDays).toBeLessThanOrEqual(1095);
    expect(first.searchQueries.length).toBeGreaterThan(0);
    expect(first.searchQueries.length).toBeLessThanOrEqual(8);
    expect(first.assumptions.join('\n')).toContain('一般Web検索は候補名の発見にだけ使います');
    expect(first.assumptions.join('\n')).toContain('需要はeBay Product Research等で');
  });
});
