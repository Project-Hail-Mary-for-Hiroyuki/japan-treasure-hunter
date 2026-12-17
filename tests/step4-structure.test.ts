import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { product } from './fixtures';

const png1x1 = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
);

describe('Step 4: API分割・SQLite安全退避・一時draft掃除', () => {
  const dirs: string[] = [];

  afterEach(async () => {
    try {
      const { sqlite } = await import('../src/server/db');
      sqlite().close();
    } catch {}
    vi.unstubAllEnvs();
    vi.resetModules();
    while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
  });

  function setupTempDir() {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'jth-step4-'));
    dirs.push(dir);
    vi.stubEnv('JTH_DATA_DIR', dir);
    vi.resetModules();
    return dir;
  }

  it('分割された API ディスパッチャが health・products・404・CSRFガードを正しく処理する', async () => {
    setupTempDir();
    const { dispatchApiRequest } = await import('../src/server/api');

    const healthRes = await dispatchApiRequest(
      new Request('http://127.0.0.1:4317/api/health', {
        method: 'GET',
        headers: { host: '127.0.0.1:4317' },
      }),
      ['health']
    );
    expect(healthRes.status).toBe(200);
    expect(await healthRes.json()).toEqual({ ok: true });

    const {
      id: _id,
      status: _status,
      createdAt: _createdAt,
      updatedAt: _updatedAt,
      revision: _revision,
      ...prodInput
    } = product;

    // X-JTH-Request ヘッダなしは 403
    const blockedRes = await dispatchApiRequest(
      new Request('http://127.0.0.1:4317/api/products', {
        method: 'POST',
        headers: {
          host: '127.0.0.1:4317',
          origin: 'http://127.0.0.1:4317',
          'content-type': 'application/json',
        },
        body: JSON.stringify(prodInput),
      }),
      ['products']
    );
    expect(blockedRes.status).toBe(403);

    // 正規ヘッダ付き POST で 201 作成
    const createRes = await dispatchApiRequest(
      new Request('http://127.0.0.1:4317/api/products', {
        method: 'POST',
        headers: {
          host: '127.0.0.1:4317',
          origin: 'http://127.0.0.1:4317',
          'content-type': 'application/json',
          'x-jth-request': '1',
        },
        body: JSON.stringify(prodInput),
      }),
      ['products']
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { id: string; name: string };
    expect(created.name).toBe(prodInput.name);

    // 未知パスは 404
    const notFoundRes = await dispatchApiRequest(
      new Request('http://127.0.0.1:4317/api/unknown-area', {
        method: 'GET',
        headers: { host: '127.0.0.1:4317' },
      }),
      ['unknown-area']
    );
    expect(notFoundRes.status).toBe(404);
  });

  it('restore() が SQLite スナップショット（VACUUM INTO）で安全退避し、退避前データを保持する', async () => {
    const dir = setupTempDir();
    const repo = await import('../src/server/repository');
    const {
      id: _id,
      status: _status,
      createdAt: _createdAt,
      updatedAt: _updatedAt,
      revision: _revision,
      ...prodInput
    } = product;

    const first = repo.createProduct({ ...prodInput, name: 'Before Backup' });
    const snap = repo.backup();
    const second = repo.createProduct({ ...prodInput, name: 'Added Before Restore' });

    const { safetyBackup } = repo.restore(snap);
    expect(safetyBackup).toMatch(/^before-restore-\d+-[a-f0-9]{8}\.sqlite$/);
    const safetyPath = path.join(dir, 'backups', safetyBackup);
    expect(existsSync(safetyPath)).toBe(true);

    // 復旧後は first のみ残る
    expect(repo.listProducts().map((p) => p.id)).toEqual([first.id]);

    // 退避された SQLite スナップショットには復旧直前の second まで含まれている
    const savedDb = new Database(safetyPath, { readonly: true });
    try {
      const ids = (savedDb.prepare('SELECT id FROM products').all() as { id: string }[]).map(
        (r) => r.id
      );
      expect(ids).toEqual(expect.arrayContaining([first.id, second.id]));
    } finally {
      savedDb.close();
    }
  });

  it('importSoldBatch と market-profiles の importBatch が使用済み import-drafts を削除する', async () => {
    const dir = setupTempDir();
    const repo = await import('../src/server/repository');
    const markets = await import('../src/server/market-profiles');
    const draftsDir = path.join(dir, 'import-drafts');
    mkdirSync(draftsDir, { recursive: true });

    const makeDraft = () => {
      const draftId = randomUUID();
      writeFileSync(path.join(draftsDir, draftId + '.png'), png1x1);
      writeFileSync(
        path.join(draftsDir, draftId + '.json'),
        JSON.stringify({
          engine: 'test',
          rawText: 'Canon EOS M Sold 2026-09-10 USD 200 https://www.ebay.com/itm/123456789012',
          expiresAt: new Date(Date.now() + 3600000).toISOString(),
        })
      );
      return draftId;
    };

    const {
      id: _id,
      status: _status,
      createdAt: _createdAt,
      updatedAt: _updatedAt,
      revision: _revision,
      ...prodInput
    } = product;
    const p = repo.createProduct(prodInput);
    const prodDraft = makeDraft();
    repo.importSoldBatch(p.id, {
      text: 'Canon EOS M\nSold 2026-09-10\nUSD 200\nhttps://www.ebay.com/itm/123456789012',
      query: 'Canon EOS M',
      url: 'https://www.ebay.com/sch/i.html?_nkw=Canon+EOS+M',
      screenshotId: prodDraft,
    });
    expect(existsSync(path.join(draftsDir, prodDraft + '.png'))).toBe(false);
    expect(existsSync(path.join(draftsDir, prodDraft + '.json'))).toBe(false);

    const profile = markets.createProfile({
      brand: 'Canon',
      model: 'EOS M',
      category: 'カメラ・レンズ',
      variant: 'Body',
      condition: '中古・動作確認済み',
      notes: '',
      rarityEvidence: '',
      rarityUrl: '',
    });
    const marketDraft = makeDraft();
    markets.importBatch(profile.id, {
      revision: profile.revision,
      text: 'Canon EOS M\nSold 2026-09-10\nUSD 200\nhttps://www.ebay.com/itm/123456789012',
      query: 'Canon EOS M',
      url: 'https://www.ebay.com/sch/i.html?_nkw=Canon+EOS+M',
      screenshotId: marketDraft,
    });
    expect(existsSync(path.join(draftsDir, marketDraft + '.png'))).toBe(false);
    expect(existsSync(path.join(draftsDir, marketDraft + '.json'))).toBe(false);
  });
});
