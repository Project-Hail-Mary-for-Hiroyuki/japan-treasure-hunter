import { cameraStateReason } from './camera';
import Decimal from 'decimal.js';
import type { Comparable, Product, Scenario, Search, Settings } from './model';
import { dayDiff, localDateString } from './safe';

const D = (v: Decimal.Value) => new Decimal(v);
const yen = (v: Decimal) => v.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
const clamp = (v: number, max: number) => Math.min(max, Math.max(0, v));
export function normalizeModel(value: string) {
  return value
    .normalize('NFKC')
    .toUpperCase()
    .replace(/[\s‐‑‒–—−-]/g, '');
}
const norm = (v: string) => v.normalize('NFKC').trim().toUpperCase();
export function effectiveSettings(s: Settings, v: Scenario): Settings {
  return v.shippingQuote
    ? {
        ...s,
        internationalShipping: v.shippingQuote.costYen,
        packaging: v.shippingQuote.packagingYen,
      }
    : s;
}
export function incompleteIdentity(p: Pick<Product, 'model' | 'brand'>) {
  const model = normalizeModel(p.model);
  return (
    !model ||
    model === '7223' ||
    (norm(p.brand) === 'SAILOR' && ['1911', 'SAILOR1911'].includes(model))
  );
}
export function exclusionReason(p: Product, c: Comparable): string | null {
  if (c.kind !== 'sold') return c.kind === 'active' ? '現在の希望価格' : '終了・未成約';
  if (c.match !== '同一・人間確認済み') return '同一商品として未確認';
  if (incompleteIdentity(p)) return 'シリーズ名だけでは同一商品を特定できません';
  if (!p.model || !c.model || normalizeModel(p.model) !== normalizeModel(c.model))
    return '型番が不一致または不足';
  if (!p.brand || norm(p.brand) !== norm(c.brand)) return 'メーカーが不一致または不足';
  if (norm(p.variant) !== norm(c.variant)) return '仕様・バリエーションが不一致';
  const stateReason = cameraStateReason(p.cameraState, c.cameraState);
  if (stateReason) return stateReason;
  if (c.bundle) return 'セット商品';
  if (p.condition !== c.condition) return '商品状態が異なる';
  if (!c.priceConfirmed) return '実際の成約価格が未確認';
  if (c.currency !== 'USD') return '初期版の統計対象通貨はUSD';
  if (!c.soldDate) return '販売日が不明';
  return null;
}
export function quantile(values: number[], q: number) {
  if (!values.length) return null;
  const a = [...values].sort((a, b) => a - b),
    pos = (a.length - 1) * q,
    lo = Math.floor(pos);
  return D(a[lo])
    .plus(
      D(a[Math.min(lo + 1, a.length - 1)])
        .minus(a[lo])
        .times(pos - lo)
    )
    .toNumber();
}
export function marketStats(p: Product, comparables: Comparable[], now = new Date()) {
  const today = localDateString(now);
  const rows = comparables
    .filter((c) => c.productId === p.id)
    .map((c) => {
      let reason = exclusionReason(p, c);
      const age = dayDiff(today, c.soldDate);
      if (!reason && (!Number.isFinite(age) || age < 0 || age > 90))
        reason = '直近90日の対象期間外';
      return { item: c, reason };
    });
  const eligible = rows.filter((c) => !c.reason).map((c) => c.item);
  const values = eligible.map((c) => Number(c.price));
  const totals = eligible
    .filter((c) => c.shipping !== null)
    .map((c) => D(c.price).plus(c.shipping!).toNumber());
  const q1 = quantile(values, 0.25),
    q3 = quantile(values, 0.75);
  const outliers =
    values.length >= 4
      ? eligible
          .filter(
            (c) =>
              Number(c.price) < q1! - 1.5 * (q3! - q1!) || Number(c.price) > q3! + 1.5 * (q3! - q1!)
          )
          .map((c) => c.id)
      : [];
  return {
    rows,
    count: values.length,
    median: quantile(values, 0.5),
    mean: values.length
      ? D(values.reduce((a, b) => a.plus(b), D(0)))
          .div(values.length)
          .toNumber()
      : null,
    q1,
    q3,
    min: values.length ? Math.min(...values) : null,
    max: values.length ? Math.max(...values) : null,
    totalMedian: quantile(totals, 0.5),
    knownShippingCount: totals.length,
    outliers,
    latest:
      eligible
        .map((c) => c.soldDate)
        .sort()
        .at(-1) ?? null,
  };
}

