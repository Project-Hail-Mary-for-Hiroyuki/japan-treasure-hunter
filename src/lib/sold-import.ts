import { z } from 'zod';
import { money, conditions, isoDate, type Product, type Source } from './model';
import { normalizeModel } from './domain';
export const soldRowSchema = z.object({
  raw: z.string().max(20000),
  title: z.string().max(300),
  brand: z.string(),
  model: z.string(),
  price: money.nullable(),
  currency: z.enum(['USD', 'GBP', 'EUR', 'JPY']).nullable(),
  shipping: money.nullable(),
  soldDate: z.string().nullable(),
  kind: z.enum(['sold', 'active', 'completed_unsold', 'unknown']),
  format: z.enum(['固定価格', 'オークション']).nullable(),
  bundle: z.boolean().nullable(),
  condition: z.enum(conditions).nullable(),
  offer: z.boolean(),
  url: z.string(),
  warnings: z.array(z.string()),
});
export type SoldRow = z.infer<typeof soldRowSchema>;
export const soldBatchSchema = z.object({
  type: z.literal('sold-import-batch'),
  text: z.string(),
  rows: z.array(soldRowSchema).max(20),
  ocr: z.object({ engine: z.string(), rawText: z.string() }).optional(),
});
export const soldReviewSchema = z.object({
  type: z.literal('sold-import-review'),
  batchId: z.uuid(),
  index: z.number().int(),
  comparableId: z.uuid().nullable(),
});
export function savedSoldBatches(sources: Source[], productId: string) {
  const own = sources.filter((s) => s.productId === productId),
    done = new Set<string>();
  for (const s of own) {
    try {
      const v = soldReviewSchema.safeParse(JSON.parse(s.raw));
      if (v.success) done.add(v.data.batchId + ':' + v.data.index);
    } catch {}
  }
  return own.flatMap((s) => {
    try {
      const v = soldBatchSchema.safeParse(JSON.parse(s.raw));
      return v.success
        ? [
            {
              source: s,
              ...v.data,
              pending: v.data.rows
                .map((row, index) => ({ row, index }))
                .filter((x) => !done.has(s.id + ':' + x.index)),
            },
          ]
        : [];
    } catch {
      return [];
    }
  });
}
export function ebayItemUrl(value: string) {
  try {
    const u = new URL(value);
    if (
      u.protocol !== 'https:' ||
      u.username ||
      u.password ||
      !/^([\w-]+\.)?ebay\.(com|co\.uk|de|fr|ca|com\.au)$/.test(u.hostname)
    )
      return '';
    const id = u.pathname.match(/^\/itm\/(?:[^/]+\/)?(\d+)\/?$/)?.[1];
    return id ? `https://${u.hostname}/itm/${id}` : '';
  } catch {
    return '';
  }
}
export function modelHints(text: string) {
  const models =
    text
      .normalize('NFKC')
      .toUpperCase()
      .match(
        /\bEOS\s*M\d*(?:\s*(?:MARK|MK)\s*(?:III|II|IV|I|[1-4]))?\b|\b\d[A-Z]\d{2}[-‐–]\d{4}\b|\b\d{4}[-‐–]\d{4}\b|\bH[-‐–]2085\b|\bM4[-‐–]1052\b/g
      ) ?? [];
  return [...new Map(models.map((m) => [normalizeModel(m), m])).values()];
}
export function mismatchWarnings(
  row: Pick<SoldRow, 'title' | 'model' | 'brand' | 'bundle'>,
  p: Pick<Product, 'model' | 'brand'>
) {
  const warnings: string[] = [];
  const hints = modelHints(row.title);
  if (
    (row.model && normalizeModel(row.model) !== normalizeModel(p.model)) ||
    hints.some((m) => normalizeModel(m) !== normalizeModel(p.model))
  )
    warnings.push('型番が候補と異なります');
  if (row.brand && normalizeModel(row.brand) !== normalizeModel(p.brand))
    warnings.push('メーカーが候補と異なります');
  if (row.bundle === true) warnings.push('セット商品。単品相場に混ぜないでください');
  return warnings;
}
const amount =
  /(US\s*\$|USD\s*|GBP\s*|EUR\s*|JPY\s*|£|€|¥|\$)\s*(\d{1,3}(?:,\d{3})+(?:\.\d{1,4})?|\d+(?:\.\d{1,4})?)(?![\d.])/gi;
