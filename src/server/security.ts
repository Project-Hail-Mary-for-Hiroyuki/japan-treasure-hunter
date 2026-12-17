import { AppError } from './repository';
export function guard(request: Request) {
  const host = request.headers.get('host') ?? '';
  if (!/^(127\.0\.0\.1|localhost):4317$/.test(host))
    throw new AppError('ローカルの正規アドレスからアクセスしてください', 403);
  if (request.headers.get('sec-fetch-site') === 'cross-site')
    throw new AppError('別サイトからのアクセスは許可されていません', 403);
  const origin = request.headers.get('origin');
  if (origin && origin !== `http://${host}`) throw new AppError('送信元が一致しません', 403);
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    if (!origin || request.headers.get('x-jth-request') !== '1')
      throw new AppError('アプリ画面から操作してください', 403);
  }
}
export async function readJson(request: Request, max = 1_000_000) {
  if (!request.headers.get('content-type')?.startsWith('application/json'))
    throw new AppError('JSON形式で送信してください', 415);
  const reader = request.body?.getReader();
  if (!reader) throw new AppError('入力がありません');
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > max) {
      await reader.cancel();
      throw new AppError('ファイルが大きすぎます', 413);
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new AppError('JSONを読み取れません');
  }
}
