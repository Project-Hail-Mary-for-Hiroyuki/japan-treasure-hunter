import type { DiscoveryResult, DiscoveryStatus } from './discovery';
import { normalizeModel } from './domain';

export type DiscoveryAction = { label: string; view: string; id: string; hint: string };

/** Navigation only: never marks identity, evidence or a purchase as approved. */
export function discoveryAction(r: DiscoveryResult): DiscoveryAction {
  const edit = (label: string, hint: string): DiscoveryAction => ({
    label,
    hint,
    view: 'research',
    id: r.row.id,
  });
  switch (r.status) {
    case '価格差候補（仮）':
      return r.row.category
        ? {
            label: '個体の詳細確認へ',
            view: 'research-detail',
            id: r.row.id,
            hint: '写真・状態・付属品と個別送料を確認します。相場資料は自動で引き継ぎません。',
          }
        : edit('カテゴリーを補足する', '詳細調査を始める前に商品のカテゴリーを選んでください。');
    case '実売相場の調査待ち':
      if (!r.entry && (!r.row.brand || !r.row.model))
        return edit(
          '型番候補を確認・保存する',
          '商品名からの候補はまだ保存されていません。メーカー・型番を確認してから相場を作ります。'
        );
      return {
        label: r.entry ? '登録済みの相場を補う' : 'この条件の相場を作る',
        view: r.entry?.kind === 'product' ? 'product' : 'markets',
        id: r.entry?.id ?? r.row.id,
        hint: '確認済みの同条件の実売を集めます。件数不足は需要不足を意味しません。',
      };
    case '為替を更新':
      return {
        label: '為替を確認・更新する',
        view: 'settings',
        id: '',
        hint: '実際のレートと確認日を更新します。',
      };
    case '費用の確認が必要':
      return {
        label: '送料・手数料を確認する',
        view: 'settings',
        id: '',
        hint: '適用条件と確認元を確認して共通設定を保存します。',
      };
    case '比較条件を選ぶ':
      return {
        label: '比較条件を選ぶ',
        view: 'select',
        id: r.row.id,
        hint: '型番・仕様・状態に合う参照条件を選んでください。',
      };
    case '型番の確認が必要':
      return edit(
        '型番を確認・補足する',
        '元ページの型番・メーカーを確認します。シリーズ名だけでは比較できません。'
      );
    case '国内価格・送料を確認':
      return edit('価格・送料を補足する', '空欄を0円とせず、国内ページの価格と送料を確かめます。');
    case '国内価格が古い':
      return edit(
        '元ページで在庫・価格を再確認',
        '補足保存だけでは取得日は更新しません。取得日の再確認登録は未対応のため、この候補の仮計算は停止したままです。'
      );
    case '条件が異なる':
      return edit('仕様・状態・セットを確認', '異なる状態やセット品は同じ相場に混ぜません。');
    case '利益が小さい・価格待ち':
      return edit(
        '価格と条件を見直す',
        '現在の仮定では目標利益に届きません。値下げや費用条件を確認します。'
      );
  }
}

export type ResearchQueueItem = {
  key: string;
  brand: string;
  model: string;
  variant: string;
  condition: string;
  candidateIds: string[];
  action: DiscoveryAction;
  soldCount: number;
  missingSales: number;
  identityNeedsReview: boolean;
};
const normalizeText = (s: string) => s.normalize('NFKC').trim().toUpperCase();

/** Prioritize reusable research by candidate count, never by claimed market demand.
 * Keep unknown states, known variants and separate reference profiles apart. */
export function discoveryResearchQueue(results: DiscoveryResult[]): ResearchQueueItem[] {
  const groups = new Map<string, ResearchQueueItem>();
  for (const r of results) {
    if (r.status !== '実売相場の調査待ち') continue;
    const brand = r.entry?.product.brand ?? r.row.brand,
      model = r.entry?.product.model ?? r.row.model;
    if (!brand || !model) continue;
    const variant = r.row.variant;
    const condition = r.row.condition ?? '未確認';
    const key = JSON.stringify([
      r.row.category,
      normalizeModel(brand),
      normalizeModel(model),
      normalizeText(variant),
      condition,
      r.entry?.kind,
      r.entry?.id,
    ]);
    const group = groups.get(key);
    if (group) {
      group.candidateIds.push(r.row.id);
      continue;
    }
    const soldCount = r.entry?.stats.count ?? 0;
    groups.set(key, {
      key,
      brand,
      model,
      variant,
      condition,
      candidateIds: [r.row.id],
      action: discoveryAction(r),
      soldCount,
      missingSales: Math.max(0, 3 - soldCount),
      identityNeedsReview: !!r.entry && !r.entry.identified,
    });
  }
  return [...groups.values()].sort(
    (a, b) => b.candidateIds.length - a.candidateIds.length || a.key.localeCompare(b.key)
  );
}

export function discoveryProgress(results: DiscoveryResult[]) {
  const counts = new Map<DiscoveryStatus, number>();
  for (const r of results) counts.set(r.status, (counts.get(r.status) ?? 0) + 1);
  const calculable = results.filter(
    (r) => r.status === '価格差候補（仮）' || r.status === '利益が小さい・価格待ち'
  ).length;
  return {
    total: results.length,
    calculable,
    percent: results.length ? Math.round((calculable / results.length) * 100) : 0,
    blockers: [...counts]
      .filter(([s]) => s !== '価格差候補（仮）' && s !== '利益が小さい・価格待ち')
      .sort((a, b) => b[1] - a[1]),
  };
}
