-- BM Car Rental Agreement — Migrate Asset Storage Metadata from R2 to Workers KV (Cloudflare Free Plan)
-- Apply locally:  npx wrangler d1 migrations apply bm-car-rental-db --local
-- Apply remote:   npx wrangler d1 migrations apply bm-car-rental-db --remote

PRAGMA foreign_keys = ON;

-- Rename r2_key -> kv_key to reflect immutable versioned Workers KV keys
ALTER TABLE agreement_assets RENAME COLUMN r2_key TO kv_key;

-- Track storage key version for immutable KV asset writes
ALTER TABLE agreement_assets ADD COLUMN storage_version INTEGER NOT NULL DEFAULT 1;

CREATE INDEX IF NOT EXISTS idx_agreement_assets_kv_key ON agreement_assets(kv_key);
