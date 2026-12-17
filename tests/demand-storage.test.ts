import { beforeAll, it, expect } from 'vitest';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
let repo: typeof import('../src/server/repository'), demand: typeof import('../src/server/demand');
beforeAll(async () => {
  process.env.JTH_DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'jth-demand-'));
  repo = await import('../src/server/repository');
  demand = await import('../src/server/demand');
});
it('観測の再送・履歴・復旧・旧バックアップ互換性', () => {
  const date = new Date().toISOString().slice(0, 10),
    value = {
      category: '腕時計',
      query: 'SYNTHETIC',
      brand: '',
      model: '',
      condition: '中古',
      scope: 'Test only',
      startDate: date,
      endDate: date,
      observedDate: date,
      soldCount: 3,
      soldUnit: '成約出品数',
      activeCount: 5,
      medianUsd: '',
      soldUrl: 'https://example.com/sold',
      activeUrl: 'https://example.com/active',
      evidence: 'Synthetic',
      comparableScope: true,
    };
  const a = demand.saveDemandObservation(value);
  expect(demand.saveDemandObservation(value)).toEqual(a);
  demand.saveDemandObservation({ ...value, soldCount: null });
  expect(repo.dataset().demandObservations).toHaveLength(2);
  const before = repo.dataset(),
    backup = repo.backup();
  expect(repo.validateBackup(backup).demandObservations).toBe(2);
  repo.restore(backup);
  expect(repo.dataset()).toEqual(before);
  expect(() => demand.saveDemandObservation({ ...value, observedDate: '2099-01-01' })).toThrow();
  const payload = JSON.parse(backup.payload);
  delete payload.data.demandObservations;
  const raw = JSON.stringify(payload);
  // Reuse actual envelope field rather than bypass checksum validation.
  const old = { ...backup, payload: raw, sha256: createHash('sha256').update(raw).digest('hex') };
  expect(repo.validateBackup(old).demandObservations).toBe(0);
});
