import { describe, it, expect, vi, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isSafeHttpUrl, isEbayUrl, localDateString, dayDiff } from '../src/lib/safe';
import { manualMarketSnapshotInput } from '../src/lib/intelligence';
import {
  webEvidenceSchema,
  extractWebCandidates,
  planWebResearch,
} from '../src/lib/research-assistant';
import { watchedSellerSchema } from '../src/lib/seller-watch-schema';
import { marketProfileInput, comparableInput } from '../src/lib/model';
import { emptyCameraState } from '../src/lib/camera';
import { assessment, marketStats } from '../src/lib/domain';
import { saleDateBoundsError } from '../src/lib/seller-sales';
import { product, comparable, settings, scenario } from './fixtures';

describe('P0-1 / P0-2: URL・ホスト名検証', () => {
  it('http/https 以外や認証情報付き URL を拒否する', () => {
    for (const bad of [
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'file:///etc/passwd',
      'https://user:pass@example.com/page',
      'not-a-url',
    ]) {
      expect(isSafeHttpUrl(bad), bad).toBe(false);
      expect(
        webEvidenceSchema.safeParse({ id: '1', title: 't', url: bad, snippet: '', engine: 'x' })
          .success,
        bad
      ).toBe(false);
    }
    expect(isSafeHttpUrl('https://example.com/item')).toBe(true);
    expect(isSafeHttpUrl('http://127.0.0.1:8080/search')).toBe(true);
  });

  it('watchedSellerSchema が危険な storeUrl を拒否する', () => {
    const base = {
      id: '11111111-1111-4111-8111-111111111111',
      sellerUsername: 'seller_one',
      sellerKey: 'seller_one',
      storeName: null,
      storeUrl: 'javascript:alert(1)',
      sellerCountry: null,
      feedbackPercentage: null,
      feedbackScore: null,
      tags: [],
      notes: '',
      status: 'active' as const,
      firstSeenAt: '2026-09-19T00:00:00.000Z',
      lastCheckedAt: null,
      lastSuccessfulCheckAt: null,
      lastError: null,
      partial: false,
      lastResultCount: 0,
      lastRequestCount: 0,
      createdAt: '2026-09-19T00:00:00.000Z',
      updatedAt: '2026-09-19T00:00:00.000Z',
    };
    expect(watchedSellerSchema.safeParse(base).success).toBe(false);
    expect(
      watchedSellerSchema.safeParse({ ...base, storeUrl: 'https://www.ebay.com/str/demo' }).success
    ).toBe(true);
  });

  it('evil-ebay.com などの偽装ドメインや非 http/https を eBay URL として拒否する', () => {
    for (const bad of [
      'https://evil-ebay.com/sh/research',
      'https://myebay.com/itm/123',
      'javascript://ebay.com/%0aalert(1)',
      'https://user:pass@www.ebay.com/sh/research',
    ]) {
      expect(isEbayUrl(bad), bad).toBe(false);
      expect(
        manualMarketSnapshotInput.safeParse({
          query: 'SEIKO 8J41',
          sourceUrl: bad,
          soldCount: 5,
          activeListingCount: 10,
          sellThroughPercent: 50,
          medianSoldPrice: 100,
          averageSoldPrice: null,
          p25SoldPrice: null,
          p75SoldPrice: null,
          minSoldPrice: null,
          maxSoldPrice: null,
          averageShipping: null,
          lastSoldDate: '2026-09-19',
          evidence: 'test',
        }).success,
        bad
      ).toBe(false);
    }
    expect(isEbayUrl('https://www.ebay.com/sh/research')).toBe(true);
    expect(isEbayUrl('https://ebay.com/itm/123456789012')).toBe(true);
  });

  it('extractWebCandidates は偽装 ebay ドメインを eBay 件数に含めない', () => {
    const plan = planWebResearch('中古レンズ', new Date('2026-09-28T04:00:00.000Z'));
    const candidates = extractWebCandidates(
      [
        {
          id: '1',
          title: 'Canon EF 50mm F1.8 STM Lens',
          url: 'https://evil-ebay.com/itm/1',
          snippet: '',
          engine: 'test',
        },
      ],
      plan
    );
    expect(candidates).toHaveLength(1);
    expect(candidates[0].rationale).not.toContain('eBay');
  });
});

