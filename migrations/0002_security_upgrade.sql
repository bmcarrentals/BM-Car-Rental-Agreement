-- BM Car Rental Agreement — Security, Authentication & Customer Access Upgrade
-- Apply locally:  npx wrangler d1 migrations apply bm-car-rental-db --local
-- Apply remote:   npx wrangler d1 migrations apply bm-car-rental-db --remote

PRAGMA foreign_keys = ON;

-- Add temporary password flag on staff_users
ALTER TABLE staff_users ADD COLUMN is_temporary_password INTEGER NOT NULL DEFAULT 0;

-- Add session revocation column on staff_sessions
ALTER TABLE staff_sessions ADD COLUMN revoked_at TEXT;

-- Application settings (single row id = 'default')
CREATE TABLE IF NOT EXISTS app_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  company_name TEXT NOT NULL DEFAULT 'BIN MOHAMMED LUXURY CAR RENTAL',
  company_name_ar TEXT NOT NULL DEFAULT 'بن محمد لتأجير السيارات',
  company_email TEXT NOT NULL DEFAULT '',
  company_phone TEXT NOT NULL DEFAULT '+968 72420098',
  default_language TEXT NOT NULL DEFAULT 'en' CHECK (default_language IN ('en', 'ar')),
  recovery_email TEXT NOT NULL DEFAULT '',
  recovery_email_verified_at TEXT,
  pending_recovery_email TEXT,
  pending_recovery_old_verified_at TEXT,
  session_timeout_hours INTEGER NOT NULL DEFAULT 168,
  default_sign_link_hours INTEGER NOT NULL DEFAULT 24,
  customer_code_expiry_hours INTEGER NOT NULL DEFAULT 24,
  max_code_attempts INTEGER NOT NULL DEFAULT 5,
  password_changed_at TEXT,
  updated_at TEXT NOT NULL
);

-- Single-use 10-minute email verification requests (password change & recovery email changes)
CREATE TABLE IF NOT EXISTS email_verifications (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  purpose TEXT NOT NULL CHECK (purpose IN ('password_change', 'recovery_email_old', 'recovery_email_new')),
  target_email TEXT NOT NULL,
  code_hmac TEXT NOT NULL,
  code_salt TEXT NOT NULL,
  payload_json TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  invalidated_at TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES staff_users(id) ON DELETE CASCADE
);

-- Single-use 15-minute password reset tokens
CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  invalidated_at TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES staff_users(id) ON DELETE CASCADE
);

-- Customer agreement access links (token hash + keyed HMAC of 4-digit code)
CREATE TABLE IF NOT EXISTS customer_access_links (
  id TEXT PRIMARY KEY,
  agreement_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  code_hmac TEXT NOT NULL,
  code_salt TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'revoked', 'locked', 'signed')),
  revision_no INTEGER NOT NULL DEFAULT 1,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  expires_at TEXT NOT NULL,
  code_expires_at TEXT NOT NULL,
  revoked_at TEXT,
  signed_at TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (agreement_id) REFERENCES agreements(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES staff_users(id) ON DELETE SET NULL
);

-- Short-lived customer sessions scoped exclusively to one agreement and access link
CREATE TABLE IF NOT EXISTS customer_sessions (
  id TEXT PRIMARY KEY,
  access_link_id TEXT NOT NULL,
  agreement_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL,
  user_agent TEXT,
  FOREIGN KEY (access_link_id) REFERENCES customer_access_links(id) ON DELETE CASCADE,
  FOREIGN KEY (agreement_id) REFERENCES agreements(id) ON DELETE CASCADE
);

-- Agreement signature audit records linked to private Workers KV assets
CREATE TABLE IF NOT EXISTS agreement_signatures (
  id TEXT PRIMARY KEY,
  agreement_id TEXT NOT NULL,
  access_link_id TEXT,
  revision_no INTEGER NOT NULL DEFAULT 1,
  signer_role TEXT NOT NULL CHECK (signer_role IN ('hirer', 'handover', 'receipt')),
  signer_name TEXT NOT NULL DEFAULT '',
  asset_id TEXT,
  signed_at TEXT NOT NULL,
  ip_hint TEXT,
  user_agent TEXT,
  FOREIGN KEY (agreement_id) REFERENCES agreements(id) ON DELETE CASCADE,
  FOREIGN KEY (access_link_id) REFERENCES customer_access_links(id) ON DELETE SET NULL,
  FOREIGN KEY (asset_id) REFERENCES agreement_assets(id) ON DELETE SET NULL
);

-- Security audit logs (never stores passwords, raw access codes, or raw tokens)
CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('staff', 'customer', 'system')),
  actor_id TEXT,
  agreement_id TEXT,
  details_json TEXT NOT NULL DEFAULT '{}',
  ip_hint TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_email_verifications_purpose ON email_verifications(purpose, expires_at);
CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_hash ON password_reset_tokens(token_hash);
CREATE INDEX IF NOT EXISTS idx_customer_access_links_agreement ON customer_access_links(agreement_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_customer_access_links_token_hash ON customer_access_links(token_hash);
CREATE INDEX IF NOT EXISTS idx_customer_sessions_token_hash ON customer_sessions(token_hash);
CREATE INDEX IF NOT EXISTS idx_customer_sessions_link_id ON customer_sessions(access_link_id);
CREATE INDEX IF NOT EXISTS idx_agreement_signatures_agreement ON agreement_signatures(agreement_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_agreement ON audit_logs(agreement_id, created_at DESC);
