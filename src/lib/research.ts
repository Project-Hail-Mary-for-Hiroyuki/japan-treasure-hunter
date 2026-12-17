import {
  emptyProduct,
  settingsSchema,
  scenarioSchema,
  type Dataset,
  type Product,
  type ResearchInput,
  type ResearchCandidate,
} from './model';
import { incompleteIdentity, marketStats, normalizeModel, profit } from './domain';
import { extractScreenshot } from './screenshot';

export type ResearchProposal = ResearchInput & { raw: string; warnings: string[] };
const normalize = (s: string) => s.normalize('NFKC').trim();
const moneyPattern =
  /(?:[¥￥]\s*(\d{1,3}(?:,\d{3})+|\d+)(?![\d,.万千億])|(?<![\d,.])(\d{1,3}(?:,\d{3})+|\d+)\s*円)/g;
const shippingLine = (s: string) => /^(?:送料|配送料|配送|送料無料|送料込み|着払い)/.test(s);
const noise = (s: string) =>
  /^(?:検索結果|おすすめ順|おすすめ|新しい順|価格の安い順|販売中|売り切れ|絞り込み|検索条件|並び替え|保存した検索条件|PR|広告|メルカリ|ホーム)$/.test(
    s
  ) || /^\d+件(?:中.*)?$/.test(s);
