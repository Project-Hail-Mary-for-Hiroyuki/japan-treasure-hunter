import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, readFileSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
const port = '4317',
  url = 'http://127.0.0.1:' + port;
const next = path.join(root, 'node_modules/next/dist/bin/next');
const runtime = path.join(root, 'data/runtime.json');
mkdirSync(path.dirname(runtime), { recursive: true, mode: 0o700 });
if (!existsSync(next)) {
  console.error('初回準備が必要です。READMEの「npm ci」を実行してください。');
  process.exit(1);
}
try {
  const previous = JSON.parse(readFileSync(runtime, 'utf8'));
  const args = spawnSync('ps', ['-p', String(previous.pid), '-o', 'args='], {
    encoding: 'utf8',
  }).stdout;
  if (args.includes(path.join(root, 'scripts/launch.mjs'))) {
    console.log('すでに起動しています: ' + url);
    if (!process.argv.includes('--no-open')) spawn('open', [url]);
    process.exit(0);
  }
} catch {}
const probe = await fetch(url, { signal: AbortSignal.timeout(800) }).catch(() => null);
if (probe) {
  console.error('ポート4317が使用中です。既存のアプリを終了してから再実行してください。');
  process.exit(1);
}
console.log('Japan Treasure Hunter を準備しています…');
const ocr = spawnSync(process.execPath, [path.join(root, 'scripts/build-ocr.mjs')], {
  cwd: root,
  stdio: 'inherit',
});
if (ocr.status !== 0) {
  console.error('文字認識を準備できなかったため起動を中止しました。');
  process.exit(1);
}
const build = spawnSync(process.execPath, [next, 'build'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' },
});
if (build.status !== 0) process.exit(build.status ?? 1);
const child = spawn(process.execPath, [next, 'start', '--hostname', '127.0.0.1', '--port', port], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' },
});
writeFileSync(
  runtime,
  JSON.stringify({ pid: process.pid, serverPid: child.pid, startedAt: new Date().toISOString() }),
  { mode: 0o600 }
);
let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  child.kill('SIGTERM');
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
child.on('exit', (code) => {
  try {
    unlinkSync(runtime);
  } catch {}
  process.exit(code ?? 0);
});
for (let i = 0; i < 50; i++) {
  const response = await fetch(url + '/api/data', { signal: AbortSignal.timeout(1000) }).catch(
    () => null
  );
  if (response?.ok) {
    console.log(
      '\n起動しました: ' +
        url +
        '\n終了はこのウインドウで Control+C、または 終了.command をダブルクリック。'
    );
    if (!process.argv.includes('--no-open')) spawn('open', [url]);
    break;
  }
  await new Promise((r) => setTimeout(r, 200));
}
