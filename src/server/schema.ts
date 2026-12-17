import { sqliteTable, text, integer } from 'drizzle-orm/sqlite-core';
import type {
  Product,
  Comparable,
  Source,
  Assertion,
  History,
  Search,
  Analysis,
  Settings,
  ResearchCandidate,
} from '../lib/model';
export const research = sqliteTable('research', {
  id: text('id').primaryKey(),
  fingerprint: text('fingerprint').notNull().unique(),
  data: text('data', { mode: 'json' }).$type<ResearchCandidate>().notNull(),
});
export const products = sqliteTable('products', {
  id: text('id').primaryKey(),
  revision: integer('revision').notNull(),
  data: text('data', { mode: 'json' }).$type<Product>().notNull(),
});
export const sources = sqliteTable('sources', {
  id: text('id').primaryKey(),
  productId: text('product_id')
    .notNull()
    .references(() => products.id),
  data: text('data', { mode: 'json' }).$type<Source>().notNull(),
});
export const comparables = sqliteTable('comparables', {
  id: text('id').primaryKey(),
  productId: text('product_id')
    .notNull()
    .references(() => products.id),
  sourceId: text('source_id')
    .notNull()
    .references(() => sources.id),
  data: text('data', { mode: 'json' }).$type<Comparable>().notNull(),
});
export const assertions = sqliteTable('assertions', {
  id: text('id').primaryKey(),
  productId: text('product_id')
    .notNull()
    .references(() => products.id),
  sourceId: text('source_id')
    .notNull()
    .references(() => sources.id),
  data: text('data', { mode: 'json' }).$type<Assertion>().notNull(),
});
export const history = sqliteTable('history', {
  id: text('id').primaryKey(),
  productId: text('product_id')
    .notNull()
    .references(() => products.id),
  data: text('data', { mode: 'json' }).$type<History>().notNull(),
});
export const searches = sqliteTable('searches', {
  id: text('id').primaryKey(),
  productId: text('product_id')
    .notNull()
    .references(() => products.id),
  data: text('data', { mode: 'json' }).$type<Search>().notNull(),
});
export const analyses = sqliteTable('analyses', {
  id: text('id').primaryKey(),
  productId: text('product_id')
    .notNull()
    .references(() => products.id),
  data: text('data', { mode: 'json' }).$type<Analysis>().notNull(),
});
export const settings = sqliteTable('settings', {
  id: integer('id').primaryKey(),
  data: text('data', { mode: 'json' }).$type<Settings>().notNull(),
});

export const cameraCatalog = sqliteTable('camera_catalog', {
  id: text('id').primaryKey(),
  data: text('data', { mode: 'json' }).$type<import('../lib/camera').CameraModel>().notNull(),
});

export const marketProfiles = sqliteTable('market_profiles', {
  id: text('id').primaryKey(),
  data: text('data', { mode: 'json' }).$type<import('../lib/model').MarketProfile>().notNull(),
});
export const demandObservations = sqliteTable('demand_observations', {
  id: text('id').primaryKey(),
  data: text('data', { mode: 'json' }).$type<import('../lib/demand').DemandObservation>().notNull(),
});
export const marketSnapshots = sqliteTable('market_snapshots', {
  id: text('id').primaryKey(),
  productId: text('product_id')
    .notNull()
    .references(() => products.id),
  data: text('data', { mode: 'json' })
    .$type<import('../lib/intelligence').MarketSnapshot>()
    .notNull(),
});
export const treasures = sqliteTable('treasures', {
  id: text('id').primaryKey(),
  productId: text('product_id')
    .notNull()
    .references(() => products.id),
  canonicalKey: text('canonical_key').notNull().unique(),
  data: text('data', { mode: 'json' }).$type<import('../lib/intelligence').Treasure>().notNull(),
});
export const procurementSources = sqliteTable('procurement_sources', {
  id: text('id').primaryKey(),
  data: text('data', { mode: 'json' })
    .$type<import('../lib/intelligence').ProcurementSource>()
    .notNull(),
});
export const saleOutcomes = sqliteTable('sale_outcomes', {
  id: text('id').primaryKey(),
  productId: text('product_id')
    .notNull()
    .references(() => products.id),
  data: text('data', { mode: 'json' }).$type<import('../lib/intelligence').SaleOutcome>().notNull(),
});

export const watchlist = sqliteTable('watchlist', {
  id: text('id').primaryKey(),
  ebayItemId: text('ebay_item_id').notNull().unique(),
  linkedProductId: text('linked_product_id').references(() => products.id),
  data: text('data', { mode: 'json' })
    .$type<import('../lib/watchlist-schema').WatchlistItem>()
    .notNull(),
});

export const watchedSellers = sqliteTable('watched_sellers', {
  id: text('id').primaryKey(),
  sellerKey: text('seller_key').notNull().unique(),
  data: text('data', { mode: 'json' })
    .$type<import('../lib/seller-watch-schema').WatchedSeller>()
    .notNull(),
});
export const sellerListings = sqliteTable('seller_listings', {
  id: text('id').primaryKey(),
  sellerId: text('seller_id')
    .notNull()
    .references(() => watchedSellers.id),
  ebayItemId: text('ebay_item_id').notNull(),
  linkedProductId: text('linked_product_id').references(() => products.id),
  data: text('data', { mode: 'json' })
    .$type<import('../lib/seller-watch-schema').SellerListing>()
    .notNull(),
});
export const sellerListingEvents = sqliteTable('seller_listing_events', {
  id: text('id').primaryKey(),
  sellerId: text('seller_id')
    .notNull()
    .references(() => watchedSellers.id),
  ebayItemId: text('ebay_item_id').notNull(),
  data: text('data', { mode: 'json' })
    .$type<import('../lib/seller-watch-schema').SellerListingEvent>()
    .notNull(),
});
