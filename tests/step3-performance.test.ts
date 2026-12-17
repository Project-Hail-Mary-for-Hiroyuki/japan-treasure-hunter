import { describe, it, expect, vi, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { product, settings } from './fixtures';

const png1x1 = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
);

describe('Step 3: サーバー個別クエリ・DBキャッシュ・ヘルスチェック', () => {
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
    const dir = mkdtempSync(path.join(os.tmpdir(), 'jth-step3-'));
    dirs.push(dir);
    vi.stubEnv('JTH_DATA_DIR', dir);
    vi.resetModules();
    return dir;
  }

  it('db() インスタンスをキャッシュし、healthCheck() が正常応答する', async () => {
    setupTempDir();
    const storage = await import('../src/server/db');
    const repo = await import('../src/server/repository');

    const first = storage.db();
    const second = storage.db();
    expect(second).toBe(first);
    expect(repo.healthCheck()).toEqual({ ok: true });

    // close された場合でも安全に再オープンできること
    storage.sqlite().close();
    const reopened = storage.db();
    expect(reopened).not.toBe(first);
    expect(repo.healthCheck()).toEqual({ ok: true });
  });

  it('readUploadedImage が sources と market_profiles の両方の画像参照を json_extract / json_each で判定する', async () => {
    const dir = setupTempDir();
    const repo = await import('../src/server/repository');
    const markets = await import('../src/server/market-profiles');

    const {
      id: _id,
      status: _status,
      createdAt: _createdAt,
      updatedAt: _updatedAt,
      revision: _revision,
      ...prodInput
    } = product;
    const p = repo.createProduct(prodInput);
    const src = repo.addImage(p.id, png1x1, 'product image', '');
    expect(repo.readUploadedImage(src.fileHash!).equals(png1x1)).toBe(true);

    // 独立相場（market_profiles）の Sold スクショ画像も取得できること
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
    const draftId = randomUUID();
    const draftsDir = path.join(dir, 'import-drafts');
    mkdirSync(draftsDir, { recursive: true });
    writeFileSync(path.join(draftsDir, draftId + '.png'), png1x1);
    writeFileSync(
      path.join(draftsDir, draftId + '.json'),
      JSON.stringify({
        engine: 'test',
        rawText: 'Canon EOS M Sold 2026-09-10 USD 200 https://www.ebay.com/itm/123456789012',
        expiresAt: new Date(Date.now() + 3600000).toISOString(),
      })
    );
    markets.importBatch(profile.id, {
      revision: profile.revision,
      text: 'Canon EOS M\nSold 2026-09-10\nUSD 200\nhttps://www.ebay.com/itm/123456789012',
      query: 'Canon EOS M',
      url: 'https://www.ebay.com/sch/i.html?_nkw=Canon+EOS+M',
      screenshotId: draftId,
    });
    const savedProfile = repo.dataset().marketProfiles.find((x) => x.id === profile.id)!;
    const marketHash = savedProfile.sources.find((s) => s.fileHash)?.fileHash;
    expect(marketHash).toBeTruthy();
    expect(repo.readUploadedImage(marketHash!).equals(png1x1)).toBe(true);

    // 未参照のハッシュは 404
    const unusedHash = '0'.repeat(64);
    writeFileSync(path.join(dir, 'uploads', unusedHash + '.png'), png1x1);
    try {
      repo.readUploadedImage(unusedHash);
      expect.unreachable('未参照ハッシュは拒否されるはず');
    } catch (e) {
      expect(e).toBeInstanceOf(repo.AppError);
      expect((e as InstanceType<typeof repo.AppError>).status).toBe(404);
    }
  });

  it('個別クエリヘルパーが対象データのみを返す', async () => {
    setupTempDir();
    const repo = await import('../src/server/repository');
    const {
      id: _id,
      status: _status,
      createdAt: _createdAt,
      updatedAt: _updatedAt,
      revision: _revision,
      ...prodInput
    } = product;
    const p1 = repo.createProduct({ ...prodInput, name: 'P1' });
    const p2 = repo.createProduct({ ...prodInput, name: 'P2' });
    repo.saveSettings(settings);

    expect(repo.listProducts().map((x) => x.id)).toEqual([p1.id, p2.id]);
    expect(repo.listCameraCatalog().length).toBeGreaterThan(0);
    expect(repo.getSettings().fx).toBe(settings.fx);
    expect(repo.productSources(p1.id).every((s) => s.productId === p1.id)).toBe(true);
    expect(repo.productSources(p2.id).every((s) => s.productId === p2.id)).toBe(true);
  });
});
