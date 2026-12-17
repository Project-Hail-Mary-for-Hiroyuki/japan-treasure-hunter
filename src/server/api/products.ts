import sharp from 'sharp';
import { z } from 'zod';
import { safeUrl } from '../../lib/model';
import {
  saveManualMarketSnapshot,
  saveMarketSnapshot,
  saveSaleOutcome,
  saveTreasure,
} from '../intelligence';
import * as repo from '../repository';
import { json, type ApiSegments } from './http';

async function normalizeUploadedImage(body: unknown) {
  const x = z
    .object({
      base64: z.string().max(14_000_000),
      description: z.string().trim().min(1).max(3000),
      url: safeUrl,
    })
    .parse(body);
  const input = Buffer.from(x.base64, 'base64');
  if (input.length > 10_000_000) throw new repo.AppError('画像は10MB以下にしてください', 413);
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
  if (image.length > 10_000_000) throw new repo.AppError('画像変換後のサイズが大きすぎます', 413);
  return { image, description: x.description, url: x.url };
}

export async function handleProductsPost(
  [area, rawProductId, action, rawChildId]: ApiSegments,
  body: unknown
): Promise<Response | null> {
  if (area !== 'products') return null;
  if (!rawProductId) return json(repo.createProduct(body), 201);
  const productId = z.uuid().parse(rawProductId);
  if (action === 'sold-batches') return json(repo.importSoldBatch(productId, body), 201);
  if (action === 'sold-review') {
    const batchId = z.uuid().parse(rawChildId);
    return json(repo.reviewSoldRow(productId, batchId, body));
  }
  if (action === 'comparable-edit') {
    const comparableId = z.uuid().parse(rawChildId);
    return json(repo.updateComparable(productId, comparableId, body));
  }
  if (action === 'edit') {
    const x = z.object({ product: z.unknown(), revision: z.number().int() }).parse(body);
    return json(repo.updateProduct(productId, x.product, x.revision));
  }
  if (action === 'comparables') return json(repo.createComparable(productId, body), 201);
  if (action === 'exclude') {
    const comparableId = z.uuid().parse(rawChildId);
    repo.excludeComparable(productId, comparableId);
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
    const { image, description, url } = await normalizeUploadedImage(body);
    return json(repo.addImage(productId, image, description, url));
  }
  return null;
}
