import { it, expect, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

it('adds the sales evidence index to v9 without rewriting existing rows or adding tables', async () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'jth-sales-v9-'));
  vi.stubEnv('JTH_DATA_DIR', directory);
  try {
    const initial = await import('../src/server/db');
    const sellers = await import('../src/server/seller-watch');
    sellers.registerSeller({ seller: 'preserve_v9_seller' });
    const connection = initial.sqlite();
    connection.pragma('user_version = 9');
    connection.exec('DROP INDEX seller_sale_evidence_unique');
    const tables = connection
      .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
      .all() as { name: string }[];
    const before = Object.fromEntries(
      tables.map(({ name }) => [name, connection.prepare(`SELECT * FROM ${name} ORDER BY 1`).all()])
    );
    connection.close();
    vi.resetModules();
    const migrated = await import('../src/server/db');
    const next = migrated.sqlite();
    expect(next.pragma('user_version', { simple: true })).toBe(10);
    expect(
      next.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all()
    ).toEqual(tables);
    for (const { name } of tables)
      expect(next.prepare(`SELECT * FROM ${name} ORDER BY 1`).all()).toEqual(before[name]);
    expect(
      next
        .prepare(
          "SELECT name FROM sqlite_master WHERE type='index' AND name='seller_sale_evidence_unique'"
        )
        .get()
    ).toBeDefined();
    next.close();
  } finally {
    vi.unstubAllEnvs();
    vi.resetModules();
    rmSync(directory, { recursive: true, force: true });
  }
});