export function nextResearchStep(p: Product, comparables: Comparable[], now = new Date()) {
  const sold = marketStats(p, comparables, now).count;
  if (p.identity !== '確認済み' || incompleteIdentity(p))
    return {
      key: 'identity' as const,
      label: '型番・仕様を確認',
      hint: '型番がまだ確定していません',
    };
  if (p.price === null || p.domesticShipping === null)
    return {
      key: 'domestic' as const,
      label: '国内仕入れ情報を記録',
      hint: '価格・送料の未確認項目があります',
    };
  if (sold < 3)
    return {
      key: 'sold' as const,
      label: 'eBay Soldを調べる',
      hint: `比較可能な実売 ${sold}件 / 目安3件`,
    };
  return {
    key: 'profit' as const,
    label: '利益を計算する',
    hint: '必要な基礎情報がそろっています',
  };
}

/** USD売上→JPY。税は売上に含めず、指定時に手数料基礎へ加算。
 * 入金為替は手取り換算レート。既に含む決済/換算費用を別途重ねない。
 * 安全余裕は会計費用と分離し、手数料税は手数料部分にだけ課す。
 */
export function profit(
  p: Pick<Product, 'price' | 'domesticShipping' | 'purchaseFee'>,
  s: Settings,
  v: Scenario
) {
  if (p.price === null || p.domesticShipping === null)
    throw new Error('国内の仕入れ価格・送料が未確認のため利益計算できません');
  s = effectiveSettings(s, v);
  const fx = D(s.fx),
    gross = D(v.saleUsd).plus(v.buyerShippingUsd).times(fx);
  const buyerTax = D(v.buyerTaxUsd).times(fx),
    feeBase = gross.plus(s.feesIncludeBuyerTax ? buyerTax : 0);
  const ebay = feeBase.times(D(s.ebayPercent).div(100));
  const international = feeBase.times(D(s.internationalPercent).div(100));
  const payment = gross.times(D(s.paymentPercent).div(100));
  const ads = feeBase.times(D(s.advertisingPercent).div(100));
  const fixed = D(s.fixedFeeUsd).times(fx),
    fees = ebay.plus(international).plus(payment).plus(ads).plus(fixed);
  const feeTax = fees.times(D(s.feeTaxPercent).div(100));
  const acquisition = D(p.price).plus(p.domesticShipping).plus(p.purchaseFee);
  const shipping = D(s.internationalShipping),
    packaging = D(s.packaging),
    other = D(s.otherCosts),
    duty = D(s.sellerDuty);
  const hardCosts = acquisition
    .plus(shipping)
    .plus(packaging)
    .plus(other)
    .plus(duty)
    .plus(fees)
    .plus(feeTax);
  const reserve = gross.times(D(s.reservePercent).div(100));
  const beforeReserve = gross.minus(hardCosts),
    net = beforeReserve.minus(reserve);
  const factor = D(1).plus(D(s.feeTaxPercent).div(100));
  const feeRate = D(s.ebayPercent).plus(s.internationalPercent).plus(s.advertisingPercent).div(100);
  const variable = feeRate
    .plus(D(s.paymentPercent).div(100))
    .times(factor)
    .plus(D(s.reservePercent).div(100));
  const taxCost = (s.feesIncludeBuyerTax ? buyerTax : D(0)).times(feeRate).times(factor);
  const fixedCosts = acquisition
    .plus(shipping)
    .plus(packaging)
    .plus(other)
    .plus(duty)
    .plus(fixed.times(factor))
    .plus(taxCost);
  const denominator = D(1).minus(variable);
  const breakEven = denominator.gt(0)
    ? Decimal.max(0, fixedCosts.div(denominator).div(fx).minus(v.buyerShippingUsd))
        .toDecimalPlaces(2, Decimal.ROUND_CEIL)
        .toNumber()
    : null;
  const cap = net.plus(p.price).minus(s.targetProfit).floor().toNumber();
  return {
    gross: yen(gross),
    acquisition: yen(acquisition),
    ebay: yen(ebay),
    international: yen(international),
    payment: yen(payment),
    ads: yen(ads),
    fixed: yen(fixed),
    feeTax: yen(feeTax),
    shipping: yen(shipping),
    packaging: yen(packaging),
    other: yen(other),
    duty: yen(duty),
    reserve: yen(reserve),
    costs: yen(hardCosts),
    beforeReserve: yen(beforeReserve),
    net: yen(net),
    margin: gross.gt(0) ? net.div(gross).times(100).toDecimalPlaces(1).toNumber() : null,
    roi: acquisition.gt(0) ? net.div(acquisition).times(100).toDecimalPlaces(1).toNumber() : null,
    breakEven,
    breakEvenBuyPrice: net.plus(p.price).floor().gte(0)
      ? net.plus(p.price).floor().toNumber()
      : null,
    buyLimit: cap >= 0 ? cap : null,
    requiredSales: net.gt(0) ? D(s.monthlyTarget).div(net).ceil().toNumber() : null,
  };
}

