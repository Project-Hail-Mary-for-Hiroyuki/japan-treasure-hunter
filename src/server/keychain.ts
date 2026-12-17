import { execFile } from 'node:child_process';
import path from 'node:path';
import { z } from 'zod';
import { AppError } from './repository';
export const credentialsSchema = z
  .object({
    clientId: z.string().trim().min(1).max(256),
    clientSecret: z.string().trim().min(1).max(256),
  })
  .strict();
export type Credentials = z.infer<typeof credentialsSchema>;
export async function keychain(
  operation: 'status' | 'read' | 'write',
  credentials?: Credentials
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      path.join(process.cwd(), '.native/ebay-keychain'),
      [operation],
      { timeout: 30000, maxBuffer: 16384 },
      (error, stdout) => {
        // execFile errors contain stdout/stderr: never propagate them to logs or clients.
        if (error) {
          reject(
            new AppError(
              'Macキーチェーンを利用できません。ロック解除とアクセス許可を確認してください',
              503
            )
          );
          return;
        }
        try {
          resolve(JSON.parse(stdout));
        } catch {
          reject(new AppError('キーチェーンの応答を読み取れません', 503));
        }
      }
    );
    child.stdin?.on('error', () => {});
    child.stdin?.end(
      operation === 'write' ? JSON.stringify(credentialsSchema.parse(credentials)) : ''
    );
  });
}
export async function readCredentials() {
  const value = credentialsSchema.safeParse(await keychain('read'));
  if (!value.success)
    throw new AppError('eBayのキーが未設定です。「AI・データ取得設定」で登録してください', 409);
  return value.data;
}
