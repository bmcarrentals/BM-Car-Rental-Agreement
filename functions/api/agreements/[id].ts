import { jsonResponse, requireStaff } from '../../_lib/auth';
import {
  cleanAgreementPayload,
  deleteAllAgreementAssets,
  hydrateAgreementRow,
  normalizeStatus,
  offloadBinaryFieldsToKV,
} from '../../_lib/agreements';
import { sanitizeId } from '../../_lib/crypto';
import { revokeCustomerSessionsForAgreement, writeAuditLog } from '../../_lib/security';
import type { AgreementRow, CustomerAccessLinkRow, PagesFunctionContext } from '../../_lib/types';

export const onRequestGet = async (
  context: PagesFunctionContext<{ id: string }>
): Promise<Response> => {
  const auth = await requireStaff(context.request, context.env);
  if (!auth.ok) return auth.response;

  const id = sanitizeId(context.params.id);
  const [row, link] = await Promise.all([
    context.env.DB.prepare('SELECT * FROM agreements WHERE id = ? LIMIT 1')
      .bind(id)
      .first<AgreementRow>(),
    context.env.DB.prepare(
      'SELECT * FROM customer_access_links WHERE agreement_id = ? ORDER BY created_at DESC LIMIT 1'
    )
      .bind(id)
      .first<CustomerAccessLinkRow>(),
  ]);

  if (!row) {
    return jsonResponse({ error: 'Agreement not found' }, 404);
  }
  return jsonResponse({ agreement: hydrateAgreementRow(row, link || null) });
};

