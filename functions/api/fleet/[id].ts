import { jsonResponse, requireStaff } from '../../_lib/auth';
import {
  ensureFleetSchemaAndSeed,
  hydrateFleetRow,
  isDuplicatePlateError,
  isMissingTableError,
  validateFleetInput,
} from '../../_lib/fleet';
import { sanitizeId } from '../../_lib/crypto';
import { writeAuditLog } from '../../_lib/security';
import type { FleetVehicleRow, PagesFunctionContext } from '../../_lib/types';

export const onRequestGet = async (
  context: PagesFunctionContext<{ id: string }>
): Promise<Response> => {
  const auth = await requireStaff(context.request, context.env);
  if (!auth.ok) return auth.response;

  try {
    await ensureFleetSchemaAndSeed(context.env);
    const id = sanitizeId(context.params.id);
    const row = await context.env.DB.prepare(
      'SELECT * FROM fleet_vehicles WHERE id = ? LIMIT 1'
    )
      .bind(id)
      .first<FleetVehicleRow>();
    if (!row) {
      return jsonResponse({ error: 'Vehicle not found.' }, 404);
    }
    return jsonResponse({ vehicle: hydrateFleetRow(row) });
  } catch (err) {
    if (isMissingTableError(err)) {
      return jsonResponse(
        { error: 'Fleet database migration (0004_fleet_vehicles.sql) has not been applied yet.' },
        503
      );
    }
    console.error('get fleet vehicle error:', err);
    return jsonResponse({ error: 'Failed to load vehicle.' }, 500);
  }
};

export const onRequestPatch = async (
  context: PagesFunctionContext<{ id: string }>
): Promise<Response> => {
  const auth = await requireStaff(context.request, context.env);
  if (!auth.ok) return auth.response;

  try {
    await ensureFleetSchemaAndSeed(context.env);
    const id = sanitizeId(context.params.id);
    const existing = await context.env.DB.prepare(
      'SELECT * FROM fleet_vehicles WHERE id = ? LIMIT 1'
    )
      .bind(id)
      .first<FleetVehicleRow>();
    if (!existing) {
      return jsonResponse({ error: 'Vehicle not found.' }, 404);
    }

    let rawBody: unknown;
    try {
      rawBody = await context.request.json();
    } catch {
      return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
    }
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return jsonResponse({ error: 'Invalid update payload.' }, 400);
    }

    const patch = rawBody as Record<string, unknown>;
    const archivedRequested = patch.archive === true || patch.archived === true;

    if (archivedRequested) {
      const now = new Date().toISOString();
      await context.env.DB.prepare(
        'UPDATE fleet_vehicles SET is_active = 0, archived_at = ?, updated_at = ? WHERE id = ?'
      )
        .bind(now, now, existing.id)
        .run();

      await writeAuditLog(context.env, context.request, {
        eventType: 'fleet_vehicle_archived',
        actorType: 'staff',
        actorId: auth.user.id,
        details: {
          vehicleId: existing.id,
          name: existing.name,
          plate: existing.plate_code ? `${existing.plate_code} ${existing.plate_number}` : existing.plate_number,
        },
      });

      const updated = await context.env.DB.prepare(
        'SELECT * FROM fleet_vehicles WHERE id = ? LIMIT 1'
      )
        .bind(existing.id)
        .first<FleetVehicleRow>();
      return jsonResponse({ vehicle: updated ? hydrateFleetRow(updated) : null });
    }

    if (existing.archived_at) {
      return jsonResponse({ error: 'Archived vehicles cannot be edited.' }, 409);
    }

    const validated = validateFleetInput(patch, { partial: true, existing });
    if (!validated.ok) {
      return jsonResponse({ error: validated.error }, 400);
    }

    const v = validated.value;
    const duplicate = await context.env.DB.prepare(
      'SELECT id FROM fleet_vehicles WHERE plate_key = ? AND archived_at IS NULL AND id != ? LIMIT 1'
    )
      .bind(v.plateKey, existing.id)
      .first<{ id: string }>();
    if (duplicate) {
      return jsonResponse(
        { error: 'Another vehicle with this registration plate already exists in the fleet.' },
        409
      );
    }

    const now = new Date().toISOString();
    await context.env.DB.prepare(
      `UPDATE fleet_vehicles
       SET name = ?, plate_code = ?, plate_number = ?, plate_key = ?, colour = ?,
           vehicle_class = ?, daily_rate_omr = ?, weekly_rate_omr = ?, monthly_rate_omr = ?,
           is_active = ?, updated_at = ?
       WHERE id = ?`
    )
      .bind(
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
        now,
        existing.id
      )
      .run();

    await writeAuditLog(context.env, context.request, {
      eventType: 'fleet_vehicle_updated',
      actorType: 'staff',
      actorId: auth.user.id,
      details: {
        vehicleId: existing.id,
        name: v.name,
        plate: v.plateCode ? `${v.plateCode} ${v.plateNumber}` : v.plateNumber,
        vehicleClass: v.vehicleClass,
        dailyRateOmr: v.dailyRateOmr,
        isActive: v.isActive,
      },
    });

    const updated = await context.env.DB.prepare(
      'SELECT * FROM fleet_vehicles WHERE id = ? LIMIT 1'
    )
      .bind(existing.id)
      .first<FleetVehicleRow>();
    return jsonResponse({ vehicle: updated ? hydrateFleetRow(updated) : null });
  } catch (err) {
    if (isDuplicatePlateError(err)) {
      return jsonResponse(
        { error: 'Another vehicle with this registration plate already exists in the fleet.' },
        409
      );
    }
    if (isMissingTableError(err)) {
      return jsonResponse(
        { error: 'Fleet database migration (0004_fleet_vehicles.sql) has not been applied yet.' },
        503
      );
    }
    console.error('update fleet vehicle error:', err);
    return jsonResponse({ error: 'Failed to update vehicle.' }, 500);
  }
};

// DELETE soft-archives the vehicle so historical references remain intact
export const onRequestDelete = async (
  context: PagesFunctionContext<{ id: string }>
): Promise<Response> => {
  const auth = await requireStaff(context.request, context.env);
  if (!auth.ok) return auth.response;

  try {
    await ensureFleetSchemaAndSeed(context.env);
    const id = sanitizeId(context.params.id);
    const existing = await context.env.DB.prepare(
      'SELECT * FROM fleet_vehicles WHERE id = ? LIMIT 1'
    )
      .bind(id)
      .first<FleetVehicleRow>();
    if (!existing) {
      return jsonResponse({ error: 'Vehicle not found.' }, 404);
    }

    const now = new Date().toISOString();
    await context.env.DB.prepare(
      'UPDATE fleet_vehicles SET is_active = 0, archived_at = ?, updated_at = ? WHERE id = ?'
    )
      .bind(now, now, existing.id)
      .run();

    await writeAuditLog(context.env, context.request, {
      eventType: 'fleet_vehicle_archived',
      actorType: 'staff',
      actorId: auth.user.id,
      details: {
        vehicleId: existing.id,
        name: existing.name,
        plate: existing.plate_code ? `${existing.plate_code} ${existing.plate_number}` : existing.plate_number,
      },
    });

    return jsonResponse({ ok: true, archivedAt: now });
  } catch (err) {
    if (isMissingTableError(err)) {
      return jsonResponse(
        { error: 'Fleet database migration (0004_fleet_vehicles.sql) has not been applied yet.' },
        503
      );
    }
    console.error('archive fleet vehicle error:', err);
    return jsonResponse({ error: 'Failed to archive vehicle.' }, 500);
  }
};
