import { it, expect } from 'vitest';
import { guard, readJson } from '../src/server/security';
const request = (headers: Record<string, string>) =>
  new Request('http://127.0.0.1:4317/api/products', { method: 'POST', headers });
it('DNS rebinding Hostを拒否', () =>
  expect(() => guard(request({ host: 'attacker.example:4317' }))).toThrow());
it('別サイトからの送信を拒否', () =>
  expect(() =>
    guard(request({ host: '127.0.0.1:4317', origin: 'https://example.com', 'x-jth-request': '1' }))
  ).toThrow());
it('ローカルからの明示的リクエストを許可', () =>
  expect(() =>
    guard(
      request({ host: '127.0.0.1:4317', origin: 'http://127.0.0.1:4317', 'x-jth-request': '1' })
    )
  ).not.toThrow());
it('Content-Lengthがなくても大きな本文を拒否', async () => {
  const r = new Request('http://localhost', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '"abcdef"',
  });
  await expect(readJson(r, 3)).rejects.toThrow('大きすぎ');
});
