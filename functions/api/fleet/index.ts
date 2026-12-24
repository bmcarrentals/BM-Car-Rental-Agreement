import { jsonResponse, requireStaff } from '../../_lib/auth';
import {
  ensureFleetSchemaAndSeed,
  hydrateFleetRow,
  isDuplicatePlateError,
  isMissingTableError,
  validateFleetInput,
} from '../../_lib/fleet';
import { generateId } from '../../_lib/crypto';
import { writeAuditLog } from '../../_lib/security';
import type { FleetVehicleRow, PagesFunctionContext } from '../../_lib/types';

export const onRequestGet = async (context: PagesFunctionContext): Promise<Response> => {
  const auth = await requireStaff(context.request, context.env);
  if (!auth.ok) return auth.response;

  try {
    await ensureFleetSchemaAndSeed(context.env);
    const url = new URL(context.request.url);
    const activeOnly = url.searchParams.get('activeOnly') === 'true';
    const includeArchived = url.searchParams.get('includeArchived') === 'true';
    const q = (url.searchParams.get('q') || '').trim().toLowerCase();

    const query = includeArchived
      ? 'SELECT * FROM fleet_vehicles ORDER BY is_active DESC, name COLLATE NOCASE ASC, plate_number ASC'
      : activeOnly
        ? 'SELECT * FROM fleet_vehicles WHERE archived_at IS NULL AND is_active = 1 ORDER BY name COLLATE NOCASE ASC, plate_number ASC'
        : 'SELECT * FROM fleet_vehicles WHERE archived_at IS NULL ORDER BY is_active DESC, name COLLATE NOCASE ASC, plate_number ASC';

    const res = await context.env.DB.prepare(query).all<FleetVehicleRow>();
    let vehicles = (res.results || []).map(hydrateFleetRow);

    if (q) {
      vehicles = vehicles.filter((v) =>
        [v.name, v.plateCode, v.plateNumber, v.fullPlate, v.colour, v.vehicleClass]
          .map((f) => String(f || '').toLowerCase())
          .some((field) => field.includes(q))
      );
    }

    return jsonResponse({ vehicles });
  } catch (err) {
    if (isMissingTableError(err)) {
      return jsonResponse(
        { error: 'Fleet database migration (0004_fleet_vehicles.sql) has not been applied yet.' },
        503
      );
    }
    console.error('list fleet error:', err);
    return jsonResponse({ error: 'Failed to load fleet vehicles.' }, 500);
  }
};

export const onRequestPost = async (context: PagesFunctionContext): Promise<Response> => {
  const auth = await requireStaff(context.request, context.env);
  if (!auth.ok) return auth.response;

  try {
    await ensureFleetSchemaAndSeed(context.env);
    let rawBody: unknown;
    try {
      rawBody = await context.request.json();
    } catch {
      return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
    }
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return jsonResponse({ error: 'Invalid vehicle payload.' }, 400);
    }

    const validated = validateFleetInput(rawBody as Record<string, unknown>);
    if (!validated.ok) {
      return jsonResponse({ error: validated.error }, 400);
    }

    const v = validated.value;
    const duplicate = await context.env.DB.prepare(
      'SELECT id FROM fleet_vehicles WHERE plate_key = ? AND archived_at IS NULL LIMIT 1'
    )
      .bind(v.plateKey)
      .first<{ id: string }>();
    if (duplicate) {
      return jsonResponse(
        { error: 'A vehicle with this registration plate already exists in the fleet.' },
        409
      );
    }

    const id = generateId('flt');
    const now = new Date().toISOString();

    await context.env.DB.prepare(
      `INSERT INTO fleet_vehicles (
         id, name, plate_code, plate_number, plate_key, colour, vehicle_class,
         daily_rate_omr, weekly_rate_omr, monthly_rate_omr, is_active,
         archived_at, created_by, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`
    )
      .bind(
        id,
        v.name,
        v.plateCode,
        v.plateNumber,
        v.plateKey,
        v.colour,
        v.vehicleClass,
        v.dailyRateOmr,
        v.weeklyRateOmr,
        v.monthlyRateOmr,
        v.isActive ? 1 : 0,
        auth.user.id,
        now,
        now
      )
      .run();

    await writeAuditLog(context.env, context.request, {
      eventType: 'fleet_vehicle_created',
      actorType: 'staff',
      actorId: auth.user.id,
      details: {
        vehicleId: id,
        name: v.name,
        plate: v.plateCode ? `${v.plateCode} ${v.plateNumber}` : v.plateNumber,
        vehicleClass: v.vehicleClass,
        dailyRateOmr: v.dailyRateOmr,
        isActive: v.isActive,
      },
    });

    const created = await context.env.DB.prepare(
      'SELECT * FROM fleet_vehicles WHERE id = ? LIMIT 1'
    )
      .bind(id)
      .first<FleetVehicleRow>();

    if (!created) {
      return jsonResponse({ error: 'Failed to load created vehicle.' }, 500);
    }
    return jsonResponse({ vehicle: hydrateFleetRow(created) }, 201);
  } catch (err) {
    if (isDuplicatePlateError(err)) {
      return jsonResponse(
        { error: 'A vehicle with this registration plate already exists in the fleet.' },
        409
      );
    }
    if (isMissingTableError(err)) {
      return jsonResponse(
        { error: 'Fleet database migration (0004_fleet_vehicles.sql) has not been applied yet.' },
        503
      );
    }
    console.error('create fleet vehicle error:', err);
    return jsonResponse({ error: 'Failed to save vehicle.' }, 500);
  }
};
