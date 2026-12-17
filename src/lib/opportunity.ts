import type { Dataset } from './model';
import { demandRows } from './demand';
import { discover, marketLibrary } from './discovery';
import { normalizeModel } from './domain';

export type OpportunityStage =
  | '価格差候補を確認'
  | '国内候補を探す'
  | '実売相場を補う'
  | '需要を再確認'
  | '需要不足か希少か未判定';
export type DemandOpportunity = {
  observationId: string;
  key: string;
  brand: string;
  model: string;
  query: string;
  stage: OpportunityStage;
  demandLabel: string;
  monthly: number | null;
  activeCount: number | null;
  ratio: number | null;
  marketEntryId: string | null;
  marketKind: 'market' | 'product' | null;
  soldSamples: number;
  median: number | null;
  domesticCount: number;
  provisionalCount: number;
  bestProfit: number | null;
};

const norm = (v: string) => normalizeModel(v);
const same = (a: string, b: string) => norm(a) === norm(b);
export function demandOpportunities(data: Dataset, now = new Date()): DemandOpportunity[] {
  const library = marketLibrary(data, now),
    discovery = discover(data, now),
    latest = demandRows(data.demandObservations ?? [], now);
  const rank: Record<OpportunityStage, number> = {
    価格差候補を確認: 0,
    国内候補を探す: 1,
    実売相場を補う: 2,
    需要を再確認: 3,
    需要不足か希少か未判定: 4,
  };
  return latest
    .filter(({ observation: v }) => !!v.brand && !!v.model)
    .map(({ key, observation: v, assessment: a }) => {
      const markets = library
        .filter((e) => same(e.product.brand, v.brand) && same(e.product.model, v.model))
        .sort((x, y) => y.stats.count - x.stats.count);
      const market = markets[0] ?? null;
      const domestic = data.research.filter(
        (r) =>
          !r.productId && r.stage !== '見送り' && same(r.brand, v.brand) && same(r.model, v.model)
      );
      const ids = new Set(domestic.map((r) => r.id)),
        matches = discovery.filter((r) => ids.has(r.row.id)),
        provisional = matches.filter((r) => r.status === '価格差候補（仮）');
      let stage: OpportunityStage;
      if (v.soldCount === 0) stage = '需要不足か希少か未判定';
      else if (!v.comparableScope || v.soldCount === null) stage = '需要を再確認';
      else if (!market || !market.identified || market.stats.count < 3) stage = '実売相場を補う';
      else if (!domestic.length) stage = '国内候補を探す';
      else stage = provisional.length ? '価格差候補を確認' : '国内候補を探す';
      return {
        observationId: v.id,
        key,
        brand: v.brand,
        model: v.model,
        query: v.query,
        stage,
        demandLabel: a.label,
        monthly: a.monthly,
        activeCount: v.activeCount,
        ratio: a.ratio,
        marketEntryId: market?.id ?? null,
        marketKind: market?.kind ?? null,
        soldSamples: market?.stats.count ?? 0,
        median: market?.stats.median ?? null,
        domesticCount: domestic.length,
        provisionalCount: provisional.length,
        bestProfit: provisional.length
          ? Math.max(...provisional.map((x) => x.calc?.net ?? -Infinity))
          : null,
      };
    })
    .sort(
      (a, b) =>
        rank[a.stage] - rank[b.stage] ||
        b.provisionalCount - a.provisionalCount ||
        (b.monthly ?? -1) - (a.monthly ?? -1) ||
        a.key.localeCompare(b.key)
    );
}
