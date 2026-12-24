-- BM Car Rental Agreement — Persistent Fleet Vehicle Management (Non-destructive)
-- Apply locally:  npx wrangler d1 migrations apply bm-car-rental-db --local
-- Apply remote:   npx wrangler d1 migrations apply bm-car-rental-db --remote

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS fleet_vehicles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  plate_code TEXT NOT NULL DEFAULT '',
  plate_number TEXT NOT NULL,
  plate_key TEXT NOT NULL,
  colour TEXT NOT NULL DEFAULT '',
  vehicle_class TEXT NOT NULL DEFAULT 'salon' CHECK (vehicle_class IN ('salon', '4wd')),
  daily_rate_omr TEXT NOT NULL DEFAULT '0.000',
  weekly_rate_omr TEXT NOT NULL DEFAULT '0.000',
  monthly_rate_omr TEXT NOT NULL DEFAULT '0.000',
  is_active INTEGER NOT NULL DEFAULT 1,
  archived_at TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Enforce unique registration plates across all non-archived vehicles
CREATE UNIQUE INDEX IF NOT EXISTS idx_fleet_vehicles_active_plate_key
  ON fleet_vehicles(plate_key)
  WHERE archived_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_fleet_vehicles_status
  ON fleet_vehicles(archived_at, is_active, name);
