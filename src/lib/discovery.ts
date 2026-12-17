import {
  emptyProduct,
  type Dataset,
  type MarketProfile,
  type Product,
  type ResearchCandidate,
} from './model';
import { incompleteIdentity, marketStats, normalizeModel, profit } from './domain';
import { dayDiff, localDateString } from './safe';
import { modelHints } from './sold-import';

/** Comparison template only: never persisted as stock or an acquisition candidate. */
export function marketProduct(p: MarketProfile): Product {
  return {
    ...emptyProduct,
    ...p,
    name: [p.brand, p.model].join(' '),
    price: '0',
    domesticShipping: '0',
    purchaseFee: '0',
    status: '未調査',
    identity: '確認済み',
    identityEvidence: '相場の比較条件。個体の同定承認ではありません',
  };
}
export type LibraryEntry = {
  id: string;
  kind: 'market' | 'product';
  product: Product;
  stats: ReturnType<typeof marketStats>;
  identified: boolean;
  sourceCount: number;
};
export function marketLibrary(data: Dataset, now = new Date()): LibraryEntry[] {
  return [
    ...data.marketProfiles.map((p) => ({
      id: p.id,
      kind: 'market' as const,
      product: marketProduct(p),
      stats: marketStats(marketProduct(p), p.comparables, now),
      identified: !incompleteIdentity(p),
      sourceCount: p.comparables.length,
    })),
    ...data.products
      .filter((p) => !p.blocked)
      .map((p) => ({
        id: p.id,
        kind: 'product' as const,
        product: p,
        stats: marketStats(p, data.comparables, now),
        identified: p.identity === '確認済み' && !incompleteIdentity(p),
        sourceCount: data.comparables.filter((c) => c.productId === p.id).length,
      })),
  ];
}
const norm = (v: string) => v.normalize('NFKC').trim().toUpperCase();
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function phrase(title: string, term: string) {
  const pattern = term
    .normalize('NFKC')
    .trim()
    .split(/[\s‐‑‒–—−-]+/)
    .map(escape)
    .join('[\\s‐‑‒–—−-]*');
  return (
    !!pattern &&
    new RegExp('(?:^|[^A-Z0-9])' + pattern + '(?![A-Z0-9])', 'i').test(title.normalize('NFKC'))
  );
}
export type DiscoveryStatus =
  | '価格差候補（仮）'
  | '利益が小さい・価格待ち'
  | '費用の確認が必要'
  | '実売相場の調査待ち'
  | '比較条件を選ぶ'
  | '型番の確認が必要'
  | '条件が異なる'
  | '国内価格・送料を確認'
  | '国内価格が古い'
  | '為替を更新';
