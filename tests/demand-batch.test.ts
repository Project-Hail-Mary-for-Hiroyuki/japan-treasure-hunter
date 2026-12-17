import { beforeAll, it, expect } from 'vitest';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
let repo: typeof import('../src/server/repository'), demand: typeof import('../src/server/demand');
beforeAll(async () => {
  process.env.JTH_DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'jth-demand-batch-'));
  repo = await import('../src/server/repository');
  demand = await import('../src/server/demand');
});
function value(query: string) {
  const date = new Date().toISOString().slice(0, 10);
  return {
    category: 'カメラ・レンズ' as const,
    query,
    brand: 'Canon',
    model: '',
    condition: '中古' as const,
    scope: 'SYNTHETIC same scope',
    startDate: date,
    endDate: date,
    observedDate: date,
    soldCount: 3,
    soldUnit: '成約出品数' as const,
    activeCount: 5,
    medianUsd: '100',
    soldUrl: 'https://example.com/sold/' + encodeURIComponent(query),
    activeUrl: 'https://example.com/active/' + encodeURIComponent(query),
    evidence: 'Synthetic batch test',
    comparableScope: true,
  };
}
it('複数の需要観測を一括保存し、重複再送と途中保存を防ぐ', () => {
  const a = value('SYNTHETIC A'),
    b = value('SYNTHETIC B');
  expect(demand.saveDemandObservations({ items: [a, b] })).toHaveLength(2);
  expect(repo.dataset().demandObservations).toHaveLength(2);
  demand.saveDemandObservations({ items: [a, b] });
  expect(repo.dataset().demandObservations).toHaveLength(2);
  const before = repo.dataset().demandObservations.length;
  expect(() =>
    demand.saveDemandObservations({
      items: [value('SYNTHETIC C'), { ...value('SYNTHETIC D'), observedDate: '2099-01-01' }],
    })
  ).toThrow();
  expect(repo.dataset().demandObservations).toHaveLength(before);
});
