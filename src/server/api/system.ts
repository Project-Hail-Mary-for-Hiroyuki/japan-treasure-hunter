import { z } from 'zod';
import { exportCsv, importCsv, previewCsv } from '../csv';
import * as repo from '../repository';
import { json, type ApiSegments } from './http';

const CSV_TEMPLATE =
  '\uFEFFname,category,brand,model,variant,price,domesticShipping,purchaseFee,url,notes\r\n';

export async function handleSystemGet([area, id]: ApiSegments): Promise<Response | null> {
  if (area === 'health' && !id) return json(repo.healthCheck());
  if (area === 'camera-catalog') return json(repo.listCameraCatalog());
  if (area === 'data') return json(repo.dataset());
  if (area === 'csv-export' || area === 'csv-template') {
    return new Response(
      area === 'csv-export' ? exportCsv({ products: repo.listProducts() }) : CSV_TEMPLATE,
      {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Cache-Control': 'no-store',
          'Content-Disposition': `attachment; filename="${area}.csv"`,
        },
      }
    );
  }
  if (area === 'backup') {
    return new Response(JSON.stringify(repo.backup()), {
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'Content-Disposition': `attachment; filename="treasure-backup-${new Date().toISOString().slice(0, 10)}.json"`,
      },
    });
  }
  if (area === 'images' && id && /^[a-f0-9]{64}$/.test(id)) {
    return new Response(repo.readUploadedImage(id), {
      headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=3600' },
    });
  }
  return null;
}

export async function handleSystemPost(
  [area]: ApiSegments,
  body: unknown
): Promise<Response | null> {
  if (area === 'camera-catalog') return json(repo.addCamera(body), 201);
  if (area === 'settings') return json(repo.saveSettings(body));
  if (area === 'csv-preview')
    return json(previewCsv(z.object({ csv: z.string() }).parse(body).csv));
  if (area === 'csv-import') return json(importCsv(z.object({ csv: z.string() }).parse(body).csv));
  if (area === 'validate-backup') return json(repo.validateBackup(body));
  if (area === 'restore') return json(repo.restore(body));
  return null;
}
