import { beforeAll, it, expect } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { emptyCameraState, cameraStateReason, type CameraState } from '../src/lib/camera';
import { emptyProduct, productInput } from '../src/lib/model';
import { exclusionReason } from '../src/lib/domain';
import { comparable, product } from './fixtures';
let repo: typeof import('../src/server/repository');
beforeAll(async () => {
  process.env.JTH_DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'jth-camera-'));
  repo = await import('../src/server/repository');
});
const state: CameraState = {
  ...emptyCameraState,
  appearance: '小傷あり',
  appearanceBasis: '写真で判断',
  operation: '出品者が動作確認済み',
  kit: 'ボディのみ',
  kitBasis: '出品者の説明',
  optics: '対象外（ボディのみ）',
  accessories: ['バッテリー'],
  accessoriesBasis: '出品者の説明',
};
it('初期機種は出典を持ち、同じメーカー型番を重複追加できない', () => {
  expect(repo.dataset().cameraCatalog).toHaveLength(3);
  expect(repo.dataset().cameraCatalog.every((c) => c.sourceUrl)).toBe(true);
  expect(() =>
    repo.addCamera({
      brand: 'canon',
      model: 'EOSM',
      type: 'ミラーレス',
      year: null,
      aliases: [],
      sourceUrl: '',
      notes: '',
    })
  ).toThrow('登録済み');
});
it('未知の発売年・個体状態を推測せず保存し、再編集とバックアップで保持する', () => {
  const m = repo.addCamera({
    brand: 'SYNTHETIC',
    model: 'TEST CAMERA',
    type: 'フィルムカメラ',
    year: null,
    aliases: [],
    sourceUrl: '',
    notes: 'TEST ONLY',
  });
  const input = {
    ...emptyProduct,
    name: 'TEST ONLY',
    category: 'カメラ・レンズ',
    brand: m.brand,
    model: m.model,
    catalogId: m.id,
    cameraState: emptyCameraState,
  };
  const p = repo.createProduct(input);
  expect(p.identity).toBe('不明');
  expect(p.cameraState).toEqual(emptyCameraState);
  expect(m.year).toBeNull();
  const updated = repo.updateProduct(
    p.id,
    { ...input, cameraState: state, condition: '中古・動作確認済み' },
    p.revision
  );
  expect(updated.cameraState).toEqual(state);
  expect(updated.identity).toBe('不明');
  const before = repo.dataset(),
    backup = repo.backup();
  repo.restore(backup);
  expect(repo.dataset()).toEqual(before);
  expect(() => repo.createProduct({ ...input, model: 'DIFFERENT' })).toThrow('一致しません');
});
it('動作状態との矛盾した入力はAPIでも拒否する', () => {
  expect(
    productInput.safeParse({ ...emptyProduct, name: 'TEST', cameraState: state }).success
  ).toBe(false);
});
it('保存状態が不足・異なる事例を同一商品チェックだけで統計に採用しない', () => {
  expect(cameraStateReason(state, state)).toBeNull();
  expect(cameraStateReason(state, { ...state, operation: '自分で動作確認済み' })).toBeNull();
  for (const other of [
    undefined,
    emptyCameraState,
    { ...state, appearance: '破損あり' as const },
    { ...state, accessories: [] },
    { ...state, kit: 'レンズ付き' as const },
    { ...state, optics: 'カビ' as const },
  ])
    expect(
      exclusionReason({ ...product, cameraState: state }, comparable({ cameraState: other }))
    ).not.toBeNull();
  expect(exclusionReason(product, comparable())).toBeNull();
});
it('旧バックアップは移行できるが、不正な機種参照の復旧は拒否する', () => {
  const backup = repo.backup(),
    payload = JSON.parse(backup.payload);
  delete payload.data.cameraCatalog;
  for (const p of payload.data.products) {
    delete p.catalogId;
    delete p.cameraState;
  }
  const pack = (v: unknown) => {
    const raw = JSON.stringify(v);
    return { ...backup, payload: raw, sha256: createHash('sha256').update(raw).digest('hex') };
  };
  expect(repo.validateBackup(pack(payload)).cameraCatalog).toBe(0);
  const corrupt = JSON.parse(backup.payload);
  corrupt.data.cameraCatalog = [];
  expect(() => repo.validateBackup(pack(corrupt))).toThrow('機種の参照');
});