export type DiscoveryResult = {
  row: ResearchCandidate;
  references: LibraryEntry[];
  entry: LibraryEntry | null;
  status: DiscoveryStatus;
  reasons: string[];
  calc: ReturnType<typeof profit> | null;
  shippingAssumed: boolean;
};
export function discover(
  data: Dataset,
  now = new Date(),
  options: { shipping?: string; choices?: Record<string, string> } = {}
) {
  const library = marketLibrary(data, now),
    index = new Map<string, LibraryEntry[]>();
  const key = (b: string, m: string) => normalizeModel(b) + '|' + normalizeModel(m);
  for (const e of library) {
    const k = key(e.product.brand, e.product.model);
    index.set(k, [...(index.get(k) ?? []), e]);
  }
  const known = [
    ...library.map((e) => e.product),
    ...data.cameraCatalog.map((c) => ({ brand: c.brand, model: c.model })),
  ];
  return data.research
    .filter((r) => !r.productId && r.stage !== '見送り')
    .map((row) => {
      let brand = row.brand,
        model = row.model;
      const reasons: string[] = [];
      if (!brand || !model) {
        const matches = known.filter(
          (k) =>
            (!brand || normalizeModel(k.brand) === normalizeModel(brand)) &&
            (!model || normalizeModel(k.model) === normalizeModel(model)) &&
            phrase(row.name, k.model) &&
            (!!brand || phrase(row.name, k.brand))
        );
        const unique = new Map(matches.map((k) => [key(k.brand, k.model), k]));
        if (unique.size === 1) {
          const found = [...unique.values()][0];
          brand = found.brand;
          model = found.model;
          reasons.push('商品名からの型番候補。保存済みの型番は変更していません');
        }
      }
      const references = index.get(key(brand, model)) ?? [];
      const r: DiscoveryResult = {
        row,
        references,
        entry: null,
        status: '型番の確認が必要',
        reasons,
        calc: null,
        shippingAssumed: false,
      };
      const stop = (status: DiscoveryStatus, reason: string) => {
        r.status = status;
        r.reasons.push(reason);
        return r;
      };
      if (!brand || !model || incompleteIdentity({ brand, model }))
        return stop('型番の確認が必要', '同じメーカー・具体的な型番を特定してください');
      if (modelHints(row.name).some((m) => normalizeModel(m) !== normalizeModel(model)))
        return stop(
          '型番の確認が必要',
          '商品名に別型番が含まれます。誤抽出・比較表記・セットを確認してください'
        );
      if (row.bundle === true) return stop('条件が異なる', 'セット商品を単品の相場と比較しません');
      if (!references.length)
        return stop(
          '実売相場の調査待ち',
          `${brand} ${model} の海外相場が未登録です。需要がないという意味ではありません`
        );
      const suitable = references.filter(
        (e) =>
          (!row.variant || norm(row.variant) === norm(e.product.variant)) &&
          (!row.condition || row.condition === e.product.condition)
      );
      const selected = options.choices?.[row.id];
      r.entry = selected
        ? (suitable.find((e) => e.id === selected) ?? null)
        : suitable.length === 1
          ? suitable[0]
          : null;
      if (!r.entry)
        return stop(
          suitable.length ? '比較条件を選ぶ' : '条件が異なる',
          suitable.length
            ? '同型番に複数の比較条件があります。利益が高い相場を自動選択しません'
            : '登録された相場と、判明している仕様・状態が一致しません'
        );
      const { entry } = r;
      if (!entry.identified || entry.stats.count < 3 || entry.stats.q1 === null)
        return stop(
          '実売相場の調査待ち',
          `採用可能な直近90日の実売は${entry.stats.count}件。比較条件の確認と3件以上の実売が必要です。希少品か需要不足かは未判定`
        );
      const age = now.getTime() - Date.parse(row.capturedAt);
      if (!Number.isFinite(age) || age < -60000 || age > 7 * 86400000)
        return stop(
          '国内価格が古い',
          '国内候補の取得から7日超、または取得日時が不正です。元ページで在庫・価格を確認してください'
        );
      const fxAgeDays = dayDiff(localDateString(now), data.settings.fxDate);
      if (!Number.isFinite(fxAgeDays) || fxAgeDays < 0 || fxAgeDays > 7)
        return stop('為替を更新', '為替の確認日を更新してから比較してください');
      const assumed =
        options.shipping && /^\d{1,9}(\.\d{1,4})?$/.test(options.shipping)
          ? options.shipping
          : null;
      const shipping = row.domesticShipping ?? assumed;
      r.shippingAssumed = row.domesticShipping === null && assumed !== null;
      if (row.price === null || shipping === null)
        return stop('国内価格・送料を確認', '不明な国内価格・送料を0円として計算しません');
      r.calc = profit(
        { price: row.price, domesticShipping: shipping, purchaseFee: '0' },
        data.settings,
        {
          saleUsd: String(entry.stats.q1),
          buyerShippingUsd: '0',
          buyerTaxUsd: '0',
          priceEvidence: '発見用の条件付き仮計算。実売下位25%点',
        }
      );
      reasons.push('型番の照合は候補段階。参照相場と仕様・状態・付属品が同等の単品と仮定');
      if (entry.product.cameraState)
        reasons.push('保存状態の詳細も同等と仮定。個体の確認や実売の引き継ぎはしていません');
      reasons.push(
        '購入追加費用・購入者送料・購入者税は0の仮定。国際送料・梱包費・手数料は共通設定'
      );
      if (r.shippingAssumed) reasons.push(`国内送料は${shipping}円の仮定`);
      if (!data.settings.ratesConfirmed)
        return stop(
          '費用の確認が必要',
          '費用の共通設定は未確認。価格差候補としての優先表示はしません'
        );
      r.status =
        r.calc.net > 0 && r.calc.net >= Number(data.settings.targetProfit)
          ? '価格差候補（仮）'
          : '利益が小さい・価格待ち';
      return r;
    })
    .sort((a, b) => {
      const rank = (r: DiscoveryResult) =>
        r.status === '価格差候補（仮）' ? 0 : r.status === '利益が小さい・価格待ち' ? 1 : 2;
      return (
        rank(a) - rank(b) ||
        (b.calc?.net ?? -Infinity) - (a.calc?.net ?? -Infinity) ||
        b.row.capturedAt.localeCompare(a.row.capturedAt) ||
        a.row.id.localeCompare(b.row.id)
      );
    });
}
export const soldSearch = (brand: string, model: string) =>
  'https://www.ebay.com/sch/i.html?_nkw=' +
  encodeURIComponent([brand, model].filter(Boolean).join(' ')) +
  '&LH_Sold=1&LH_Complete=1';
export const domesticSearch = (query: string) =>
  'https://jp.mercari.com/search?keyword=' + encodeURIComponent(query);
export function domesticSearchLinks(query: string) {
  const q = query.trim();
  return [
    { label: 'メルカリ', url: 'https://jp.mercari.com/search?keyword=' + encodeURIComponent(q) },
    {
      label: 'Yahoo!オークション',
      url: 'https://auctions.yahoo.co.jp/search/search?p=' + encodeURIComponent(q),
    },
    {
      label: 'ハードオフ',
      url: 'https://netmall.hardoff.co.jp/search/?q=' + encodeURIComponent(q),
    },
    {
      label: '楽天市場',
      url: 'https://search.rakuten.co.jp/search/mall/' + encodeURIComponent(q) + '/',
    },
  ];
}
