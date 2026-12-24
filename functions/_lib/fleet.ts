import type { Env, FleetVehicleRow } from './types';

export interface StarterFleetVehicle {
  id: string;
  name: string;
  plateCode: string;
  plateNumber: string;
  colour: string;
  vehicleClass: 'salon' | '4wd';
  dailyRateOmr: string;
  weeklyRateOmr: string;
  monthlyRateOmr: string;
}

export const STARTER_FLEET_VEHICLES: StarterFleetVehicle[] = [
  {
    id: 'flt_seed_1',
    name: 'Toyota Camry 2025',
    plateCode: 'A',
    plateNumber: '1234',
    colour: 'White',
    vehicleClass: 'salon',
    dailyRateOmr: '18.000',
    weeklyRateOmr: '110.000',
    monthlyRateOmr: '380.000',
  },
  {
    id: 'flt_seed_2',
    name: 'Toyota Corolla 2024',
    plateCode: 'B',
    plateNumber: '2468',
    colour: 'Silver',
    vehicleClass: 'salon',
    dailyRateOmr: '14.000',
    weeklyRateOmr: '85.000',
    monthlyRateOmr: '290.000',
  },
  {
    id: 'flt_seed_3',
    name: 'Nissan Sunny 2024',
    plateCode: 'C',
    plateNumber: '3579',
    colour: 'Grey',
    vehicleClass: 'salon',
    dailyRateOmr: '12.000',
    weeklyRateOmr: '72.000',
    monthlyRateOmr: '250.000',
  },
  {
    id: 'flt_seed_4',
    name: 'Toyota Land Cruiser 2024',
    plateCode: 'D',
    plateNumber: '4812',
    colour: 'Pearl White',
    vehicleClass: '4wd',
    dailyRateOmr: '45.000',
    weeklyRateOmr: '280.000',
    monthlyRateOmr: '950.000',
  },
  {
    id: 'flt_seed_5',
    name: 'Nissan Patrol 2024',
    plateCode: 'E',
    plateNumber: '5920',
    colour: 'Black',
    vehicleClass: '4wd',
    dailyRateOmr: '40.000',
    weeklyRateOmr: '250.000',
    monthlyRateOmr: '850.000',
  },
];

let fleetSchemaReady = false;
let fleetSchemaInitPromise: Promise<void> | null = null;

