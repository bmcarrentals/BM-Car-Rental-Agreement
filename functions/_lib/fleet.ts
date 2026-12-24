import type { FleetVehicleRow } from './types';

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
