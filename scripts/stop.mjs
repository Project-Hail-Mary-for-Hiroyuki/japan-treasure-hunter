import { readFileSync, unlinkSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = process.env.JTH_DATA_DIR
  ? path.resolve(process.env.JTH_DATA_DIR)
  : path.join(root, 'data');
const runtime = path.join(dataDir, 'runtime.json');
try {
  const { pid } = JSON.parse(readFileSync(runtime, 'utf8'));
  const args = spawnSync('ps', ['-p', String(pid), '-o', 'args='], { encoding: 'utf8' }).stdout;
  if (!args.includes(path.join(root, 'scripts/launch.mjs'))) throw new Error('not running');
  process.kill(pid, 'SIGTERM');
  console.log('Japan Treasure Hunter に終了を要求しました。');
} catch {
  console.log(
    'このランチャーで起動したアプリは実行されていません。npm run dev / start の場合は、そのターミナルで Control+C を押してください。'
  );
  try {
    unlinkSync(runtime);
  } catch {}
}