export const purchaseRedFlags = [
  'MODEL_MISMATCH',
  'IDENTITY_UNCONFIRMED',
  'VARIANT_UNKNOWN',
  'CONDITION_UNKNOWN',
  'ACCESSORY_MISMATCH',
  'SOLD_SAMPLE_TOO_SMALL',
  'LOW_SELL_THROUGH',
  'STALE_SOURCE_DATA',
  'LISTING_ALREADY_SOLD',
  'POSSIBLE_JUNK',
  'NEGATIVE_DOWNSIDE_PROFIT',
  'RISK_BLOCKED',
  'FEES_UNCONFIRMED',
  'FX_STALE',
  'SHIPPING_UNCONFIRMED',
  'PRICE_UNCONFIRMED',
  'DOMESTIC_UNCONFIRMED',
  'BELOW_TARGET_PROFIT',
] as const;
export type PurchaseRedFlag = (typeof purchaseRedFlags)[number];

/** The same Sold prices and cost function feed all purchase decisions. */
export function soldEconomics(
  p: Product,
  s: Settings,
  v: Scenario,
  cs: Comparable[],
  now = new Date()
) {
  const stats = marketStats(p, cs, now),
    expectedSale = stats.median,
    downsideSale = stats.q1;
  const run = (sale: number | null) =>
    sale === null || p.price === null || p.domesticShipping === null
      ? null
      : profit(p, s, {
          ...v,
          saleUsd: String(sale),
          priceSourceKind: 'sold',
          priceEvidence: `確認済みSold ${stats.count}件から計算`,
        });
  const expected = run(expectedSale),
    downside = run(downsideSale);
  return {
    expectedSale,
    downsideSale,
    expectedProfit: expected?.net ?? null,
    downsideProfit: downside?.net ?? null,
    buyLimit: expected?.buyLimit ?? null,
    breakEvenBuyPrice: expected?.breakEvenBuyPrice ?? null,
    downsideConfidence: (stats.count >= 8 ? 'High' : stats.count >= 4 ? 'Medium' : 'Low') as
      'High' | 'Medium' | 'Low',
  };
}

