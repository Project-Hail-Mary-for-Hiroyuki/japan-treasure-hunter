import Database from 'better-sqlite3';
import { cameraSeeds } from '../lib/camera';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { mkdirSync, chmodSync } from 'node:fs';
import path from 'node:path';

export const dataDir = process.env.JTH_DATA_DIR
  ? path.resolve(process.env.JTH_DATA_DIR)
  : path.join(process.cwd(), 'data');
let connection: Database.Database | undefined;
let drizzleDb: ReturnType<typeof drizzle> | undefined;
export function sqlite() {
  if (connection?.open) return connection;
  connection = undefined;
  drizzleDb = undefined;
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  mkdirSync(path.join(dataDir, 'uploads'), { recursive: true, mode: 0o700 });
  const filename = path.join(dataDir, 'treasure.sqlite');
  connection = new Database(filename);
  chmodSync(filename, 0o600);
  connection.pragma('journal_mode = WAL');
  connection.pragma('foreign_keys = ON');
  connection.pragma('busy_timeout = 5000');
  const version = connection.pragma('user_version', { simple: true }) as number;
  if (version > 10) throw new Error('このデータベースは新しいアプリで作成されています');
  if (version < 1)
    connection.transaction(() => {
      connection!.exec(`
      CREATE TABLE products(id TEXT PRIMARY KEY, revision INTEGER NOT NULL, data TEXT NOT NULL CHECK(json_valid(data)));
      CREATE TABLE sources(id TEXT PRIMARY KEY, product_id TEXT NOT NULL REFERENCES products(id), data TEXT NOT NULL CHECK(json_valid(data)));
      CREATE TABLE comparables(id TEXT PRIMARY KEY, product_id TEXT NOT NULL REFERENCES products(id), source_id TEXT NOT NULL REFERENCES sources(id), data TEXT NOT NULL CHECK(json_valid(data)));
      CREATE TABLE assertions(id TEXT PRIMARY KEY, product_id TEXT NOT NULL REFERENCES products(id), source_id TEXT NOT NULL REFERENCES sources(id), data TEXT NOT NULL CHECK(json_valid(data)));
      CREATE TABLE history(id TEXT PRIMARY KEY, product_id TEXT NOT NULL REFERENCES products(id), data TEXT NOT NULL CHECK(json_valid(data)));
      CREATE TABLE searches(id TEXT PRIMARY KEY, product_id TEXT NOT NULL REFERENCES products(id), data TEXT NOT NULL CHECK(json_valid(data)));
      CREATE TABLE analyses(id TEXT PRIMARY KEY, product_id TEXT NOT NULL REFERENCES products(id), data TEXT NOT NULL CHECK(json_valid(data)));
      CREATE TABLE settings(id INTEGER PRIMARY KEY, data TEXT NOT NULL CHECK(json_valid(data)));
      CREATE INDEX sources_product ON sources(product_id);
      CREATE INDEX comparables_product ON comparables(product_id);
      CREATE INDEX history_product ON history(product_id);
      CREATE INDEX assertions_product ON assertions(product_id);
      CREATE INDEX searches_product ON searches(product_id);
      CREATE INDEX analyses_product ON analyses(product_id);
      CREATE UNIQUE INDEX comparable_evidence_unique ON comparables(product_id, json_extract(data,'$.url'),json_extract(data,'$.soldDate'),json_extract(data,'$.kind'));
      PRAGMA user_version = 1;
    `);
    })();
  if (version < 2)
    connection.transaction(() => {
      connection!.exec(
        `CREATE TABLE research(id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL UNIQUE, data TEXT NOT NULL CHECK(json_valid(data))); PRAGMA user_version = 2;`
      );
    })();
  if (version < 3)
    connection.transaction(() => {
      connection!.exec(
        'CREATE TABLE camera_catalog(id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(json_valid(data))); PRAGMA user_version = 3;'
      );
      const insert = connection!.prepare('INSERT INTO camera_catalog(id,data) VALUES (?,?)');
      for (const model of cameraSeeds) insert.run(model.id, JSON.stringify(model));
    })();
  if (version < 4)
    connection.transaction(() => {
      connection!.exec(
        'CREATE TABLE market_profiles(id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(json_valid(data))); PRAGMA user_version = 4;'
      );
    })();
  if (version < 5)
    connection.transaction(() => {
      connection!.exec(
        'CREATE TABLE demand_observations(id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(json_valid(data))); PRAGMA user_version = 5;'
      );
    })();
  if (version < 6)
    connection.transaction(() => {
      connection!.exec(`
    CREATE TABLE market_snapshots(id TEXT PRIMARY KEY, product_id TEXT NOT NULL REFERENCES products(id), data TEXT NOT NULL CHECK(json_valid(data)));
    CREATE TABLE treasures(id TEXT PRIMARY KEY, product_id TEXT NOT NULL REFERENCES products(id), canonical_key TEXT NOT NULL UNIQUE, data TEXT NOT NULL CHECK(json_valid(data)));
    CREATE TABLE procurement_sources(id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(json_valid(data)));
    CREATE TABLE sale_outcomes(id TEXT PRIMARY KEY, product_id TEXT NOT NULL REFERENCES products(id), data TEXT NOT NULL CHECK(json_valid(data)));
    CREATE INDEX market_snapshots_product ON market_snapshots(product_id);
    CREATE INDEX treasures_product ON treasures(product_id);
    CREATE INDEX sale_outcomes_product ON sale_outcomes(product_id);
    PRAGMA user_version = 6;
  `);
    })();
  if (version < 7)
    connection.transaction(() => {
      connection!.exec(`
    CREATE TABLE watchlist(id TEXT PRIMARY KEY, ebay_item_id TEXT NOT NULL UNIQUE, linked_product_id TEXT REFERENCES products(id), data TEXT NOT NULL CHECK(json_valid(data)));
    PRAGMA user_version = 7;
  `);
    })();
  if (version < 8)
    connection.transaction(() => {
      connection!.exec(`
    CREATE TABLE watched_sellers(id TEXT PRIMARY KEY, seller_key TEXT NOT NULL UNIQUE, data TEXT NOT NULL CHECK(json_valid(data)));
    CREATE TABLE seller_listings(id TEXT PRIMARY KEY, seller_id TEXT NOT NULL REFERENCES watched_sellers(id), ebay_item_id TEXT NOT NULL, linked_product_id TEXT REFERENCES products(id), data TEXT NOT NULL CHECK(json_valid(data)));
    CREATE UNIQUE INDEX seller_listings_identity ON seller_listings(seller_id,ebay_item_id);
    CREATE TABLE seller_listing_events(id TEXT PRIMARY KEY, seller_id TEXT NOT NULL REFERENCES watched_sellers(id), ebay_item_id TEXT NOT NULL, data TEXT NOT NULL CHECK(json_valid(data)));
    CREATE INDEX seller_listing_events_seller ON seller_listing_events(seller_id);
    PRAGMA user_version = 8;
  `);
    })();
  if (version < 9)
    connection.transaction(() => {
      // Frozen v8 -> v9 field backfills; independent of future schema changes.
      const v9Defaults: Record<string, Record<string, unknown>> = {
        watched_sellers: { sellerType: 'sourcing', identityVerification: 'unknown' },
        seller_listings: {
          shipping: null,
          shippingCurrency: null,
          imageUrl: null,
          photoCount: null,
          returnsAccepted: null,
          missingSince: null,
          previousPrice: null,
          previousCurrency: null,
          titleStudy: null,
          descriptionStudy: null,
          savedReference: null,
        },
        seller_listing_events: {
          shipping: null,
          shippingCurrency: null,
          previousPrice: null,
          previousCurrency: null,
        },
      };
      for (const [table, defaults] of Object.entries(v9Defaults)) {
        const rows = connection!.prepare(`SELECT id,data FROM ${table}`).all() as {
          id: string;
          data: string;
        }[];
        const update = connection!.prepare(`UPDATE ${table} SET data=? WHERE id=?`);
        for (const row of rows) {
          const parsed = JSON.parse(row.data) as Record<string, unknown>;
          const merged = { ...defaults, ...parsed };
          update.run(JSON.stringify(merged), row.id);
        }
      }
      connection!.pragma('user_version = 9');
    })();
  if (version < 10)
    connection.transaction(() => {
      connection!.exec(
        "CREATE UNIQUE INDEX IF NOT EXISTS seller_sale_evidence_unique ON seller_listing_events(seller_id,json_extract(data,'$.saleEvidence.evidenceKey')) WHERE json_extract(data,'$.kind')='SALE_EVIDENCE'; PRAGMA user_version = 10;"
      );
    })();
  return connection;
}
export const db = () => {
  const conn = sqlite();
  if (!drizzleDb) drizzleDb = drizzle(conn);
  return drizzleDb;
};
