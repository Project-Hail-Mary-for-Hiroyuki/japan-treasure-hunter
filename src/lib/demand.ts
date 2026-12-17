import { z } from 'zod';

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(
    (v) => Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v,
    '有効な日付を入力してください'
  );
const text = (max: number) => z.string().trim().max(max);
const sourceUrl = z.union([
  z.literal(''),
  z.url().refine((v) => {
    const u = new URL(v);
    return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password;
  }, 'http/httpsの出典を入力してください'),
]);
const count = z.number().int().min(0).max(10000000).nullable();
export const demandInput = z
  .object({
    category: z.enum(['腕時計', '筆記具', 'カメラ・レンズ']),
    query: text(300).min(1),
    brand: text(100),
    model: text(100),
    condition: z.enum(['全状態', '新品', '中古', '故障・部品取り']),
    scope: text(1000).min(1, '市場・発送先・出品国・除外条件を記録してください'),
    startDate: day,
    endDate: day,
    observedDate: day,
    soldCount: count,
    soldUnit: z.enum(['成約出品数', '販売個数']),
    activeCount: count,
    medianUsd: z.union([z.literal(''), z.string().regex(/^\d{1,9}(\.\d{1,4})?$/)]),
    soldUrl: sourceUrl,
    activeUrl: sourceUrl,
    evidence: text(10000).min(1, '元画面の集計や確認内容を記録してください'),
    comparableScope: z.boolean(),
  })
  .strict()
  .superRefine((v, c) => {
    if (v.endDate < v.startDate)
      c.addIssue({
        code: 'custom',
        path: ['endDate'],
        message: '終了日は開始日以降にしてください',
      });
    if (v.endDate > v.observedDate)
      c.addIssue({
        code: 'custom',
        path: ['endDate'],
        message: '販売期間は確認日以前にしてください',
      });
    if (periodDays(v) > 1095)
      c.addIssue({
        code: 'custom',
        path: ['startDate'],
        message: '調査期間は1095日以内にしてください',
      });
    if ((v.soldCount !== null || v.medianUsd) && !v.soldUrl)
      c.addIssue({ code: 'custom', path: ['soldUrl'], message: '販売集計の出典URLが必要です' });
    if (v.activeCount !== null && !v.activeUrl)
      c.addIssue({ code: 'custom', path: ['activeUrl'], message: '現在出品数の出典URLが必要です' });
    if (v.medianUsd && (v.soldCount === null || v.soldCount === 0))
      c.addIssue({
        code: 'custom',
        path: ['medianUsd'],
        message: '販売件数が不明・0件のとき中央値は保存できません',
      });
  });
export const demandBatchInput = z.object({ items: z.array(demandInput).min(1).max(25) }).strict();
export const demandObservation = demandInput.safeExtend({
  id: z.uuid(),
  createdAt: z.iso.datetime(),
});
export type DemandInput = z.infer<typeof demandInput>;
export type DemandObservation = z.infer<typeof demandObservation>;
export const periodDays = (v: { startDate: string; endDate: string }) =>
  Math.round((Date.parse(v.endDate) - Date.parse(v.startDate)) / 86400000) + 1;
export const demandKey = (v: DemandInput) =>
  JSON.stringify(
    [v.category, v.query, v.brand, v.model, v.condition, v.scope, v.soldUnit].map((x) =>
      x.normalize('NFKC').trim().toUpperCase()
    )
  );
export function demandAssessment(v: DemandInput, now = new Date()) {
  const days = periodDays(v),
    today = now.toISOString().slice(0, 10);
  const stale =
    Date.parse(today) - Date.parse(v.observedDate) > 7 * 86400000 ||
    Date.parse(today) - Date.parse(v.endDate) > 7 * 86400000;
  const monthly = v.soldCount === null ? null : (v.soldCount / days) * 30;
  // Units matter: quantity sold cannot be divided by listing counts as though identical.
  const ratio =
    v.soldUnit === '成約出品数' && v.activeCount !== null && v.activeCount > 0 && monthly !== null
      ? monthly / v.activeCount
      : null;
  let label = 'データ不足',
    priority = 4,
    reason = '販売件数・現在出品数と、同じ範囲を調べた確認が必要です。';
  if (stale || v.observedDate > today) {
    label = '再調査';
    reason = '販売期間の終わり、または確認日から7日超です。新しい観測を追加してください。';
  } else if (!v.comparableScope || v.soldCount === null || v.activeCount === null) {
    /* Keep unknown separate from zero. */
  } else if (v.soldCount === 0) {
    label = '需要不足か希少か未判定';
    priority = 3;
    reason =
      v.activeCount === 0
        ? '観測した範囲では売却も出品も0件です。希少性は証明できません。'
        : '売却は0件です。検索漏れ・時期・条件の影響も確認してください。';
  } else if (v.soldUnit === '販売個数') {
    label = '売却あり・単位に注意';
    priority = 2;
    reason = '販売個数と現在の出品数は単位が異なり、競合比は計算しません。';
  } else if (v.soldCount < 3) {
    label = '売却あり・少数標本';
    priority = 2;
    reason = '1〜2件の販売から継続需要は判断できません。調査期間や対象条件を見直してください。';
  } else if (v.activeCount === 0) {
    label = '売却あり・供給を再確認';
    priority = 1;
    reason =
      '売却を観測しましたが現在出品は0件です。無限大の需要比にせず、検索条件・在庫を再確認します。';
  } else if (monthly! >= 5 && ratio! >= 0.5) {
    label = '国内調査を優先（暫定）';
    priority = 0;
    reason =
      '30日換算で5件以上、販売頻度／現在出品数が0.5以上。国内価格と個体条件を調べる入口です。';
  } else {
    label = '売却あり・競合や頻度を確認';
    priority = 2;
    reason = '売却はありますが暫定の優先条件には届きません。利益不足や需要なしとは判定しません。';
  }
  return { days, monthly, ratio, label, priority, reason, stale };
}
/** Latest observation per identical search scope; overlapping periods are never summed. */
export function demandRows(observations: DemandObservation[], now = new Date()) {
  const groups = new Map<string, DemandObservation[]>();
  for (const v of observations) {
    const k = demandKey(v);
    groups.set(k, [...(groups.get(k) ?? []), v]);
  }
  return [...groups]
    .map(([key, history]) => {
      history.sort(
        (a, b) =>
          b.observedDate.localeCompare(a.observedDate) ||
          b.createdAt.localeCompare(a.createdAt) ||
          b.id.localeCompare(a.id)
      );
      return {
        key,
        observation: history[0],
        history,
        assessment: demandAssessment(history[0], now),
      };
    })
    .sort(
      (a, b) =>
        a.assessment.priority - b.assessment.priority ||
        (b.assessment.monthly ?? -1) - (a.assessment.monthly ?? -1) ||
        a.key.localeCompare(b.key)
    );
}
