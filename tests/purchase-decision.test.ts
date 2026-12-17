import { describe, it, expect } from 'vitest';
import { assessment, profit, soldEconomics, nextResearchStep } from '../src/lib/domain';
import { decisionIntelligence } from '../src/lib/intelligence';
import { product, settings, scenario, comparable, NOW } from './fixtures';

const rows = () => Array.from({ length: 6 }, () => comparable({ price: '200' }));
const trial = { ...scenario, saleUsd: '200' };
describe('shared purchase policy', () => {
  it('display and approval use the same recommendation for current costs', () => {
    expect(assessment(product, rows(), [], settings, trial, NOW).recommendation).toBe('BUY');
    expect(decisionIntelligence(product, rows(), [], settings, trial, NOW).recommendation).toBe(
      'BUY'
    );
  });
  it.each(['fees', 'fx', 'risk', 'shipping', 'domestic', 'identity', 'active', 'price'] as const)(
    'blocks BUY for %s without relying on a score',
    (kind) => {
      const p = { ...product },
        s = { ...settings },
        v = { ...trial };
      if (kind === 'fees') s.ratesConfirmed = false;
      if (kind === 'fx') s.fxDate = '2026-01-01';
      if (kind === 'risk') p.blocked = true;
      if (kind === 'shipping')
        v.shippingQuote = {
          destination: 'US',
          weightGrams: 500,
          service: 'test',
          costYen: '1000',
          packagingYen: '100',
          source: 'synthetic',
          confirmed: false,
        };
      if (kind === 'domestic') p.domesticShipping = null;
      if (kind === 'identity') p.identity = '推定';
      if (kind === 'active') v.priceSourceKind = 'active';
      if (kind === 'price') v.priceEvidence = '';
      const a = assessment(p, rows(), [], s, v, NOW),
        b = decisionIntelligence(p, rows(), [], s, v, NOW);
      expect(a.recommendation).not.toBe('BUY');
      expect(b.recommendation).toBe(a.recommendation);
      expect(a.blocking.length).toBeGreaterThan(0);
    }
  );
  it('does not interpret a mention of Sold research as domestic unavailability', () => {
    expect(
      decisionIntelligence(
        { ...product, notes: 'eBay Soldを6件確認した' },
        rows(),
        [],
        settings,
        trial,
        NOW
      ).recommendation
    ).toBe('BUY');
  });
  it('zero observed supply and sales stays unknown, not SKIP', () => {
    const searches = [
      {
        id: product.id,
        productId: product.id,
        query: 'synthetic',
        url: 'https://example.com',
        observedAt: NOW.toISOString(),
        days: 30,
        soldCount: 0,
        activeCount: 0,
        complete: true,
        notes: 'synthetic',
      },
    ];
    expect(decisionIntelligence(product, [], searches, settings, trial, NOW).recommendation).toBe(
      'WATCH'
    );
  });
  it('a fresh unrelated source cannot conceal stale adopted Sold evidence', () => {
    const old = rows().map((c) => ({ ...c, capturedAt: '2026-08-01T00:00:00Z' }));
    const irrelevant = comparable({ model: 'DIFFERENT', capturedAt: NOW.toISOString() });
    expect(
      decisionIntelligence(product, [...old, irrelevant], [], settings, trial, NOW).redFlags
    ).toContain('STALE_SOURCE_DATA');
  });
  it('the target buy limit preserves the target profit and is separate from break-even', () => {
    const result = soldEconomics(product, settings, trial, rows(), NOW);
    expect(result.buyLimit).toBe(profit(product, settings, trial).buyLimit);
    expect(result.breakEvenBuyPrice! - result.buyLimit!).toBe(Number(settings.targetProfit));
    expect(
      profit({ ...product, price: String(result.buyLimit) }, settings, trial).net
    ).toBeGreaterThanOrEqual(Number(settings.targetProfit));
  });
  it('prioritizes identity confirmation even with a guessed model and price', () => {
    expect(nextResearchStep({ ...product, identity: '推定' }, rows(), NOW).key).toBe('identity');
  });
});
