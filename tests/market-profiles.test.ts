import { beforeAll, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { randomUUID, createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { comparableInput, type MarketProfile } from '../src/lib/model';
import { marketProduct } from '../src/lib/discovery';
import { marketStats } from '../src/lib/domain';
import { comparable } from './fixtures';
import { emptyCameraState } from '../src/lib/camera';
let repo: typeof import('../src/server/repository'),
  markets: typeof import('../src/server/market-profiles'),
  dir: string;
beforeAll(async () => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'jth-profile-'));
  process.env.JTH_DATA_DIR = dir;
  repo = await import('../src/server/repository');
  markets = await import('../src/server/market-profiles');
});
const info = {
  brand: 'Canon',
  model: 'EOS M',
  category: 'カメラ・レンズ' as const,
  variant: 'black',
  condition: '中古・動作確認済み' as const,
  notes: 'SYNTHETIC ONLY',
  rarityEvidence: '',
  rarityUrl: '',
};
const day = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
function value() {
  return comparableInput.strip().parse(
    comparable({
      brand: 'Canon',
      model: 'EOS M',
      variant: 'black',
      soldDate: day,
      capturedAt: new Date().toISOString(),
    })
  );
}
function get(id: string) {
  return repo.dataset().marketProfiles.find((p) => p.id === id)!;
}
function batch(p: MarketProfile, title = 'Canon EOS M Body Only', extra = {}) {
  return markets.importBatch(p.id, {
    revision: get(p.id).revision,
    text: `Sold ${day}\n${title}\nUS $100.00\nBuy It Now\nhttps://www.ebay.com/itm/999999999999`,
    query: 'SYNTHETIC ONLY',
    url: 'https://www.ebay.com/sch/i.html?LH_Sold=1',
    ...extra,
  });
}
it('仕入れ商品を作らず機種別相場を保存できる', () => {
  const before = repo.dataset();
  const p = markets.createProfile(info);
  expect(p.sources).toHaveLength(1);
  expect(repo.dataset().products).toEqual(before.products);
  expect(repo.dataset().comparables).toEqual(before.comparables);
});
it('出典を保ち、事例重複と古い編集を原子的に拒否する', () => {
  const p = markets.createProfile(info),
    v = value();
  markets.saveComparable(p.id, { revision: 1, value: v });
  const before = get(p.id);
  expect(() => markets.saveComparable(p.id, { revision: 2, value: v })).toThrow('登録済み');
  expect(get(p.id)).toEqual(before);
  expect(() => markets.updateProfile(p.id, { revision: 1, value: info })).toThrow('別の画面');
  markets.saveComparable(
    p.id,
    { revision: 2, value: { ...v, price: '200' } },
    before.comparables[0].id
  );
  expect(get(p.id).comparables).toHaveLength(1);
  expect(get(p.id).sources.slice(0, 2)).toEqual(before.sources);
  expect(get(p.id).sources.at(-1)?.raw).toContain('"price":"100"');
});
it('一括取り込みだけで実売を増やさず、確認後に採用。再送は重複しない', () => {
  const p = markets.createProfile(info),
    b = batch(p);
  const original = get(p.id).sources;
  expect(get(p.id).comparables).toHaveLength(0);
  expect(batch(p).duplicate).toBe(true);
  const review = {
    action: 'save',
    index: 0,
    revision: 2,
    soldObserved: true,
    same: true,
    priceConfirmed: true,
    value: value(),
  };
  markets.reviewRow(p.id, b.sourceId, review);
  expect(markets.reviewRow(p.id, b.sourceId, review)).toEqual({ alreadyReviewed: true });
  expect(get(p.id).sources.slice(0, 2)).toEqual(original);
  expect(marketStats(marketProduct(get(p.id)), get(p.id).comparables).count).toBe(1);
});
it('別機種を同一として承認できず、明示的な転記修正と原文を残す', () => {
  const p = markets.createProfile(info),
    b = batch(p, 'Canon EOS M10 Body Only');
  const v = {
    action: 'save',
    index: 0,
    revision: 2,
    soldObserved: true,
    same: true,
    priceConfirmed: true,
    value: value(),
  };
  expect(() => markets.reviewRow(p.id, b.sourceId, v)).toThrow('一致しません');
  expect(get(p.id).revision).toBe(2);
  markets.reviewRow(p.id, b.sourceId, { ...v, transcriptionCorrected: true });
  expect(get(p.id).sources.find((s) => s.id === b.sourceId)?.raw).toContain('EOS M10');
});
it('画像付き相場資料をバックアップで復元し、壊れた出典参照は拒否', () => {
  const p = markets.createProfile(info),
    id = randomUUID();
  mkdirSync(path.join(dir, 'import-drafts'), { recursive: true });
  const bytes = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j8ioAAAAASUVORK5CYII=',
    'base64'
  );
  writeFileSync(
    path.join(dir, 'import-drafts', id + '.json'),
    JSON.stringify({
      expiresAt: new Date(Date.now() + 60000).toISOString(),
      engine: 'SYNTHETIC',
      rawText: 'SYNTHETIC',
    })
  );
  writeFileSync(path.join(dir, 'import-drafts', id + '.png'), bytes);
  batch(p, undefined, { screenshotId: id });
  const before = repo.dataset(),
    backup = repo.backup();
  expect(repo.validateBackup(backup).images).toBe(1);
  markets.createProfile({ ...info, model: 'EOS M2' });
  repo.restore(backup);
  expect(repo.dataset()).toEqual(before);
  const payload = JSON.parse(backup.payload);
  payload.data.marketProfiles.find(
    (x: MarketProfile) => x.comparables.length
  ).comparables[0].sourceId = randomUUID();
  const text = JSON.stringify(payload);
  expect(() =>
    repo.validateBackup({
      ...backup,
      payload: text,
      sha256: createHash('sha256').update(text).digest('hex'),
    })
  ).toThrow('相場資料の参照');
});
it('旧バックアップの相場一覧は空として読み込む', () => {
  const backup = repo.backup(),
    payload = JSON.parse(backup.payload);
  delete payload.data.marketProfiles;
  const text = JSON.stringify(payload);
  expect(
    repo.validateBackup({
      ...backup,
      payload: text,
      sha256: createHash('sha256').update(text).digest('hex'),
    }).marketProfiles
  ).toBe(0);
});

it('状態の詳細を解除した編集で古い値を残さず、元の条件は履歴に残す', () => {
  const p = markets.createProfile({
    ...info,
    condition: '中古・未確認',
    cameraState: emptyCameraState,
  });
  markets.updateProfile(p.id, { revision: 1, value: { ...info, condition: '中古・未確認' } });
  expect(get(p.id).cameraState).toBeUndefined();
  expect(get(p.id).sources[0].raw).toContain('cameraState');
});
