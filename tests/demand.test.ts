import { describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { demandInput, demandAssessment, demandRows, type DemandInput } from '../src/lib/demand';
export const sample: DemandInput = {
  category: 'カメラ・レンズ',
  query: 'SYNTHETIC camera',
  brand: '',
  model: '',
  condition: '中古',
  scope: 'SYNTHETIC US used body only',
  startDate: '2026-08-29',
  endDate: '2026-09-27',
  observedDate: '2026-09-27',
  soldCount: 10,
  soldUnit: '成約出品数',
  activeCount: 10,
  medianUsd: '',
  soldUrl: 'https://example.com/sold',
  activeUrl: 'https://example.com/active',
  evidence: 'Synthetic test data, not market facts',
  comparableScope: true,
};
const now = new Date('2026-09-27T12:00:00Z');
describe('需要観測の根拠と分類', () => {
  it('30日を両端込みで計算する', () => {
    expect(demandAssessment(sample, now)).toMatchObject({
      days: 30,
      monthly: 10,
      ratio: 1,
      priority: 0,
    });
  });
  it('不明と0を区別する', () => {
    expect(demandAssessment({ ...sample, soldCount: null }, now).label).toBe('データ不足');
    expect(demandAssessment({ ...sample, soldCount: 0, activeCount: 0 }, now).label).toBe(
      '需要不足か希少か未判定'
    );
  });
  it('供給ゼロを無限大にしない', () => {
    expect(demandAssessment({ ...sample, activeCount: 0 }, now)).toMatchObject({
      ratio: null,
      priority: 1,
    });
  });
  it('販売個数と出品数の比率を作らない', () => {
    expect(demandAssessment({ ...sample, soldUnit: '販売個数' }, now)).toMatchObject({
      ratio: null,
      priority: 2,
    });
  });
  it('未確認と古い観測は優先しない', () => {
    expect(demandAssessment({ ...sample, comparableScope: false }, now).priority).toBe(4);
    expect(demandAssessment(sample, new Date('2026-10-06')).label).toBe('再調査');
  });
  it('少数標本を優先しない', () => {
    expect(demandAssessment({ ...sample, soldCount: 2, activeCount: 1 }, now).priority).toBe(2);
  });
  it('ゼロにも出典が必要、架空の中央値を拒否', () => {
    expect(demandInput.safeParse({ ...sample, soldCount: 0, soldUrl: '' }).success).toBe(false);
    expect(demandInput.safeParse({ ...sample, soldCount: 0, medianUsd: '100' }).success).toBe(
      false
    );
  });
  it('日付、負数、安全でないURLを拒否', () => {
    for (const change of [
      { startDate: '2026-02-30' },
      { startDate: '2026-09-28' },
      { soldCount: -1 },
      { activeUrl: 'javascript:alert(1)' },
    ])
      expect(demandInput.safeParse({ ...sample, ...change }).success).toBe(false);
  });
  it('重複期間を足さず最新の不足もそのまま表示、別範囲は別テーマ', () => {
    const old = { ...sample, id: randomUUID(), createdAt: '2026-09-27T01:00:00Z' },
      latest = { ...old, id: randomUUID(), soldCount: null, createdAt: '2026-09-27T02:00:00Z' };
    const rows = demandRows([old, latest, { ...old, id: randomUUID(), scope: 'different' }], now);
    expect(rows).toHaveLength(2);
    const group = rows.find((r) => r.history.length === 2)!;
    expect(group.observation.soldCount).toBeNull();
    expect(group.assessment.priority).toBe(4);
    expect(old.soldCount).toBe(10);
  });
});