export function assessment(
  p: Product,
  cs: Comparable[],
  searches: Search[],
  s: Settings,
  v: Scenario,
  now = new Date()
) {
  s = effectiveSettings(s, v);
  const stats = marketStats(p, cs, now),
    calc = p.price === null || p.domesticShipping === null ? null : profit(p, s, v);
  const latestSearch = searches
    .filter((x) => x.productId === p.id)
    .sort((a, b) => b.observedAt.localeCompare(a.observedAt))[0];
  const searchFresh =
    !!latestSearch && now.getTime() - Date.parse(latestSearch.observedAt) <= 7 * 86400000;
  const full = latestSearch?.complete && searchFresh ? latestSearch : null;
  const rate =
    full && full.activeCount > 0 ? ((full.soldCount / full.days) * 30) / full.activeCount : null;
  const reasons: string[] = [],
    blocking: string[] = [];
  if (p.price === null) blocking.push('国内の仕入れ価格を確認してください');
  if (p.domesticShipping === null) blocking.push('国内送料を確認してください');
  if (v.shippingQuote && !v.shippingQuote.confirmed)
    blocking.push('この商品の発送先・梱包重量・送料見積もりを確認してください');
  if (v.priceSourceKind === 'active')
    blocking.push('出品価格による仮試算です。実際に売れた価格を確認してください');
  if (p.identity !== '確認済み') blocking.push('型番・仕様の同定が未確認です');
  if (incompleteIdentity(p))
    blocking.push('シリーズ名ではなく識別できる型番・仕様を確認してください');
  if (p.blocked) blocking.push('真贋・規制などの重大リスクを解消してください');
  if (stats.count < 3) blocking.push('直近90日の比較可能な成約事例が3件未満です');
  if (stats.q3 !== null && Number(v.saleUsd) > stats.q3 * 1.25)
    blocking.push(
      '想定販売価格が実売の上位25%点を25%以上上回っています。価格または比較事例を見直してください'
    );
  if (!s.ratesConfirmed)
    blocking.push('手数料と送料は試算用の仮定です。適用条件を確認してください');
  if (!v.priceEvidence.trim() || Number(v.saleUsd) <= 0)
    blocking.push('想定販売価格とその根拠を入力してください');
  const fxAgeDays = dayDiff(localDateString(now), s.fxDate);
  if (!Number.isFinite(fxAgeDays) || fxAgeDays > 7)
    blocking.push('為替の確認日から7日以上経過しています');
  if (fxAgeDays < 0) blocking.push('為替の確認日を未来にはできません');
  if (!full) reasons.push('検索範囲を確認した最新の件数がないため、需要と競合は採点対象外です');
  if (stats.count === 0)
    reasons.push('実売証拠がありません。売れていないのか、市場に出ていないのかは不明です');
  if (full?.soldCount === 0 && full.activeCount === 0)
    reasons.push('観測した範囲では売却も出品も0件です。希少性の証明にはなりません');
  if (stats.outliers.length)
    reasons.push('価格の離れた事例があります。自動除外せず、内容の再確認を推奨します');
  if (p.rarityEvidence && !p.rarityUrl) reasons.push('希少性の説明に出典URLがありません');
  if (calc && calc.net <= 0) blocking.push('安全余裕を引くと利益が残りません');
  const profits = soldEconomics(p, s, v, cs, now),
    redFlags: PurchaseRedFlag[] = [];
  const flag = (f: PurchaseRedFlag, message: string) => {
    redFlags.push(f);
    if (!blocking.includes(message)) blocking.push(message);
  };
  if (p.identity !== '確認済み' || incompleteIdentity(p)) redFlags.push('IDENTITY_UNCONFIRMED');
  if (p.price === null || p.domesticShipping === null) redFlags.push('DOMESTIC_UNCONFIRMED');
  if (p.blocked) redFlags.push('RISK_BLOCKED');
  if (!s.ratesConfirmed) redFlags.push('FEES_UNCONFIRMED');
  if (!Number.isFinite(fxAgeDays) || fxAgeDays > 7 || fxAgeDays < 0) redFlags.push('FX_STALE');
  if (v.shippingQuote && !v.shippingQuote.confirmed) redFlags.push('SHIPPING_UNCONFIRMED');
  if (v.priceSourceKind === 'active' || !v.priceEvidence.trim() || Number(v.saleUsd) <= 0)
    redFlags.push('PRICE_UNCONFIRMED');
  if (stats.count < 3) redFlags.push('SOLD_SAMPLE_TOO_SMALL');
  if (!p.variant) flag('VARIANT_UNKNOWN', '仕様・バリエーションを確認してください');
  if (p.condition === '中古・未確認') flag('CONDITION_UNKNOWN', '動作状態を確認してください');
  if (p.cameraState?.accessoriesBasis === '未確認')
    flag('ACCESSORY_MISMATCH', '付属品を確認してください');
  const eligible = stats.rows.filter((x) => !x.reason);
  if (
    eligible.length &&
    eligible.some((x) => now.getTime() - Date.parse(x.item.capturedAt) > 14 * 86400000)
  )
    flag(
      'STALE_SOURCE_DATA',
      '採用したSold資料に取得から14日以上経過したものがあります。再確認してください'
    );
  if (rate !== null && rate < 0.2)
    flag('LOW_SELL_THROUGH', '観測した需要と競合の比が低いため、販売ペースを再確認してください');
  // Notes are not structured availability evidence; avoid matching ordinary mentions of Sold research.
  if (/(?:売り切れ|売切れ|仕入れ候補.{0,10}販売済み|SOLD\s*OUT)/i.test(p.notes))
    flag('LISTING_ALREADY_SOLD', '国内の仕入れ候補が売り切れの可能性があります');
  if (p.condition === '故障・部品取り' || /ジャンク|故障|部品取り/i.test(p.notes))
    flag('POSSIBLE_JUNK', '故障・部品取りの危険を確認してください');
  if (profits.downsideProfit !== null && profits.downsideProfit < 0)
    flag('NEGATIVE_DOWNSIDE_PROFIT', '保守的な実売価格では利益が残りません');
  const target = Number(s.targetProfit);
  if (
    (profits.expectedProfit !== null && profits.expectedProfit < target) ||
    (profits.downsideProfit !== null && profits.downsideProfit < target) ||
    (calc !== null && calc.net < target)
  )
    flag('BELOW_TARGET_PROFIT', '入力価格と保守的な実売価格の両方で、目標利益を確保してください');
  const fatal =
    p.blocked ||
    redFlags.some((f) =>
      ['LISTING_ALREADY_SOLD', 'POSSIBLE_JUNK', 'NEGATIVE_DOWNSIDE_PROFIT'].includes(f)
    ) ||
    (profits.expectedProfit !== null && profits.expectedProfit < 0) ||
    (full?.soldCount === 0 && full.activeCount > 0);
  const recommendation: 'BUY' | 'WATCH' | 'SKIP' = fatal
    ? 'SKIP'
    : blocking.length === 0 && redFlags.length === 0
      ? 'BUY'
      : 'WATCH';
  const economics = calc
    ? clamp((calc.net / Math.max(Number(s.targetProfit), 1)) * 20, 20) +
      clamp(((calc.margin ?? 0) / 30) * 15, 15)
    : 0;
  // 売却サンプル数は信頼性ゲートに使用。手選別した件数を市場全体の需要と混同しない。
  const market = full ? clamp((((full.soldCount / full.days) * 30) / 10) * 20, 20) : 0;
  const demand = rate === null ? 0 : clamp(rate * 15, 15);
  const rarity = p.rarityEvidence && p.rarityUrl ? 15 : 0;
  const strategy =
    (p.condition === '中古・動作確認済み' || p.condition === '新品' ? 8 : 0) +
    (Number(s.internationalShipping) > 0 && s.ratesConfirmed ? 7 : 0);
  const components = [
    { name: '経済性', value: Math.round(economics), max: 35 },
    { name: '観測した販売実績', value: Math.round(market), max: 20 },
    { name: '需要と競合', value: Math.round(demand), max: 15 },
    { name: '希少性の出典', value: rarity, max: 15 },
    { name: '動作・送料の確認', value: strategy, max: 15 },
  ];
  const raw = clamp(components.reduce((a, b) => a + b.value, 0) - p.risk, 100);
  const ceiling =
    p.identity === '確認済み'
      ? 100
      : p.identity === '高確度'
        ? 79
        : p.identity === '推定'
          ? 64
          : 49;
  const score = stats.count ? Math.min(raw, ceiling) : null;
  const confidence = blocking.length
    ? 'D'
    : stats.count >= 10 && full
      ? 'A'
      : stats.count >= 5
        ? 'B'
        : 'C';
  const decision =
    recommendation === 'BUY'
      ? '仕入れ候補'
      : recommendation === 'SKIP'
        ? '見送り'
        : blocking.length
          ? '要確認'
          : '詳細確認';
  if (p.horizon === '長期・1年以内')
    reasons.push('長期保有の将来価格や販売時期は予測していません。資金拘束を別途判断してください');
  if (calc && calc.net > 0)
    reasons.push(
      `入力した販売価格で売れた場合、安全余裕後の利益は${calc.net.toLocaleString('ja-JP')}円です`
    );
  return {
    stats,
    calc,
    components,
    score,
    confidence,
    decision,
    recommendation,
    redFlags: [...new Set(redFlags)],
    profits,
    blocking,
    reasons,
    ratio: rate,
  };
}
