import { it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { demandOpportunities } from '../src/lib/opportunity';
import type { Dataset, MarketProfile, ResearchCandidate } from '../src/lib/model';
import type { DemandObservation } from '../src/lib/demand';
import { comparable, settings, NOW } from './fixtures';

function fixture(): Dataset {
  const p: MarketProfile = {
    id: randomUUID(),
    brand: 'Canon',
    model: 'EOS M',
    category: 'カメラ・レンズ',
    variant: 'black',
    condition: '中古・動作確認済み',
    notes: 'SYNTHETIC',
    rarityEvidence: '',
    rarityUrl: '',
    revision: 1,
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    sources: [],
    comparables: [],
  };
  p.comparables = [100, 150, 200].map((price) =>
    comparable({
      productId: p.id,
      brand: p.brand,
      model: p.model,
      variant: p.variant,
      price: String(price),
    })
  );
  const r: ResearchCandidate = {
    id: randomUUID(),
    name: 'SYNTHETIC Canon EOS M',
    brand: 'Canon',
    model: 'EOS M',
    category: 'カメラ・レンズ',
    variant: 'black',
    condition: '中古・動作確認済み',
    price: '1000',
    domesticShipping: '0',
    bundle: false,
    url: 'https://example.com/item',
    referenceProductId: null,
    useReference: false,
    stage: '未選別',
    revision: 1,
    fingerprint: randomUUID(),
    raw: 'SYNTHETIC',
    query: 'Canon EOS M',
    searchUrl: 'https://example.com/search',
    capturedAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    productId: null,
  };
  const d: DemandObservation = {
    id: randomUUID(),
    category: 'カメラ・レンズ',
    query: 'Canon EOS M body',
    brand: 'Canon',
    model: 'EOS M',
    condition: '中古',
    scope: 'SYNTHETIC SAME SCOPE',
    startDate: '2026-08-21',
    endDate: '2026-09-19',
    observedDate: '2026-09-19',
    soldCount: 12,
    soldUnit: '成約出品数',
    activeCount: 10,
    medianUsd: '150',
    soldUrl: 'https://www.ebay.com/sh/research',
    activeUrl: 'https://www.ebay.com/sh/research',
    evidence: 'SYNTHETIC',
    comparableScope: true,
    createdAt: NOW.toISOString(),
  };
  return {
    watchedSellers: [],
    sellerListings: [],
    sellerListingEvents: [],
    watchlist: [],
    marketSnapshots: [],
    treasures: [],
    procurementSources: [],
    saleOutcomes: [],
    demandObservations: [d],
    marketProfiles: [p],
    research: [r],
    products: [],
    comparables: [],
    sources: [],
    assertions: [],
    history: [],
    searches: [],
    analyses: [],
    cameraCatalog: [],
    settings: { ...settings },
  };
}

it('需要・実売・国内候補をつないで価格差確認へ進める', () => {
  const rows = demandOpportunities(fixture(), NOW);
  expect(rows).toHaveLength(1);
  expect(rows[0].stage).toBe('価格差候補を確認');
  expect(rows[0].soldSamples).toBe(3);
  expect(rows[0].domesticCount).toBe(1);
  expect(rows[0].provisionalCount).toBe(1);
  expect(rows[0].bestProfit).not.toBeNull();
});

it('実売資料がなければ国内価格より先に相場調査へ誘導する', () => {
  const d = fixture();
  d.marketProfiles = [];
  const row = demandOpportunities(d, NOW)[0];
  expect(row.stage).toBe('実売相場を補う');
  expect(row.marketEntryId).toBeNull();
});
