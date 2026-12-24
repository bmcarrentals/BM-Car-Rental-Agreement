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

-- Seed starter vehicles only when the table is empty (safe to re-run, never overwrites user edits or archived cars)
INSERT OR IGNORE INTO fleet_vehicles (
  id, name, plate_code, plate_number, plate_key, colour, vehicle_class,
  daily_rate_omr, weekly_rate_omr, monthly_rate_omr, is_active,
  archived_at, created_by, created_at, updated_at
)
SELECT 'flt_seed_1', 'Toyota Camry 2025', 'A', '1234', 'A:1234', 'White', 'salon', '18.000', '110.000', '380.000', 1, NULL, 'seed', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM fleet_vehicles);

INSERT OR IGNORE INTO fleet_vehicles (
  id, name, plate_code, plate_number, plate_key, colour, vehicle_class,
  daily_rate_omr, weekly_rate_omr, monthly_rate_omr, is_active,
  archived_at, created_by, created_at, updated_at
)
SELECT 'flt_seed_2', 'Toyota Corolla 2024', 'B', '2468', 'B:2468', 'Silver', 'salon', '14.000', '85.000', '290.000', 1, NULL, 'seed', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
WHERE (SELECT COUNT(*) FROM fleet_vehicles) = 1 AND EXISTS (SELECT 1 FROM fleet_vehicles WHERE id = 'flt_seed_1');

INSERT OR IGNORE INTO fleet_vehicles (
  id, name, plate_code, plate_number, plate_key, colour, vehicle_class,
  daily_rate_omr, weekly_rate_omr, monthly_rate_omr, is_active,
  archived_at, created_by, created_at, updated_at
)
SELECT 'flt_seed_3', 'Nissan Sunny 2024', 'C', '3579', 'C:3579', 'Grey', 'salon', '12.000', '72.000', '250.000', 1, NULL, 'seed', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
WHERE (SELECT COUNT(*) FROM fleet_vehicles) = 2 AND EXISTS (SELECT 1 FROM fleet_vehicles WHERE id = 'flt_seed_1');

INSERT OR IGNORE INTO fleet_vehicles (
  id, name, plate_code, plate_number, plate_key, colour, vehicle_class,
  daily_rate_omr, weekly_rate_omr, monthly_rate_omr, is_active,
  archived_at, created_by, created_at, updated_at
)
SELECT 'flt_seed_4', 'Toyota Land Cruiser 2024', 'D', '4812', 'D:4812', 'Pearl White', '4wd', '45.000', '280.000', '950.000', 1, NULL, 'seed', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
WHERE (SELECT COUNT(*) FROM fleet_vehicles) = 3 AND EXISTS (SELECT 1 FROM fleet_vehicles WHERE id = 'flt_seed_1');

INSERT OR IGNORE INTO fleet_vehicles (
  id, name, plate_code, plate_number, plate_key, colour, vehicle_class,
  daily_rate_omr, weekly_rate_omr, monthly_rate_omr, is_active,
  archived_at, created_by, created_at, updated_at
)
SELECT 'flt_seed_5', 'Nissan Patrol 2024', 'E', '5920', 'E:5920', 'Black', '4wd', '40.000', '250.000', '850.000', 1, NULL, 'seed', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
WHERE (SELECT COUNT(*) FROM fleet_vehicles) = 4 AND EXISTS (SELECT 1 FROM fleet_vehicles WHERE id = 'flt_seed_1');
