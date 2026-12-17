import { it, expect } from 'vitest';
import Database from 'better-sqlite3';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
it('v4の既存テーブルと行を変えず最新schemaへ移行する', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'jth-migration-'));
  process.env.JTH_DATA_DIR = dir;
  const legacy = new Database(path.join(dir, 'treasure.sqlite'));
  legacy.exec(
    "CREATE TABLE products(id TEXT PRIMARY KEY,data TEXT); INSERT INTO products VALUES ('preserve','existing'); PRAGMA user_version = 4;"
  );
  legacy.close();
  const { sqlite } = await import('../src/server/db');
  const db = sqlite();
  expect(db.pragma('user_version', { simple: true })).toBe(10);
  expect(db.prepare('SELECT * FROM products').all()).toEqual([
    { id: 'preserve', data: 'existing' },
  ]);
  expect(db.prepare('SELECT * FROM demand_observations').all()).toEqual([]);
  expect(db.prepare('SELECT * FROM market_snapshots').all()).toEqual([]);
  expect(db.prepare('SELECT * FROM treasures').all()).toEqual([]);
  expect(db.prepare('SELECT * FROM procurement_sources').all()).toEqual([]);
  expect(db.prepare('SELECT * FROM sale_outcomes').all()).toEqual([]);
  expect(db.prepare('SELECT * FROM watchlist').all()).toEqual([]);
  expect(db.prepare('SELECT * FROM watched_sellers').all()).toEqual([]);
  expect(db.prepare('SELECT * FROM seller_listings').all()).toEqual([]);
  expect(db.prepare('SELECT * FROM seller_listing_events').all()).toEqual([]);
  db.close();
});
