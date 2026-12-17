import { saveSellerSale } from '@/server/seller-sales';
import {
  importWatchlist,
  listWatchlist,
  promoteWatchlist,
  updateWatchlist,
} from '@/server/watchlist';
import {
  registerSeller,
  editSeller,
  deleteSeller,
  researchSellerListing,
  saveListingReference,
  removeListingReference,
  listSellerWatch,
  refreshSeller,
  setSellerListingStatus,
  saveSellerListingToWatchlist,
} from '@/server/seller-watch';
import { watchlistSellers, sellerSignals } from '@/lib/watchlist';
import { z } from 'zod';
import sharp from 'sharp';
import * as markets from '@/server/market-profiles';
import * as repo from '@/server/repository';
import { saveDemandObservation, saveDemandObservations } from '@/server/demand';
import {
  recheckTreasure,
  saveManualMarketSnapshot,
  saveMarketSnapshot,
  saveProcurementSource,
  saveSaleOutcome,
  saveTreasure,
} from '@/server/intelligence';
import { guard, readJson } from '@/server/security';
import { safeUrl, scenarioSchema } from '@/lib/model';
import { previewCsv, importCsv, exportCsv } from '@/server/csv';
import { recognizeScreenshot, discardScreenshot } from '@/server/screenshot';
import { importResearch, updateResearch, promoteResearch } from '@/server/research';
import { ebay } from '@/server/ebay';
import { keychain } from '@/server/keychain';
import { runWebResearch } from '@/server/research-assistant';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ path: string[] }> };
function json(value: unknown, status = 200) {
  return Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
}
async function handle(req: Request, context: Context) {
  try {
    guard(req);
    const { path: segments } = await context.params;
    const [area, productId, action, childId] = segments;
    if (req.method === 'GET') {
      if (area === 'seller-watch' && !productId) return json(listSellerWatch());
      if (area === 'watchlist' && !productId) return json({ items: listWatchlist() });
      if (area === 'watchlist' && productId === 'sellers') {
        const items = listWatchlist();
        return json({ sellers: watchlistSellers(items), signals: sellerSignals(items) });
      }
      if (area === 'health' && !productId) return json(repo.healthCheck());
      if (area === 'ebay' && productId === 'status') return json(await keychain('status'));
      if (area === 'camera-catalog') return json(repo.listCameraCatalog());
      if (area === 'data') return json(repo.dataset());
      if (area === 'csv-export' || area === 'csv-template')
        return new Response(
          area === 'csv-export'
            ? exportCsv({ products: repo.listProducts() })
            : '\uFEFFname,category,brand,model,variant,price,domesticShipping,purchaseFee,url,notes\r\n',
          {
            headers: {
              'Content-Type': 'text/csv; charset=utf-8',
              'Cache-Control': 'no-store',
              'Content-Disposition': `attachment; filename="${area}.csv"`,
            },
          }
        );
      if (area === 'backup')
        return new Response(JSON.stringify(repo.backup()), {
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
            'Content-Disposition': `attachment; filename="treasure-backup-${new Date().toISOString().slice(0, 10)}.json"`,
          },
        });
      if (area === 'images' && productId && /^[a-f0-9]{64}$/.test(productId)) {
        return new Response(repo.readUploadedImage(productId), {
          headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=3600' },
        });
      }
    }
    if (req.method === 'POST') {
      const body = await readJson(
        req,
        area === 'watchlist'
          ? 100000
          : area === 'restore' || area === 'validate-backup'
            ? 75_000_000
            : action === 'images' || area === 'screenshot'
              ? 15_000_000
              : 1_000_000
      );
      if (area === 'seller-watch') {
        if (!productId) return json(registerSeller(body), 201);
        if (productId === 'listings') {
          z.uuid().parse(action);
          if (childId === 'research') return json(await researchSellerListing(action, body));
          if (childId === 'reference') return json(saveListingReference(action));
          if (childId === 'unreference') return json(removeListingReference(action));
          if (childId === 'save') return json(saveSellerListingToWatchlist(action));
          if (childId === 'ignore') return json(setSellerListingStatus(action, 'IGNORED'));
          if (childId === 'restore') return json(setSellerListingStatus(action, 'ACTIVE'));
        }
        z.uuid().parse(productId);
        if (action === 'sales') return json(saveSellerSale(productId, body));
        if (action === 'refresh') return json(await refreshSeller(productId));
        if (action === 'edit') return json(editSeller(productId, body));
        if (action === 'delete') return json(deleteSeller(productId));
      }
      if (area === 'watchlist') {
        if (productId === 'import' && !action) return json(await importWatchlist(body));
        if (productId === 'sync' && !action)
          throw new repo.AppError(
            'eBayアカウント同期には追加設定が必要です。現在は商品URLから取り込めます',
            409
          );
        z.uuid().parse(productId);
        if (action === 'promote') return json(promoteWatchlist(productId, body));
        if (action === 'edit') return json(updateWatchlist(productId, body));
        if (action === 'ignore') return json(updateWatchlist(productId, { status: 'ignored' }));
        if (action === 'review') return json(updateWatchlist(productId, { status: 'reviewing' }));
      }
      if (area === 'web-research') return json(await runWebResearch(body));
      if (area === 'ebay') {
        if (productId === 'credentials') return json(await ebay.saveCredentials(body));
        if (productId === 'check') return json(await ebay.check());
        if (productId === 'search') return json(await ebay.search(body));
        if (productId === 'apply') {
          const x = z
            .object({
              productId: z.uuid(),
              selectionId: z.uuid(),
              revision: z.number().int(),
              buyerShippingUsd: z.string(),
              buyerTaxUsd: z.string(),
              shippingQuote: scenarioSchema.shape.shippingQuote,
            })
            .strict()
            .parse(body);
          return json(
            repo.saveEbayTrial(x.productId, ebay.selected(x.selectionId), {
              revision: x.revision,
              buyerShippingUsd: x.buyerShippingUsd,
              buyerTaxUsd: x.buyerTaxUsd,
              shippingQuote: x.shippingQuote,
            })
          );
        }
      }
      if (area === 'market-profiles') {
        if (!productId) return json(markets.createProfile(body), 201);
        z.uuid().parse(productId);
        if (action === 'edit') return json(markets.updateProfile(productId, body));
        if (action === 'comparables') return json(markets.saveComparable(productId, body), 201);
        if (action === 'comparable-edit') {
          z.uuid().parse(childId);
          return json(markets.saveComparable(productId, body, childId));
        }
        if (action === 'sold-batches') return json(markets.importBatch(productId, body), 201);
        if (action === 'sold-review') {
          z.uuid().parse(childId);
          return json(markets.reviewRow(productId, childId, body));
        }
      }
      if (area === 'demand-observations' && productId === 'batch')
        return json(saveDemandObservations(body), 201);
      if (area === 'demand-observations' && !productId)
        return json(saveDemandObservation(body), 201);
      if (area === 'procurement-sources' && !productId)
        return json(saveProcurementSource(body), 201);
      if (area === 'treasures' && productId && action === 'recheck') {
        z.uuid().parse(productId);
        return json(recheckTreasure(productId));
      }
      if (area === 'camera-catalog') return json(repo.addCamera(body), 201);
      if (area === 'research') {
        if (!productId) return json(importResearch(body), 201);
        if (action === 'edit') return json(updateResearch(productId, body));
        if (action === 'promote') return json(promoteResearch(productId, body), 201);
      }
      if (area === 'screenshot') {
        if (!productId) return json(await recognizeScreenshot(body));
        z.uuid().parse(productId);
        if (action === 'discard') {
          await discardScreenshot(productId);
          return json({ ok: true });
        }
        if (action === 'register') return json(repo.registerScreenshot(productId, body), 201);
      }
      if (area === 'products') {
        if (!productId) return json(repo.createProduct(body), 201);
        z.uuid().parse(productId);
        if (action === 'sold-batches') return json(repo.importSoldBatch(productId, body), 201);
        if (action === 'sold-review') {
          z.uuid().parse(childId);
          return json(repo.reviewSoldRow(productId, childId, body));
        }
        if (action === 'comparable-edit') {
          z.uuid().parse(childId);
          return json(repo.updateComparable(productId, childId, body));
        }
        if (action === 'edit') {
          const x = z.object({ product: z.unknown(), revision: z.number().int() }).parse(body);
          return json(repo.updateProduct(productId, x.product, x.revision));
        }
        if (action === 'comparables') return json(repo.createComparable(productId, body), 201);
        if (action === 'exclude') {
          z.uuid().parse(childId);
          repo.excludeComparable(productId, childId);
          return json({ ok: true });
        }
        if (action === 'searches') return json(repo.createSearch(productId, body));
        if (action === 'analysis') return json(repo.saveAnalysis(productId, body));
        if (action === 'market-snapshot') return json(saveMarketSnapshot(productId), 201);
        if (action === 'product-research-snapshot')
          return json(saveManualMarketSnapshot(productId, body), 201);
        if (action === 'treasure') return json(saveTreasure(productId), 201);
        if (action === 'sale-outcome') return json(saveSaleOutcome(productId, body));
        if (action === 'status') {
          repo.changeStatus(productId, body);
          return json({ ok: true });
        }
        if (action === 'images') {
          const x = z
            .object({
              base64: z.string().max(14_000_000),
              description: z.string().trim().min(1).max(3000),
              url: safeUrl,
            })
            .parse(body);
          const input = Buffer.from(x.base64, 'base64');
          if (input.length > 10_000_000)
            throw new repo.AppError('画像は10MB以下にしてください', 413);
          let image: Buffer;
          try {
            const pipeline = sharp(input, { limitInputPixels: 25_000_000, animated: false });
            const metadata = await pipeline.metadata();
            if (!['jpeg', 'png', 'webp'].includes(metadata.format ?? '')) throw new Error('format');
            image = await pipeline
              .rotate()
              .resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true })
              .png()
              .toBuffer();
          } catch {
            throw new repo.AppError('この画像を読み取れません。JPEG・PNG・WebPをご利用ください');
          }
          if (image.length > 10_000_000)
            throw new repo.AppError('画像変換後のサイズが大きすぎます', 413);
          return json(repo.addImage(productId, image, x.description, x.url));
        }
      }
      if (area === 'settings') return json(repo.saveSettings(body));
      if (area === 'csv-preview')
        return json(previewCsv(z.object({ csv: z.string() }).parse(body).csv));
      if (area === 'csv-import')
        return json(importCsv(z.object({ csv: z.string() }).parse(body).csv));
      if (area === 'validate-backup') return json(repo.validateBackup(body));
      if (area === 'restore') return json(repo.restore(body));
    }
    return json({ error: 'この操作は利用できません' }, 404);
  } catch (e) {
    if (e instanceof z.ZodError)
      return json({ error: e.issues.map((x) => x.message).join(' / ') }, 400);
    if (e instanceof repo.AppError) return json({ error: e.message }, e.status);
    // 個人情報・入力・SQL・認証情報をログへ出さない。
    console.error('JTH request failed', e instanceof Error ? e.name : 'Unknown');
    return json({ error: '処理を完了できませんでした。データを確認して再度お試しください' }, 500);
  }
}
export const GET = handle;
export const POST = handle;
