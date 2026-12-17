import { beforeAll, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { extractScreenshot, type Ocr } from '../src/lib/screenshot';
import { emptyProduct } from '../src/lib/model';
const ocr = (texts: string[]): Ocr => ({
  engine: 'SYNTHETIC OCR TEST',
  lines: texts.map((text, i) => ({
    text,
    confidence: 0.95,
    x: 0.1,
    y: i * 0.08,
    width: 0.8,
    height: 0.05,
  })),
});
it('商品型番・商品価格・送料込を別々に抽出', () => {
  const r = extractScreenshot(
    ocr(['SEIKO DOLCE 8J41-6140', '¥8,500', '送料込み（出品者負担）', '目立った傷や汚れなし'])
  );
  expect(r.candidates).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ field: 'model', value: '8J41-6140', status: '推定' }),
      expect.objectContaining({ field: 'price', value: '8500' }),
      expect.objectContaining({ field: 'domesticShipping', value: '0' }),
    ])
  );
});
it('月々の支払額を商品価格に採用しない', () => {
  const r = extractScreenshot(ocr(['¥8,500', '月々¥300から']));
  expect(r.candidates.filter((x) => x.field === 'price').map((x) => x.value)).toEqual(['8500']);
});
it('複数価格は単一の正解と決めない', () => {
  const r = extractScreenshot(ocr(['¥8,500', '¥7,900']));
  expect(r.candidates.filter((x) => x.field === 'price')).toHaveLength(2);
  expect(r.warnings.join('')).toContain('商品価格の候補が複数');
});
it('不明送料や写真だけから事実を補完しない', () => {
  const r = extractScreenshot(ocr(['SEIKO', '着払い']));
  expect(r.candidates.some((x) => x.field === 'domesticShipping')).toBe(false);
  expect(r.candidates.some((x) => x.field === 'model')).toBe(false);
  expect(r.warnings.join('')).toContain('国内送料は不明');
});
it('動作確認済みという文字を動作の確認事実へ昇格しない', () => {
  expect(extractScreenshot(ocr(['動作確認済み'])).candidates).toContainEqual(
    expect.objectContaining({ field: 'condition', value: '中古・未確認', status: '推定' })
  );
});
it('曖昧な文字Oを0へ勝手に補正しない', () =>
  expect(extractScreenshot(ocr(['8J41-614O'])).candidates).not.toContainEqual(
    expect.objectContaining({ field: 'model', value: '8J41-6140' })
  ));
it('読み取り元の原文と各候補の根拠を残す', () => {
  const r = extractScreenshot(ocr(['ＰＩＬＯＴ H-2085']));
  expect(r.rawText).toBe('ＰＩＬＯＴ H-2085');
  expect(r.candidates.find((x) => x.field === 'model')?.evidence).toBe('ＰＩＬＯＴ H-2085');
});
let repo: typeof import('../src/server/repository'), folder: string;
beforeAll(async () => {
  folder = mkdtempSync(path.join(os.tmpdir(), 'jth-screenshot-test-'));
  process.env.JTH_DATA_DIR = folder;
  repo = await import('../src/server/repository');
});
async function draft() {
  const id = randomUUID(),
    dir = path.join(folder, 'import-drafts');
  mkdirSync(dir, { recursive: true });
  const data = {
    ...ocr(['SEIKO 8J41-6140', '¥8,500']),
    id,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 86400000).toISOString(),
  };
  writeFileSync(path.join(dir, id + '.json'), JSON.stringify(data));
  writeFileSync(
    path.join(dir, id + '.png'),
    await sharp({ create: { width: 5, height: 5, channels: 3, background: '#eee' } })
      .png()
      .toBuffer()
  );
  return id;
}
it('確認操作なしの登録を拒否', async () => {
  const id = await draft(),
    before = repo.dataset().products.length;
  expect(() =>
    repo.registerScreenshot(id, { product: { ...emptyProduct, name: 'test' }, reviewed: false })
  ).toThrow();
  expect(repo.dataset().products).toHaveLength(before);
});
it('登録は画像・OCR候補・人間の修正を保存し、型番を確定しない', async () => {
  const id = await draft(),
    p = repo.registerScreenshot(id, {
      product: {
        ...emptyProduct,
        name: 'TEST SCREENSHOT',
        brand: 'SEIKO',
        model: '8J41-6140',
        price: '8000',
        identity: '確認済み',
        identityEvidence: 'this is not physical identification',
      },
      reviewed: true,
    });
  expect(p.identity).toBe('推定');
  const d = repo.dataset();
  const src = d.sources.find((x) => x.query === 'screenshot-import:' + id)!;
  expect(src.fileHash).toBeTruthy();
  expect(JSON.parse(src.raw).reviewedValues.price).toBe('8000');
  expect(d.assertions).toContainEqual(
    expect.objectContaining({
      productId: p.id,
      origin: 'ocr',
      field: 'price',
      value: '8500',
      verification: '推定',
    })
  );
  const before = d.products.length;
  expect(
    repo.registerScreenshot(id, { product: { ...emptyProduct, name: 'test' }, reviewed: true }).id
  ).toBe(p.id);
  expect(repo.dataset().products).toHaveLength(before);
  const b = repo.backup();
  repo.restore(b);
  expect(repo.dataset().sources.find((x) => x.id === src.id)).toEqual(src);
});
it('期限切れの画像は商品を作らない', async () => {
  const id = await draft(),
    file = path.join(folder, 'import-drafts', id + '.json');
  writeFileSync(
    file,
    JSON.stringify({
      ...ocr(['test']),
      id,
      createdAt: '2020-01-01T00:00:00Z',
      expiresAt: '2020-01-02T00:00:00Z',
    })
  );
  expect(() =>
    repo.registerScreenshot(id, { product: { ...emptyProduct, name: 'test' }, reviewed: true })
  ).toThrow('期限');
});
