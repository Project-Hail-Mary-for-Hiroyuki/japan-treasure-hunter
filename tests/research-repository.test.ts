import { beforeAll, describe, it, expect } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { researchInput, emptyProduct } from '../src/lib/model';
import { researchToProduct } from '../src/lib/research';
let repo: typeof import('../src/server/repository'),
  research: typeof import('../src/server/research');
beforeAll(async () => {
  process.env.JTH_DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'jth-research-'));
  repo = await import('../src/server/repository');
  research = await import('../src/server/research');
});
const batch = (text: string) => ({
  text,
  query: '合成テスト・中古',
  searchUrl: 'https://example.com/search',
  selected: [0],
});
describe('候補保存・重複・バックアップ', () => {
  it('未知の金額を保持し、再送時に重複を作らない', () => {
    const b = batch('Canon EOS M\nhttps://jp.mercari.com/item/m1001');
    expect(research.importResearch(b).created).toBe(1);
    expect(research.importResearch(b).skipped).toBe(1);
    const r = repo.dataset().research[0];
    expect(r.price).toBeNull();
    expect(r.domesticShipping).toBeNull();
    expect(r.query).toBe(b.query);
    expect(repo.dataset().products).toHaveLength(0);
  });
  it('URL不明の同じ名前と価格は別の出品の可能性があるため勝手に統合しない', () => {
    const b = { ...batch('Canon EOS M\n¥29000\nCanon EOS M\n¥29000'), selected: [0, 1] };
    expect(research.importResearch(b).created).toBe(2);
    expect(research.importResearch(b).skipped).toBe(2);
  });
  it('既存商品URLは検索パラメータ違いでも重複として扱う', () => {
    repo.createProduct({
      ...emptyProduct,
      name: 'already',
      url: 'https://jp.mercari.com/item/m2002',
    });
    expect(
      research.importResearch(
        batch('Canon EOS M\n¥29000\nhttps://jp.mercari.com/item/m2002?utm_source=search')
      ).skipped
    ).toBe(1);
  });
  it('不正な選択が1件でもあれば保存を巻き戻す', () => {
    const before = repo.dataset().research.length;
    expect(() =>
      research.importResearch({ ...batch('Canon EOS M\n¥23000'), selected: [0, 99] })
    ).toThrow();
    expect(repo.dataset().research).toHaveLength(before);
  });
  it('別画面から古い候補を上書きしない・不正な参照を保存しない', () => {
    const r = repo.dataset().research[0];
    const v = researchInput.strip().parse(r);
    research.updateResearch(r.id, { revision: r.revision, value: { ...v, price: '29000' } });
    expect(() => research.updateResearch(r.id, { revision: r.revision, value: v })).toThrow(
      '別の画面'
    );
    expect(() =>
      research.updateResearch(r.id, {
        revision: r.revision + 1,
        value: { ...v, referenceProductId: randomUUID() },
      })
    ).toThrow('参照先');
  });
  it('詳細化は出典を保ち、同定を確定しない。再送しても1商品', () => {
    const r = repo.dataset().research[0];
    const input = {
      revision: r.revision,
      product: { ...researchToProduct(r), domesticShipping: '0' },
      reuseConfirmed: false,
      referenceProductId: null,
      referenceRevision: null,
    };
    const p = research.promoteResearch(r.id, input);
    expect(p.identity).toBe('推定');
    expect(research.promoteResearch(r.id, input).id).toBe(p.id);
    expect(
      repo
        .dataset()
        .sources.some(
          (s) =>
            s.productId === p.id &&
            s.raw.includes('research-import') &&
            s.query === '合成テスト・中古'
        )
    ).toBe(true);
  });
  it('候補を含むバックアップを復旧できる', () => {
    const before = repo.dataset(),
      backup = repo.backup();
    expect(repo.validateBackup(backup).research).toBe(before.research.length);
    research.importResearch(batch('PILOT H-2085\n¥3200'));
    repo.restore(backup);
    expect(repo.dataset()).toEqual(before);
  });
  it('旧版のバックアップも読み込める', () => {
    const backup = repo.backup(),
      payload = JSON.parse(backup.payload);
    delete payload.data.research;
    const text = JSON.stringify(payload),
      old = { ...backup, payload: text, sha256: createHash('sha256').update(text).digest('hex') };
    expect(repo.validateBackup(old).research).toBe(0);
  });
  it('参照先がないバックアップを拒否', () => {
    const backup = repo.backup(),
      payload = JSON.parse(backup.payload);
    payload.data.research[0].referenceProductId = randomUUID();
    const text = JSON.stringify(payload);
    expect(() =>
      repo.validateBackup({
        ...backup,
        payload: text,
        sha256: createHash('sha256').update(text).digest('hex'),
      })
    ).toThrow('候補の参照');
  });
});
