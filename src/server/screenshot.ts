import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { z } from 'zod';
import { dataDir } from './db';
import { AppError } from './repository';
import { extractScreenshot, ocrSchema, type ScreenshotDraft } from '../lib/screenshot';
const exec = promisify(execFile);
const draftsDir = path.join(dataDir, 'import-drafts');
// Single OCR subprocess per application process; don't run multiple heavy models.
let working = false;
async function purge() {
  await fs.mkdir(draftsDir, { recursive: true, mode: 0o700 });
  let count = 0;
  for (const name of await fs.readdir(draftsDir)) {
    if (!/^[a-f0-9-]{36}\.(json|png)$/.test(name)) continue;
    const target = path.join(draftsDir, name),
      stat = await fs.stat(target);
    if (Date.now() - stat.mtimeMs > 86400000) await fs.unlink(target).catch(() => {});
    else if (name.endsWith('.json')) count++;
  }
  if (count >= 20)
    throw new AppError(
      '未登録の画像が20件あります。先に登録するか、不要な読み取り結果を破棄してください',
      429
    );
}
export async function recognizeScreenshot(input: unknown): Promise<ScreenshotDraft> {
  const value = z
    .object({ base64: z.string().max(14_000_000) })
    .strict()
    .parse(input);
  if (working) throw new AppError('別の画像を読み取り中です。少し待ってからお試しください', 429);
  working = true;
  const id = randomUUID(),
    imagePath = path.join(draftsDir, id + '.png');
  try {
    await purge();
    const bytes = Buffer.from(value.base64, 'base64');
    if (bytes.length > 10_000_000) throw new AppError('画像は10MB以下にしてください', 413);
    let normalized: Buffer;
    try {
      const image = sharp(bytes, { limitInputPixels: 25_000_000, animated: false });
      const metadata = await image.metadata();
      if (!['png', 'jpeg', 'webp'].includes(metadata.format ?? '')) throw new Error('format');
      normalized = await image
        .rotate()
        .resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true })
        .png()
        .toBuffer();
    } catch {
      throw new AppError('画像を読み取れません。PNG・JPEG・WebPをご利用ください');
    }
    if (normalized.length > 10_000_000)
      throw new AppError('変換後の画像が10MBを超えました。商品部分だけに切り取ってください', 413);
    await fs.writeFile(imagePath, normalized, { mode: 0o600 });
    let output: string;
    try {
      ({ stdout: output } = await exec(
        path.join(process.cwd(), '.native/screenshot-ocr'),
        [imagePath],
        { timeout: 25000, maxBuffer: 1_000_000 }
      ));
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      throw new AppError(
        code === 'ENOENT'
          ? '文字認識の準備が必要です。アプリを起動.commandから再起動してください'
          : '画像の文字認識を完了できませんでした。商品名と価格の部分を大きく撮り直してください',
        503
      );
    }
    const ocr = ocrSchema.parse(JSON.parse(output));
    if (!ocr.lines.length)
      throw new AppError(
        '文字が見つかりませんでした。商品名・価格・説明が写ったスクリーンショットを選んでください'
      );
    const result: ScreenshotDraft = {
      id,
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 86400000).toISOString(),
      engine: ocr.engine,
      lines: ocr.lines,
      ...extractScreenshot(ocr),
    };
    if (JSON.stringify(result).length > 65000)
      throw new AppError(
        '読み取り範囲が大きすぎます。商品名・価格・状態の部分に切り取ってください'
      );
    await fs.writeFile(path.join(draftsDir, id + '.json'), JSON.stringify(result), { mode: 0o600 });
    return result;
  } catch (e) {
    await fs.unlink(imagePath).catch(() => {});
    throw e;
  } finally {
    working = false;
  }
}
export async function discardScreenshot(id: string) {
  z.uuid().parse(id);
  await Promise.all(
    ['png', 'json'].map((ext) => fs.unlink(path.join(draftsDir, id + '.' + ext)).catch(() => {}))
  );
}
