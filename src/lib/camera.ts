import { z } from 'zod';
export const cameraTypes = [
  'ミラーレス',
  'デジタル一眼レフ',
  'コンパクトデジタル',
  'フィルムカメラ',
  '交換レンズ',
  'その他',
] as const;
const url = z.union([
  z.literal(''),
  z.url().refine((v) => {
    const u = new URL(v);
    return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password;
  }),
]);
export const cameraInput = z
  .object({
    brand: z.string().trim().min(1).max(100),
    model: z.string().trim().min(1).max(100),
    type: z.enum(cameraTypes),
    year: z.number().int().min(1900).max(2100).nullable(),
    aliases: z.array(z.string().trim().min(1).max(100)).max(20),
    sourceUrl: url,
    notes: z.string().max(2000),
  })
  .strict();
export const cameraSchema = cameraInput.extend({
  id: z.string().regex(/^[a-zA-Z0-9-]{1,100}$/),
  addedAt: z.iso.datetime(),
  sourceKind: z.enum(['公式資料', 'ユーザー登録']),
});
export type CameraModel = z.infer<typeof cameraSchema>;
export type CameraInput = z.infer<typeof cameraInput>;
export const cameraSeeds: CameraModel[] = [
  {
    id: 'canon-eos-m',
    brand: 'Canon',
    model: 'EOS M',
    type: 'ミラーレス',
    year: 2012,
    aliases: [],
    sourceUrl: 'https://global.canon/en/c-museum/product/dslr812.html',
    notes: '発売年。個体の製造年ではありません。',
  },
  {
    id: 'canon-eos-m2',
    brand: 'Canon',
    model: 'EOS M2',
    type: 'ミラーレス',
    year: 2013,
    aliases: [],
    sourceUrl: 'https://global.canon/ja/c-museum/history/story12.html',
    notes: '発売年。個体の製造年ではありません。',
  },
  {
    id: 'canon-eos-m10',
    brand: 'Canon',
    model: 'EOS M10',
    type: 'ミラーレス',
    year: 2015,
    aliases: [],
    sourceUrl: 'https://global.canon/ja/c-museum/product/dslr835.html',
    notes: '発売年。個体の製造年ではありません。',
  },
].map((x) => ({
  ...x,
  type: 'ミラーレス',
  addedAt: '2026-09-23T00:00:00.000Z',
  sourceKind: '公式資料',
}));
export const appearanceOptions = [
  '未確認',
  '目立つ傷なし',
  '小傷あり',
  '傷・塗装剥がれが多い',
  '破損あり',
] as const;
export const operationOptions = [
  '未確認',
  '出品者が動作確認済み',
  '自分で動作確認済み',
  '一部不具合',
  '動作しない',
] as const;
export const opticsOptions = [
  '未確認',
  '問題の記載なし',
  'カビ・曇り・傷を確認できない',
  'カビ',
  '曇り',
  '傷',
  '複数の問題',
  '対象外（ボディのみ）',
] as const;
export const kitOptions = ['未確認', 'ボディのみ', 'レンズ付き', 'レンズ単体', 'その他'] as const;
export const basisOptions = ['未確認', '写真で判断', '出品者の説明', '実物で確認'] as const;
export const accessoryOptions = [
  'バッテリー',
  '充電器',
  'キャップ',
  'ストラップ',
  '箱',
  '説明書',
] as const;
export const cameraStateSchema = z
  .object({
    appearance: z.enum(appearanceOptions),
    appearanceBasis: z.enum(basisOptions),
    operation: z.enum(operationOptions),
    optics: z.enum(opticsOptions),
    opticsBasis: z.enum(basisOptions),
    kit: z.enum(kitOptions),
    kitBasis: z.enum(basisOptions),
    accessories: z.array(z.enum(accessoryOptions)).max(6),
    accessoriesBasis: z.enum(basisOptions),
    memo: z.string().max(2000),
  })
  .strict();
export type CameraState = z.infer<typeof cameraStateSchema>;
export const emptyCameraState: CameraState = {
  appearance: '未確認',
  appearanceBasis: '未確認',
  operation: '未確認',
  optics: '未確認',
  opticsBasis: '未確認',
  kit: '未確認',
  kitBasis: '未確認',
  accessories: [],
  accessoriesBasis: '未確認',
  memo: '',
};
export function operationCondition(v: CameraState['operation']) {
  return v === '一部不具合' || v === '動作しない'
    ? '故障・部品取り'
    : v === '未確認'
      ? '中古・未確認'
      : '中古・動作確認済み';
}
export function cameraStateReason(a?: CameraState, b?: CameraState): string | null {
  if (!a && !b) return null; // Older records keep their existing comparison rules.
  if (!a || !b) return '保存状態の詳細が片方に未登録';
  for (const key of ['appearance', 'kit'] as const) {
    if (
      a[key] === '未確認' ||
      b[key] === '未確認' ||
      a[(key + 'Basis') as 'appearanceBasis' | 'kitBasis'] === '未確認' ||
      b[(key + 'Basis') as 'appearanceBasis' | 'kitBasis'] === '未確認'
    )
      return '外観・セット内容の確認が不足';
    if (a[key] !== b[key]) return '外観・セット内容が異なる';
  }
  if (a.kit === 'レンズ付き' || a.kit === 'その他') return 'セット品は初期版の単品統計から除外';
  if (a.operation === '未確認' || b.operation === '未確認') return '動作の確認が不足';
  if (
    operationCondition(a.operation) !== operationCondition(b.operation) ||
    (['一部不具合', '動作しない'].includes(a.operation) && a.operation !== b.operation)
  )
    return '動作状態が異なる';
  if (
    a.kit === 'レンズ単体' &&
    (a.optics === '未確認' ||
      b.optics === '未確認' ||
      a.optics === '対象外（ボディのみ）' ||
      b.optics === '対象外（ボディのみ）' ||
      a.opticsBasis === '未確認' ||
      b.opticsBasis === '未確認')
  )
    return '光学系の確認が不足';
  if (a.optics !== b.optics) return '光学系の状態が異なる・未確認';
  if (a.accessoriesBasis === '未確認' || b.accessoriesBasis === '未確認') return '付属品が未確認';
  if ([...a.accessories].sort().join('|') !== [...b.accessories].sort().join('|'))
    return '付属品が異なる';
  return null;
}
export function cameraStateLines(v: CameraState) {
  return [
    `外観：${v.appearance}（${v.appearanceBasis}）`,
    `動作：${v.operation}`,
    `光学系：${v.optics}（${v.opticsBasis}）`,
    `構成：${v.kit}（${v.kitBasis}）`,
    `付属品：${v.accessories.length ? v.accessories.join('・') : v.accessoriesBasis === '未確認' ? '未確認' : '選択した付属品なし'}（${v.accessoriesBasis}）`,
    v.memo,
  ].filter(Boolean);
}
export const cameraKey = (brand: string, model: string) =>
  [brand, model]
    .map((x) =>
      x
        .normalize('NFKC')
        .toUpperCase()
        .replace(/[\s‐‑‒–—−-]/g, '')
    )
    .join(':');
