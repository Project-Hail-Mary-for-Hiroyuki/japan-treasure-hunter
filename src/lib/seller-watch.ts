import { z } from 'zod';
import { watchlistIdentity } from './watchlist';
import { canonicalProductKey } from './intelligence';
import type { SellerListing, ListingEventKind } from './seller-watch-schema';
export * from './seller-watch-schema';
export const sellerCandidate = (title: string) => {
  const x = watchlistIdentity(title),
    ambiguous = /\b(?:for|compatible|adapter|lot|bundle|assorted)\b/i.test(title);
  const key =
    x.canonicalKey && !ambiguous
      ? canonicalProductKey({
          ...x.draft,
          variant: /\b(?:lens\s*kit|with\s+lens)\b/i.test(title)
            ? 'Lens kit'
            : /\bbody\s*only\b/i.test(title)
              ? 'Body only'
              : '',
        })
      : null;
  // Confidence here describes a title-derived candidate, never verified product identity.
  return {
    key,
    confidence: key ? ('Medium' as const) : ('Low' as const),
    category: x.category,
    draft: x.draft,
  };
};
export type SellerSearchItem = {
  ebayItemId: string;
  title: string;
  url: string;
  price: string | null;
  currency: string | null;
  condition: string | null;
  category: string | null;
  itemLocationCountry: string | null;
  sellerUsername: string;
  feedbackPercentage: number | null;
  feedbackScore: number | null;
  buyingOptions: string[];
  shipping?: string | null;
  shippingCurrency?: string | null;
  imageUrl?: string | null;
  photoCount?: number | null;
  returnsAccepted?: boolean | null;
};
export function listingDifference(
  previous: SellerListing | undefined,
  next: Pick<SellerSearchItem, 'price' | 'currency' | 'title' | 'condition'>
): ListingEventKind {
  if (!previous) return 'NEW';
  if (listingIsMissing(previous)) return 'RETURNED';
  if (previous.price !== null && next.price !== null && previous.currency === next.currency) {
    const before = Number(previous.price),
      after = Number(next.price);
    if (after < before) return 'PRICE_DOWN';
    if (after > before) return 'PRICE_UP';
  }
  if (
    previous.price !== next.price ||
    previous.currency !== next.currency ||
    previous.title !== next.title ||
    previous.condition !== next.condition
  )
    return 'DETAIL_CHANGED';
  return 'UNCHANGED';
}
export function sellerSignals(listings: SellerListing[]) {
  const bySeller = new Map<string, Map<string, SellerListing[]>>();
  const cross = new Map<string, Set<string>>();
  for (const row of listings) {
    if (!row.canonicalCandidateKey || row.identityConfidence === 'Low' || row.status === 'IGNORED')
      continue;
    const keys = bySeller.get(row.sellerId) ?? new Map<string, SellerListing[]>();
    const rows = keys.get(row.canonicalCandidateKey) ?? [];
    rows.push(row);
    keys.set(row.canonicalCandidateKey, rows);
    bySeller.set(row.sellerId, keys);
    const sellers = cross.get(row.canonicalCandidateKey) ?? new Set<string>();
    sellers.add(row.sellerId);
    cross.set(row.canonicalCandidateKey, sellers);
  }
  return {
    repeat: [...bySeller].flatMap(([sellerId, keys]) =>
      [...keys]
        .filter(
          ([, rows]) =>
            new Set(rows.map((x) => x.ebayItemId)).size >= 2 &&
            new Set(rows.map((x) => x.firstSeenAt)).size >= 2
        )
        .map(([key, rows]) => ({
          sellerId,
          canonicalCandidateKey: key,
          count: new Set(rows.map((x) => x.ebayItemId)).size,
          basis: '異なる時刻に初めて観測した出品・タイトルからの推定',
        }))
    ),
    cross: [...cross]
      .filter(([, ids]) => ids.size >= 2)
      .map(([key, ids]) => ({
        canonicalCandidateKey: key,
        sellerIds: [...ids],
        count: ids.size,
        basis: 'タイトルからの推定',
      })),
  };
}
export function ageLabel(value: string | null, now = Date.now()) {
  if (!value) return '未確認';
  const days = (now - Date.parse(value)) / 86400000;
  return days >= 7
    ? '7日以上前'
    : days >= 3
      ? '3日以上前'
      : days >= 1
        ? '24時間以上前'
        : '24時間以内';
}

export function listingIsMissing(row: SellerListing) {
  return row.status === 'MISSING' || !!row.missingSince;
}