export const onRequestPatch = async (
  context: PagesFunctionContext<{ id: string }>
): Promise<Response> => {
  const auth = await requireStaff(context.request, context.env);
  if (!auth.ok) return auth.response;

  try {
    const id = sanitizeId(context.params.id);
    const existing = await context.env.DB.prepare('SELECT * FROM agreements WHERE id = ? LIMIT 1')
      .bind(id)
      .first<AgreementRow>();
    if (!existing) {
      return jsonResponse({ error: 'Agreement not found' }, 404);
    }

    let rawBody: unknown;
    try {
      rawBody = await context.request.json();
    } catch {
      return jsonResponse({ error: 'Invalid JSON request body' }, 400);
    }
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return jsonResponse({ error: 'Invalid update payload' }, 400);
    }

    const patch = cleanAgreementPayload(rawBody as Record<string, unknown>);
    let existingData: Record<string, unknown> = {};
    try {
      existingData = cleanAgreementPayload(JSON.parse(existing.data_json) as Record<string, unknown>);
    } catch {
      existingData = {};
    }

    const merged: Record<string, unknown> = { ...existingData, ...patch, id: existing.id };
    if (
      typeof existingData.hirerSignature === 'string' &&
      existingData.hirerSignature.length > 0 &&
      (existing.status === 'signed' || existing.status === 'returned' || Boolean(existing.signed_at)) &&
      patch.hirerSignature === '' &&
      patch.clearHirerSignature !== true
    ) {
      merged.hirerSignature = existingData.hirerSignature;
      if (!merged.signedAt && existing.signed_at) {
        merged.signedAt = existing.signed_at;
      }
      if (merged.status === 'draft' || merged.status === 'awaiting_signature') {
        merged.status = existing.status;
      }
    }
    delete merged.clearHirerSignature;

    const offloaded = await offloadBinaryFieldsToKV(context.env, existing.id, merged);
    if ('error' in offloaded) {
      return jsonResponse({ error: offloaded.error }, offloaded.status || 400);
    }

    const cleanData = offloaded.data;
    const now = new Date().toISOString();
    const agreementNumber = String(cleanData.agreementNumber || existing.agreement_number)
      .trim()
      .slice(0, 40);
    const status = normalizeStatus(cleanData.status, existing.status);
    const renterName = String(cleanData.renterName ?? existing.renter_name).trim().slice(0, 160);
    const telephone = String(cleanData.telephone ?? existing.telephone).trim().slice(0, 40);
    const plateNumber = String(cleanData.plateNumber ?? existing.plate_number).trim().slice(0, 40);
    const typeOfVehicle = String(cleanData.typeOfVehicle ?? existing.type_of_vehicle)
      .trim()
      .slice(0, 120);
    const fromDate = String(cleanData.fromDate ?? existing.from_date).trim().slice(0, 32);
    const toDate = String(cleanData.toDate ?? existing.to_date).trim().slice(0, 32);
    const signedAt =
      typeof cleanData.signedAt === 'string' && cleanData.signedAt
        ? cleanData.signedAt
        : existing.signed_at;

    cleanData.agreementNumber = agreementNumber;
    cleanData.status = status;
    cleanData.createdAt = existing.created_at;
    cleanData.updatedAt = now;
    if (signedAt) cleanData.signedAt = signedAt;
    delete cleanData.signTokenActive;
    delete cleanData.signTokenExpiresAt;
    delete cleanData.signTokenUsedAt;
    delete cleanData.accessStatus;

    await context.env.DB.prepare(
      `UPDATE agreements
       SET agreement_number = ?, status = ?, renter_name = ?, telephone = ?,
           plate_number = ?, type_of_vehicle = ?, from_date = ?, to_date = ?,
           data_json = ?, signed_at = ?, updated_at = ?
       WHERE id = ?`
    )
      .bind(
        agreementNumber,
        status,
        renterName,
        telephone,
        plateNumber,
        typeOfVehicle,
        fromDate,
        toDate,
        JSON.stringify(cleanData),
        signedAt,
        now,
        existing.id
      )
      .run();

    await writeAuditLog(context.env, context.request, {
      eventType: 'agreement_updated',
      actorType: 'staff',
      actorId: auth.user.id,
      agreementId: existing.id,
      details: { agreementNumber, status },
    });

    const [updatedRow, link] = await Promise.all([
      context.env.DB.prepare('SELECT * FROM agreements WHERE id = ? LIMIT 1')
        .bind(existing.id)
        .first<AgreementRow>(),
      context.env.DB.prepare(
        'SELECT * FROM customer_access_links WHERE agreement_id = ? ORDER BY created_at DESC LIMIT 1'
      )
        .bind(existing.id)
        .first<CustomerAccessLinkRow>(),
    ]);

    return jsonResponse({
      agreement: updatedRow ? hydrateAgreementRow(updatedRow, link || null) : null,
    });
  } catch (err) {
    console.error('patch agreement error:', err);
    return jsonResponse({ error: 'Failed to update agreement.' }, 500);
  }
};

export const onRequestDelete = async (
  context: PagesFunctionContext<{ id: string }>
): Promise<Response> => {
  const auth = await requireStaff(context.request, context.env);
  if (!auth.ok) return auth.response;

  try {
    const id = sanitizeId(context.params.id);
    const existing = await context.env.DB.prepare(
      'SELECT id, agreement_number FROM agreements WHERE id = ? LIMIT 1'
    )
      .bind(id)
      .first<{ id: string; agreement_number: string }>();

    if (!existing) {
      return jsonResponse({ error: 'Agreement not found' }, 404);
    }

    await revokeCustomerSessionsForAgreement(context.env, id);
    await deleteAllAgreementAssets(context.env, id);
    await context.env.DB.prepare('DELETE FROM agreements WHERE id = ?').bind(id).run();

    await writeAuditLog(context.env, context.request, {
      eventType: 'agreement_deleted',
      actorType: 'staff',
      actorId: auth.user.id,
      agreementId: id,
      details: { agreementNumber: existing.agreement_number },
    });

    return jsonResponse({ ok: true });
  } catch (err) {
    console.error('delete agreement error:', err);
    return jsonResponse({ error: 'Failed to delete agreement.' }, 500);
  }
};
