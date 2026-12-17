import { spawnSync } from 'node:child_process';
import { mkdirSync, existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const keychain = spawnSync(process.execPath, [path.join(root, 'scripts/build-keychain.mjs')], {
  stdio: 'inherit',
});
if (keychain.status !== 0) process.exit(1);
const source = path.join(root, 'native/RecognizeScreenshot.swift');
const dir = path.join(root, '.native'),
  binary = path.join(dir, 'screenshot-ocr');
if (process.platform !== 'darwin') {
  console.error('スクリーンショット文字認識はmacOS専用です');
  process.exit(1);
}
mkdirSync(dir, { recursive: true, mode: 0o700 });
const hash = createHash('sha256').update(readFileSync(source)).update(process.arch).digest('hex');
if (
  existsSync(binary) &&
  existsSync(binary + '.hash') &&
  readFileSync(binary + '.hash', 'utf8') === hash
)
  process.exit(0);
console.log('Mac用のスクリーンショット文字認識を準備しています…');
const result = spawnSync(
  '/usr/bin/xcrun',
  ['swiftc', '-O', '-framework', 'Vision', '-framework', 'ImageIO', source, '-o', binary + '.tmp'],
  { stdio: 'inherit', timeout: 120000 }
);
if (result.status !== 0) {
  console.error('文字認識の準備に失敗しました。Xcode Command Line Toolsを確認してください。');
  process.exit(1);
}
renameSync(binary + '.tmp', binary);
writeFileSync(binary + '.hash', hash);