describe('P0-3: SearXNG の IPv6 [::1]・リダイレクト拒否・URL フィルタ・サイズ上限', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('IPv6 ループバック http://[::1]:8080 を許可し、危険 URL を除外して redirect:error で呼び出す', async () => {
    vi.stubEnv('JTH_SEARXNG_URL', 'http://[::1]:8080');
    const calls: { url: string; init?: RequestInit }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL, init?: RequestInit) => {
        calls.push({ url: String(input), init });
        return new Response(
          JSON.stringify({
            results: [
              {
                title: 'Canon EF 50mm F1.8 STM',
                content: 'bad link',
                url: 'javascript:alert(1)',
                engines: ['test'],
              },
              {
                title: 'Canon EF 50mm F1.8 STM Lens',
                content: 'good link',
                url: 'https://example.com/lens',
                engines: ['test'],
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      })
    );
    const { runWebResearch } = await import('../src/server/research-assistant');
    const result = await runWebResearch({ prompt: 'ここ3ヶ月の中古Canonレンズを調べて' });
    expect(calls.length).toBeGreaterThan(0);
    expect(calls[0].url).toContain('http://[::1]:8080/search');
    expect(calls[0].init?.redirect).toBe('error');
    expect(result.evidence.every((e) => e.url.startsWith('https://'))).toBe(true);
    expect(result.evidence.some((e) => e.url.startsWith('javascript:'))).toBe(false);
  });

  it('2MB を超える SearXNG 応答を途中で拒否する', async () => {
    vi.stubEnv('JTH_SEARXNG_URL', 'http://127.0.0.1:8080');
    let cancelled = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        const stream = new ReadableStream<Uint8Array>({
          pull(controller) {
            controller.enqueue(new Uint8Array(600_000));
          },
          cancel() {
            cancelled = true;
          },
        });
        return new Response(stream, { status: 200 });
      })
    );
    const { runWebResearch } = await import('../src/server/research-assistant');
    await expect(runWebResearch({ prompt: 'ここ3ヶ月の中古Canonレンズを調べて' })).rejects.toThrow(
      '大きすぎます'
    );
    expect(cancelled).toBe(true);
  });
});

describe('P0-4: ローカル暦日ベースの日付境界チェック', () => {
  it('ローカル暦日の当日（例：UTC 前日の深夜 JST）を未来扱いせず採用し、翌日は拒否する', () => {
    const midnightJst = new Date('2026-09-19T16:00:00.000Z'); // UTC: 09-19, JST: 09-20 01:00
    const today = localDateString(midnightJst);
    const tomorrowDate = new Date(midnightJst.getTime() + 86400000);
    const tomorrow = localDateString(tomorrowDate);
    const eightDaysAgo = localDateString(new Date(midnightJst.getTime() - 8 * 86400000));

    expect(dayDiff(today, today)).toBe(0);
    expect(dayDiff(today, tomorrow)).toBe(-1);
    expect(dayDiff(today, eightDaysAgo)).toBe(8);

    const todayComp = comparable({ soldDate: today, capturedAt: midnightJst.toISOString() });
    const stats = marketStats(product, [todayComp], midnightJst);
    expect(stats.count).toBe(1);

    const futureComp = comparable({ soldDate: tomorrow, capturedAt: midnightJst.toISOString() });
    expect(marketStats(product, [futureComp], midnightJst).count).toBe(0);

    const validParsed = comparableInput.safeParse({
      title: 'SYNTHETIC',
      brand: 'SEIKO',
      model: '8J41-6140',
      variant: '白文字盤',
      condition: '中古・動作確認済み',
      kind: 'sold',
      match: '同一・人間確認済み',
      price: '100',
      shipping: '10',
      currency: 'USD',
      priceConfirmed: true,
      format: '固定価格',
      bestOffer: false,
      bundle: false,
      soldDate: today,
      sellerCountry: 'JP',
      buyerCountry: 'US',
      url: 'https://www.ebay.com/itm/123456789012',
      sourceName: 'test',
      query: 'test',
      capturedAt: midnightJst.toISOString(),
      evidence: 'test',
    });
    expect(validParsed.success).toBe(true);

    const aToday = assessment(
      product,
      [todayComp, todayComp, todayComp],
      [],
      { ...settings, fxDate: today },
      scenario,
      midnightJst
    );
    expect(aToday.redFlags).not.toContain('FX_STALE');

    const aFuture = assessment(
      product,
      [todayComp, todayComp, todayComp],
      [],
      { ...settings, fxDate: tomorrow },
      scenario,
      midnightJst
    );
    expect(aFuture.redFlags).toContain('FX_STALE');
    expect(aFuture.blocking.join('')).toContain('未来');

    const aStale = assessment(
      product,
      [todayComp, todayComp, todayComp],
      [],
      { ...settings, fxDate: eightDaysAgo },
      scenario,
      midnightJst
    );
    expect(aStale.redFlags).toContain('FX_STALE');

    expect(
      saleDateBoundsError({ soldDate: today, retrievedAt: midnightJst.toISOString() }, midnightJst)
    ).toBeNull();
    expect(
      saleDateBoundsError(
        { soldDate: tomorrow, retrievedAt: midnightJst.toISOString() },
        midnightJst
      )
    ).toContain('販売日');
  });
});