function amounts(s: string) {
  return [...s.matchAll(amount)].map((m) => ({
    price: m[2].replace(/,/g, ''),
    currency: /US|USD/i.test(m[1])
      ? ('USD' as const)
      : /£|GBP/i.test(m[1])
        ? ('GBP' as const)
        : /€|EUR/i.test(m[1])
          ? ('EUR' as const)
          : /¥|JPY/i.test(m[1])
            ? ('JPY' as const)
            : null,
  }));
}
function saleDate(s: string) {
  const found: string[] = [];
  for (const m of s.matchAll(
    /(?:Sold|売却済み|販売済み|落札日)\s*[:：]?\s*(\d{4})[年\/-](\d{1,2})[月\/-](\d{1,2})日?/gi
  ))
    found.push(`${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`);
  for (const m of s.matchAll(/\bSold\s+([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})/gi)) {
    const index = [
      'jan',
      'feb',
      'mar',
      'apr',
      'may',
      'jun',
      'jul',
      'aug',
      'sep',
      'oct',
      'nov',
      'dec',
    ].indexOf(m[1].slice(0, 3).toLowerCase());
    if (index >= 0)
      found.push(`${m[3]}-${String(index + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}`);
  }
  const valid = [...new Set(found)].filter((d) => {
    const x = new Date(d);
    return Number.isFinite(x.getTime()) && x.toISOString().slice(0, 10) === d;
  });
  return valid.length === 1 ? valid[0] : null;
}
function rowFrom(raw: string): SoldRow {
  const lines = raw
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);
  const financial = lines.filter(
    (x) => !/(shipping|delivery|postage|送料|tax|was:|original price|送料|参考価格)/i.test(x)
  );
  const prices = financial.flatMap(amounts);
  const unique = [...new Map(prices.map((x) => [JSON.stringify(x), x])).values()];
  const price =
    unique.length === 1 && !financial.some((x) => /\bto\b|[〜～]/.test(x) && amounts(x).length > 1)
      ? unique[0]
      : null;
  const ship = lines.filter((x) => /shipping|delivery|postage|送料/i.test(x));
  const shippingPrices = ship.flatMap(amounts);
  const free = ship.some((x) => /^free\s+(?:shipping|delivery|postage)$|^送料無料$/i.test(x));
  const shipping =
    free && !shippingPrices.length
      ? '0'
      : shippingPrices.length === 1 &&
          price &&
          shippingPrices[0].currency === price.currency &&
          !/import|tax|pickup|条件/i.test(ship.join(' '))
        ? shippingPrices[0].price
        : null;
  const title = lines
    .filter(
      (x) =>
        !/^https?:|^(Sold\b|売却済み|販売済み|落札日)|^(?:US\s*\$|USD|GBP|EUR|JPY|[£€¥$])\s*\d|^[+]?\s*(?:US\s*\$|[£€¥$])\s*\d|shipping|postage|delivery|送料|^\d+\s+bids?\b|^(?:or )?Best offer|^Buy It Now$|^Pre-Owned$|^Used$|^New$|^Opens in a new|^Completed$|^Ended$/i.test(
          x
        )
    )
    .join(' ')
    .slice(0, 300);
  const urls = [
    ...new Set((raw.match(/https?:\/\/[^\s<>"）)]+/g) ?? []).map(ebayItemUrl).filter(Boolean)),
  ];
  const hints = modelHints(title),
    brand =
      title.match(
        /\b(Canon|Nikon|Olympus|Pentax|Minolta|SEIKO|CITIZEN|PILOT|SAILOR|PLATINUM|Mitsubishi|Uni)\b/i
      )?.[1] ?? '';
  const sold =
    /\bSold\b|売却済み|販売済み|落札日/i.test(raw) && !/\bnot sold\b|unsold|未成約/i.test(raw);
  const bundle =
    /\b(?:kit|bundle|\d+\s*lens|with\s+.*lens|w\/?\s*.*lens)\b|セット|レンズ付|まとめ売り/i.test(
      title
    )
      ? true
      : /body\s*only|単品|ボディのみ/i.test(title)
        ? false
        : null;
  const condition = /for parts|not working|ジャンク|故障|部品取り/i.test(raw)
    ? '故障・部品取り'
    : /^(?:Brand New|New)$/im.test(raw)
      ? '新品'
      : null;
  const soldDate = saleDate(raw),
    offer = /best offer|価格交渉/i.test(raw),
    format = /\d+\s+bids?\b|オークション/i.test(raw)
      ? 'オークション'
      : /buy it now|best offer|固定価格/i.test(raw)
        ? '固定価格'
        : null;
  const warnings = ['転記候補です。成約額・同一商品は未確認'];
  if (!sold) warnings.push('Soldの表示を確認できません');
  if (!soldDate) warnings.push('販売日不明（年も必要）');
  if (!price) warnings.push('商品価格が不明または複数');
  if (!price?.currency) warnings.push('通貨未確認：$だけではUSDと断定しません');
  if (offer) warnings.push('Best Offer：表示価格が成約額とは限りません');
  if (!urls.length) warnings.push('商品URLなし');
  if (bundle === null) warnings.push('単品・セット未確認');
  if (hints.length !== 1) warnings.push('型番未特定');
  return {
    raw,
    title: title || '商品名を確認してください',
    brand,
    model: hints.length === 1 ? hints[0] : '',
    price: price?.price ?? null,
    currency: price?.currency ?? null,
    shipping,
    soldDate,
    kind: sold
      ? 'sold'
      : /unsold|未成約/i.test(raw)
        ? 'completed_unsold'
        : /\bactive\b|出品中/i.test(raw)
          ? 'active'
          : 'unknown',
    format,
    bundle,
    condition,
    offer,
    url: urls.length === 1 ? urls[0] : '',
    warnings,
  };
}
export function parseSoldText(text: string) {
  if (!text.trim() || text.length > 20000)
    throw new Error('20,000文字以内の検索結果を貼り付けてください');
  const input = text.normalize('NFKC').replace(/\r\n?/g, '\n').trim();
  // Explicit blank-card separators or Sold date headers. Never split on a price (shipping can be a second price).
  let blocks = input.split(/\n\s*\n/).filter(Boolean);
  const soldStarts = [
    ...input.matchAll(
      /^(?:Sold\s+(?:[A-Za-z]{3,9}\s+\d|\d{4})|(?:売却済み|販売済み|落札日)\s*[:：]?\s*\d{4})/gim
    ),
  ];
  if (soldStarts.length > 0 && soldStarts[0].index === 0)
    blocks = soldStarts.map((m, i) =>
      input.slice(m.index, soldStarts[i + 1]?.index ?? input.length).trim()
    );
  if (blocks.length > 20) throw new Error('1回20件までです。検索結果を分けて貼り付けてください');
  return blocks.map(rowFrom);
}