export function listingUrl(value: string) {
  try {
    const u = new URL(value);
    if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) return '';
    u.hash = '';
    if (u.hostname === 'jp.mercari.com' && /^\/item\/[^/]+\/?$/.test(u.pathname)) {
      u.search = '';
      u.pathname = u.pathname.replace(/\/$/, '');
    } else
      for (const key of Array.from(u.searchParams.keys()))
        if (key.startsWith('utm_') || key === 'srsltid') u.searchParams.delete(key);
    return u.toString();
  } catch {
    return '';
  }
}
function amounts(s: string) {
  return [...s.matchAll(moneyPattern)]
    .map((m) => (m[1] ?? m[2]).replace(/,/g, ''))
    .filter((x) => /^\d{1,9}$/.test(x));
}
function proposal(raw: string): ResearchProposal | null {
  const lines = raw
    .split('\n')
    .map(normalize)
    .filter(Boolean)
    .filter((s) => !noise(s));
  const urls = lines
    .flatMap((s) => s.match(/https?:\/\/[^\s<>"）)]+/g) ?? [])
    .map(listingUrl)
    .filter(Boolean);
  const content = lines
    .map((s) => s.replace(/https?:\/\/[^\s<>"）)]+/g, '').trim())
    .filter(Boolean);
  const titles = content
    .filter((s) => !shippingLine(s) && !/^\d[\d,]*$/.test(s) && !/^税込|^\(税込\)/.test(s))
    .map((s) =>
      s
        .replace(moneyPattern, '')
        .replace(/\(?税込\)?|送料込み.*|送料無料.*/g, '')
        .trim()
    )
    .filter((s) => s.length > 1);
  if (!titles.length) return null;
  const name = titles.join(' ').slice(0, 200);
  const extracted = extractScreenshot({
    engine: 'copied-text',
    lines: [{ text: name, confidence: 1, x: 0, y: 0, width: 1, height: 1 }],
  }).candidates;
  const unique = (field: string) => [
    ...new Set(extracted.filter((x) => x.field === field).map((x) => x.value)),
  ];
  const brands = unique('brand'),
    categories = unique('category');
  const models = [
    ...new Map(unique('model').map((x) => [normalizeModel(x), x.toUpperCase()])).values(),
  ];
  // All amounts are kept ambiguous if multiple prices remain. Never pick the minimum.
  const prices = [
    ...new Set(
      content
        .filter(
          (s) =>
            !shippingLine(s) &&
            !/月々|ポイント|クーポン|割引|還元|定価|参考価格|[〜～~]|円から/.test(s)
        )
        .flatMap(amounts)
    ),
  ];
  const fees = [
    ...new Set(
      content.filter((s) => shippingLine(s) && !/送料込み|送料無料/.test(s)).flatMap(amounts)
    ),
  ];
  const free = content.some((s) => /送料込み|送料無料|送料.*出品者負担/.test(s)),
    collect = content.some((s) => /着払い|購入者負担/.test(s));
  const condition = /ジャンク|故障|部品取り|不動品/.test(name)
    ? '故障・部品取り'
    : /新品未使用|新品・未使用/.test(name)
      ? '新品'
      : null;
  const bundle = /セット|まとめ売り|レンズ付き|レンズ付|キット/.test(name)
    ? true
    : /ボディのみ|本体のみ|単品/.test(name)
      ? false
      : null;
  const warnings: string[] = [];
  if (prices.length !== 1) warnings.push(prices.length ? '価格が複数。要確認' : '価格不明');
  if (!urls.length) warnings.push('商品URLなし');
  if (models.length !== 1) warnings.push('型番未特定');
  if (bundle === true) warnings.push('セット商品。単品相場と比較しない');
  return {
    name,
    brand: brands.length === 1 ? brands[0] : '',
    model: models.length === 1 ? models[0] : '',
    variant: '',
    category: categories.length === 1 ? (categories[0] as ResearchInput['category']) : null,
    condition,
    price: prices.length === 1 ? prices[0] : null,
    domesticShipping: free && !collect ? '0' : fees.length === 1 && !free ? fees[0] : null,
    url: urls.length === 1 ? urls[0] : '',
    bundle,
    referenceProductId: null,
    useReference: false,
    stage: '未選別',
    raw: raw.slice(0, 10000),
    warnings,
  };
}

/** User-provided text only. No URL fetching, DOM execution or external AI. */
export function parseCopiedResults(text: string) {
  if (text.length > 100000) throw new Error('一度に貼り付ける文章は10万文字以下にしてください');
  const input = text
    .replace(/\r\n?/g, '\n')
    .normalize('NFKC')
    .replace(/^[¥￥]\s*\n\s*(\d[\d,]*)/gm, '¥$1');
  const lines = input
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
    .filter((s) => !noise(s));
  let blocks: string[] = [];
  if (lines.some((s) => s.includes('\t'))) {
    // Tab-separated rows: title, JPY price, optional URL. Plain numeric price is allowed here only.
    blocks = lines
      .filter((s) => s.includes('\t'))
      .filter((s) => !/^商品名\t|^name\t/i.test(s))
      .map((s) =>
        s
          .split('\t')
          .map((v, i) => (i === 1 && /^\d[\d,]*$/.test(v) ? '¥' + v : v))
          .join('\n')
      );
  } else {
    const paragraphs = input
      .split(/\n\s*\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (
      paragraphs.length > 1 &&
      paragraphs.every((s) => !!proposal(s) && (amounts(s).length > 0 || /https?:\/\//.test(s)))
    )
      blocks = paragraphs;
    else if (lines.filter((s) => /^https?:\/\//.test(s)).length > 1) {
      // Support URLs either before or after cards, preserving their association.
      let current: string[] = [];
      const urlFirst = /^https?:\/\//.test(lines[0]);
      for (const line of lines) {
        if (urlFirst && /^https?:\/\//.test(line) && current.length) {
          blocks.push(current.join('\n'));
          current = [];
        }
        current.push(line);
        if (!urlFirst && /^https?:\/\//.test(line)) {
          blocks.push(current.join('\n'));
          current = [];
        }
      }
      if (current.length) blocks.push(current.join('\n'));
    } else {
      const isPrice = (s: string) =>
        amounts(s).length > 0 && !shippingLine(s) && !/月々|ポイント|クーポン|還元|定価/.test(s);
      const priceFirst = isPrice(lines[0] ?? '') && !proposal(lines[0] ?? '');
      let current: string[] = [],
        hasPrice = false;
      for (const line of lines) {
        const priced = isPrice(line);
        if (
          priceFirst
            ? priced && hasPrice
            : hasPrice &&
              ((priced && !!proposal(line)) ||
                (!priced && !shippingLine(line) && !/^https?:\/\/|^\(?税込/.test(line)))
        ) {
          blocks.push(current.join('\n'));
          current = [];
          hasPrice = false;
        }
        current.push(line);
        if (priced) hasPrice = true;
      }
      if (current.length) blocks.push(current.join('\n'));
    }
  }
  const rows = blocks.map(proposal).filter((x): x is ResearchProposal => !!x);
  if (rows.length > 100) throw new Error('一度に100件まで取り込めます。分けて貼り付けてください');
  return {
    rows,
    warnings: rows.length
      ? ['読み取った区切りと価格を一覧で確認してください。抽出値は未確認として保存します。']
      : [
          '商品を区切れませんでした。「商品名・価格・URL」を1商品ずつ改行するか、表の行を貼り付けてください。',
        ],
  };
}

export type ResearchCache = {
  options: Map<string, Product[]>;
  stats: Map<string, ReturnType<typeof marketStats>>;
};
export function referenceOptions(
  row: ResearchInput,
  data: Pick<Dataset, 'products'>,
  cache?: ResearchCache
) {
  if (incompleteIdentity(row) || !row.brand) return [];
  const key = normalizeModel(row.brand) + '|' + normalizeModel(row.model);
  const found = cache?.options.get(key);
  if (found) return found;
  const options = data.products.filter(
    (p) =>
      p.identity === '確認済み' &&
      !p.blocked &&
      normalizeModel(p.brand) === normalizeModel(row.brand) &&
      normalizeModel(p.model) === normalizeModel(row.model)
  );
  cache?.options.set(key, options);
  return options;
}
export function researchEstimate(
  row: ResearchInput,
  data: Dataset,
  now = new Date(),
  cache?: ResearchCache
) {
  const options = referenceOptions(row, data, cache);
  const reference =
    options.find((p) => p.id === row.referenceProductId) ??
    (!row.referenceProductId && options.length === 1 ? options[0] : null);
  const reasons: string[] = [];
  if (!reference)
    return {
      reference: null,
      stats: null,
      calc: null,
      settings: data.settings,
      reasons: [
        options.length > 1
          ? '同じ型番に複数の仕様があります。参照先を選んでください'
          : '確認済みの同じ型番の調査がありません',
      ],
    };
  const stats = cache?.stats.get(reference.id) ?? marketStats(reference, data.comparables, now);
  cache?.stats.set(reference.id, stats);
  const analysis = data.analyses
    .filter((a) => a.productId === reference.id)
    .sort((a, b) => b.at.localeCompare(a.at))[0];
  const parsedSettings = settingsSchema.safeParse(analysis?.input.settings);
  const saved = parsedSettings.success ? parsedSettings.data : undefined;
  const original = analysis?.input.product as Product | undefined;
  const reusable = original && original.revision === reference.revision;
  const savedScenario = scenarioSchema.safeParse(analysis?.input.scenario);
  if (
    reusable &&
    savedScenario.success &&
    savedScenario.data.shippingQuote &&
    !savedScenario.data.shippingQuote.confirmed
  )
    reasons.push('参照商品の配送見積もりが未確認です');
  const settings = {
    ...data.settings,
    ...(reusable &&
    typeof saved?.internationalShipping === 'string' &&
    typeof saved?.packaging === 'string'
      ? { internationalShipping: saved.internationalShipping, packaging: saved.packaging }
      : {}),
  };
  if (reference.cameraState)
    reasons.push('参照商品には保存状態の詳細があります。商品登録後に個別の状態を照合してください');
  if (!row.useReference) reasons.push('参照商品の条件で仮計算するか選択してください');
  if (row.bundle === true) reasons.push('セット商品は単品の相場で計算できません');
  if (row.condition && row.condition !== reference.condition)
    reasons.push('参照商品と状態が異なります');
  if (row.variant && normalizeModel(row.variant) !== normalizeModel(reference.variant))
    reasons.push('参照商品と仕様が異なります');
  if (row.price === null) reasons.push('国内価格が不明です');
  if (row.domesticShipping === null) reasons.push('国内送料が不明です');
  if (stats.count < 3) reasons.push('直近90日の比較可能な実売が3件未満です');
  if (now.getTime() - Date.parse(data.settings.fxDate) > 7 * 86400000)
    reasons.push('為替の確認から7日以上経過しています');
  const calc =
    reasons.length === 0 && stats.q1 !== null
      ? profit(
          { price: row.price!, domesticShipping: row.domesticShipping!, purchaseFee: '0' },
          settings,
          {
            saleUsd: String(stats.q1),
            buyerShippingUsd: '0',
            buyerTaxUsd: '0',
            priceEvidence: '参照商品の下位25%点による保守的な仮計算',
          }
        )
      : null;
  return {
    reference,
    stats,
    calc,
    settings,
    reasons,
    shippingQuote: reusable && savedScenario.success ? savedScenario.data.shippingQuote : null,
    shippingSource: reusable && saved?.internationalShipping ? analysis.at : null,
  };
}
export function researchToProduct(row: ResearchCandidate) {
  return {
    ...emptyProduct,
    name: row.name,
    brand: row.brand,
    model: row.model,
    variant: row.variant,
    category: row.category ?? emptyProduct.category,
    condition: row.condition ?? '中古・未確認',
    price: row.price,
    domesticShipping: row.domesticShipping,
    url: row.url,
    identity: row.model ? ('推定' as const) : ('不明' as const),
    notes: row.raw,
  };
}