export async function ensureFleetSchemaAndSeed(env: Env, force = false): Promise<void> {
  if (fleetSchemaReady && !force) return;
  if (fleetSchemaInitPromise && !force) return fleetSchemaInitPromise;

  const task = (async () => {
    await env.DB.prepare(
      `CREATE TABLE IF NOT EXISTS fleet_vehicles (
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
       )`
    ).run();

    await env.DB.prepare(
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_fleet_vehicles_active_plate_key
         ON fleet_vehicles(plate_key)
         WHERE archived_at IS NULL`
    ).run();

    await env.DB.prepare(
      `CREATE INDEX IF NOT EXISTS idx_fleet_vehicles_status
         ON fleet_vehicles(archived_at, is_active, name)`
    ).run();

    // Only pre-fill starter vehicles when the table has never had any records (including archived).
    const countRow = await env.DB.prepare('SELECT COUNT(*) as total FROM fleet_vehicles').first<{
      total: number;
    }>();
    if (Number(countRow?.total || 0) === 0) {
      const now = new Date().toISOString();
      for (const v of STARTER_FLEET_VEHICLES) {
        await env.DB.prepare(
          `INSERT OR IGNORE INTO fleet_vehicles (
             id, name, plate_code, plate_number, plate_key, colour, vehicle_class,
             daily_rate_omr, weekly_rate_omr, monthly_rate_omr, is_active,
             archived_at, created_by, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, 'seed', ?, ?)`
        )
          .bind(
            v.id,
            v.name,
            v.plateCode,
            v.plateNumber,
            buildPlateKey(v.plateCode, v.plateNumber),
            v.colour,
            v.vehicleClass,
            v.dailyRateOmr,
            v.weeklyRateOmr,
            v.monthlyRateOmr,
            now,
            now
          )
          .run();
      }
    }

    fleetSchemaReady = true;
  })();

  fleetSchemaInitPromise = task;
  try {
    await task;
  } catch (err) {
    fleetSchemaReady = false;
    throw err;
  } finally {
    if (fleetSchemaInitPromise === task) {
      fleetSchemaInitPromise = null;
    }
  }
}

export interface HydratedFleetVehicle {
  id: string;
  name: string;
  plateCode: string;
  plateNumber: string;
  fullPlate: string;
  colour: string;
  vehicleClass: 'salon' | '4wd';
  dailyRateOmr: string;
  weeklyRateOmr: string;
  monthlyRateOmr: string;
  isActive: boolean;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ValidatedFleetInput {
  name: string;
  plateCode: string;
  plateNumber: string;
  plateKey: string;
  colour: string;
  vehicleClass: 'salon' | '4wd';
  dailyRateOmr: string;
  weeklyRateOmr: string;
  monthlyRateOmr: string;
  isActive: boolean;
}

export function normalizePlateCode(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .slice(0, 12);
}

export function normalizePlateNumber(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .slice(0, 24);
}

export function buildPlateKey(plateCode: string, plateNumber: string): string {
  const code = normalizePlateCode(plateCode).replace(/\s+/g, '');
  const num = normalizePlateNumber(plateNumber).replace(/\s+/g, '');
  return `${code}:${num}`;
}

export function formatFullPlate(plateCode: string, plateNumber: string): string {
  const code = normalizePlateCode(plateCode);
  const num = normalizePlateNumber(plateNumber);
  return code ? `${code} ${num}`.trim() : num;
}

export function normalizeOmrRate(
  raw: unknown,
  fieldLabel: string
): { ok: true; value: string } | { ok: false; error: string } {
  const str = String(raw ?? '').trim();
  if (str === '') {
    return { ok: true, value: '0.000' };
  }
  const num = Number(str);
  if (!Number.isFinite(num) || num < 0 || num > 99999.999) {
    return { ok: false, error: `${fieldLabel} must be a valid non-negative OMR amount.` };
  }
  return { ok: true, value: num.toFixed(3) };
}

export function validateFleetInput(
  raw: Record<string, unknown>,
  options: { partial?: boolean; existing?: FleetVehicleRow } = {}
): { ok: true; value: ValidatedFleetInput } | { ok: false; error: string } {
  const { partial = false, existing } = options;

  const name =
    !partial || raw.name !== undefined
      ? String(raw.name ?? '').trim().replace(/\s+/g, ' ').slice(0, 120)
      : existing?.name || '';
  if (!name) {
    return { ok: false, error: 'Vehicle make and model is required.' };
  }

  const plateCode =
    !partial || raw.plateCode !== undefined
      ? normalizePlateCode(raw.plateCode)
      : normalizePlateCode(existing?.plate_code);
  const plateNumber =
    !partial || raw.plateNumber !== undefined
      ? normalizePlateNumber(raw.plateNumber)
      : normalizePlateNumber(existing?.plate_number);

  if (!plateNumber) {
    return { ok: false, error: 'Registration plate number is required.' };
  }

  const colour =
    !partial || raw.colour !== undefined
      ? String(raw.colour ?? '').trim().slice(0, 48)
      : existing?.colour || '';

  const rawClass =
    !partial || raw.vehicleClass !== undefined
      ? String(raw.vehicleClass ?? 'salon').trim().toLowerCase()
      : existing?.vehicle_class || 'salon';
  if (rawClass !== 'salon' && rawClass !== '4wd') {
    return { ok: false, error: 'Vehicle class must be either Salon or 4WD.' };
  }
  const vehicleClass: 'salon' | '4wd' = rawClass;

  const dailyParsed =
    !partial || raw.dailyRateOmr !== undefined
      ? normalizeOmrRate(raw.dailyRateOmr, 'Daily rate')
      : { ok: true as const, value: existing?.daily_rate_omr || '0.000' };
  if (!dailyParsed.ok) return dailyParsed;

  const weeklyParsed =
    !partial || raw.weeklyRateOmr !== undefined
      ? normalizeOmrRate(raw.weeklyRateOmr, 'Weekly rate')
      : { ok: true as const, value: existing?.weekly_rate_omr || '0.000' };
  if (!weeklyParsed.ok) return weeklyParsed;

  const monthlyParsed =
    !partial || raw.monthlyRateOmr !== undefined
      ? normalizeOmrRate(raw.monthlyRateOmr, 'Monthly rate')
      : { ok: true as const, value: existing?.monthly_rate_omr || '0.000' };
  if (!monthlyParsed.ok) return monthlyParsed;

  const isActive =
    !partial || raw.isActive !== undefined
      ? raw.isActive === undefined
        ? true
        : Boolean(raw.isActive)
      : Boolean(existing?.is_active ?? 1);

  return {
    ok: true,
    value: {
      name,
      plateCode,
      plateNumber,
      plateKey: buildPlateKey(plateCode, plateNumber),
      colour,
      vehicleClass,
      dailyRateOmr: dailyParsed.value,
      weeklyRateOmr: weeklyParsed.value,
      monthlyRateOmr: monthlyParsed.value,
      isActive,
    },
  };
}

export function hydrateFleetRow(row: FleetVehicleRow): HydratedFleetVehicle {
  return {
    id: row.id,
    name: row.name,
    plateCode: row.plate_code || '',
    plateNumber: row.plate_number,
    fullPlate: formatFullPlate(row.plate_code, row.plate_number),
    colour: row.colour || '',
    vehicleClass: row.vehicle_class === '4wd' ? '4wd' : 'salon',
    dailyRateOmr: Number(row.daily_rate_omr || 0).toFixed(3),
    weeklyRateOmr: Number(row.weekly_rate_omr || 0).toFixed(3),
    monthlyRateOmr: Number(row.monthly_rate_omr || 0).toFixed(3),
    isActive: Boolean(row.is_active),
    archivedAt: row.archived_at || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function isMissingTableError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /no such table:\s*fleet_vehicles/i.test(msg);
}

export function isDuplicatePlateError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /UNIQUE constraint failed:\s*fleet_vehicles\.plate_key/i.test(msg);
}