describe('P0-5: スキーマ整合・バックアップ検証・欠損画像404', () => {
  it('marketProfileInput は新品カメラと cameraState の組み合わせを許可し、中古の動作不一致は拒否する', () => {
    const base = {
      brand: 'Canon',
      model: 'EOS M',
      category: 'カメラ・レンズ' as const,
      variant: 'Body',
      condition: '新品' as const,
      cameraState: { ...emptyCameraState, operation: '未確認' as const },
      notes: '',
      rarityEvidence: '',
      rarityUrl: '',
    };
    expect(marketProfileInput.safeParse(base).success).toBe(true);
    expect(marketProfileInput.safeParse({ ...base, condition: '中古・動作確認済み' }).success).toBe(
      false
    );
  });

  it('validateBackup が 0.14 の追加テーブル件数も含めて返し、欠損画像アクセスは 404 を返す', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'jth-p0-'));
    vi.stubEnv('JTH_DATA_DIR', dir);
    vi.resetModules();
    try {
      const repo = await import('../src/server/repository');
      const sellers = await import('../src/server/seller-watch');
      sellers.registerSeller({ seller: 'backup_count_seller' });
      const b = repo.backup();
      const summary = repo.validateBackup(b);
      expect(summary).toMatchObject({
        watchedSellers: 1,
        sellerListings: 0,
        sellerListingEvents: 0,
        watchlist: 0,
        saleOutcomes: 0,
      });

      // DB に参照があるが物理ファイルが削除された画像の取得が 500 ではなく 404 (AppError) を返すことを確認
      const {
        id: _id,
        status: _s,
        createdAt: _c,
        updatedAt: _u,
        revision: _r,
        ...prodInput
      } = product;
      const p = repo.createProduct(prodInput);
      const png1x1 = Buffer.from(
        '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
        'hex'
      );
      const src = repo.addImage(p.id, png1x1, 'test image', '');
      expect(repo.readUploadedImage(src.fileHash!).equals(png1x1)).toBe(true);
      rmSync(path.join(dir, 'uploads', src.fileHash + '.png'));
      try {
        repo.readUploadedImage(src.fileHash!);
        expect.unreachable('欠損画像でエラーが発生するはず');
      } catch (e) {
        expect(e).toBeInstanceOf(repo.AppError);
        expect((e as InstanceType<typeof repo.AppError>).status).toBe(404);
      }
    } finally {
      const { sqlite } = await import('../src/server/db');
      sqlite().close();
      vi.unstubAllEnvs();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
