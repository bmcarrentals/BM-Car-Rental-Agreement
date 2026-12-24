-- BM Car Rental Agreement — Cloudflare D1 Initial Schema
-- Apply locally:  npx wrangler d1 migrations apply bm-car-rental-db --local
-- Apply remote:   npx wrangler d1 migrations apply bm-car-rental-db --remote

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS staff_users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'admin' CHECK (role IN ('admin', 'staff')),
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  iterations INTEGER NOT NULL DEFAULT 100000,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_login_at TEXT
);

CREATE TABLE IF NOT EXISTS staff_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  user_agent TEXT,
  FOREIGN KEY (user_id) REFERENCES staff_users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS agreements (
  id TEXT PRIMARY KEY,
  agreement_number TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'awaiting_signature', 'signed', 'returned')),
  renter_name TEXT NOT NULL DEFAULT '',
  telephone TEXT NOT NULL DEFAULT '',
  plate_number TEXT NOT NULL DEFAULT '',
  type_of_vehicle TEXT NOT NULL DEFAULT '',
  from_date TEXT NOT NULL DEFAULT '',
  to_date TEXT NOT NULL DEFAULT '',
  data_json TEXT NOT NULL,
  sign_token_hash TEXT UNIQUE,
  sign_token_expires_at TEXT,
  sign_token_revoked_at TEXT,
  sign_token_used_at TEXT,
  signed_at TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (created_by) REFERENCES staff_users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS agreement_assets (
  id TEXT PRIMARY KEY,
  agreement_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('hirer_signature', 'handover_signature', 'receipt_signature', 'doc_image', 'pdf')),
  label TEXT NOT NULL DEFAULT '',
  r2_key TEXT NOT NULL UNIQUE,
  content_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  original_name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  FOREIGN KEY (agreement_id) REFERENCES agreements(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS auth_rate_limits (
  bucket TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL DEFAULT 0,
  window_start TEXT NOT NULL,
  blocked_until TEXT
);

CREATE INDEX IF NOT EXISTS idx_staff_sessions_token_hash ON staff_sessions(token_hash);
CREATE INDEX IF NOT EXISTS idx_staff_sessions_expires_at ON staff_sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_staff_sessions_user_id ON staff_sessions(user_id);

CREATE INDEX IF NOT EXISTS idx_agreements_updated_at ON agreements(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_agreements_status ON agreements(status);
CREATE INDEX IF NOT EXISTS idx_agreements_number ON agreements(agreement_number);
CREATE INDEX IF NOT EXISTS idx_agreements_sign_token_hash ON agreements(sign_token_hash);

CREATE INDEX IF NOT EXISTS idx_agreement_assets_agreement_id ON agreement_assets(agreement_id);
CREATE INDEX IF NOT EXISTS idx_agreement_assets_kind ON agreement_assets(agreement_id, kind);
