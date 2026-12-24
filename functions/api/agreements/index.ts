import { jsonResponse, requireStaff } from '../../_lib/auth';
import {
  cleanAgreementPayload,
  hydrateAgreementRow,
  normalizeStatus,
  offloadBinaryFieldsToKV,
} from '../../_lib/agreements';
import { generateId, sanitizeId } from '../../_lib/crypto';
import { writeAuditLog } from '../../_lib/security';
import type { AgreementRow, CustomerAccessLinkRow, PagesFunctionContext } from '../../_lib/types';

async function getLatestLinksMap(
  context: PagesFunctionContext
): Promise<Map<string, CustomerAccessLinkRow>> {
  const map = new Map<string, CustomerAccessLinkRow>();
  const res = await context.env.DB.prepare(
    `SELECT id, agreement_id, status, revision_no, max_attempts, failed_attempts,
            locked_until, expires_at, code_expires_at, revoked_at, signed_at,
            created_at, updated_at
     FROM (
       SELECT id, agreement_id, status, revision_no, max_attempts, failed_attempts,
              locked_until, expires_at, code_expires_at, revoked_at, signed_at,
              created_at, updated_at,
              ROW_NUMBER() OVER (PARTITION BY agreement_id ORDER BY created_at DESC) AS rn
       FROM customer_access_links
     )
     WHERE rn = 1`
  ).all<CustomerAccessLinkRow>();
  for (const row of res.results || []) {
    map.set(row.agreement_id, row);
  }
  return map;
}

export const onRequestGet = async (context: PagesFunctionContext): Promise<Response> => {
  const auth = await requireStaff(context.request, context.env);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(context.request.url);
    const statusFilter = (url.searchParams.get('status') || '').trim();
    const q = (url.searchParams.get('q') || '').trim().toLowerCase();

    const [agreementsRes, latestLinks] = await Promise.all([
      statusFilter && ['draft', 'awaiting_signature', 'signed', 'returned'].includes(statusFilter)
        ? context.env.DB.prepare(
            'SELECT * FROM agreements WHERE status = ? ORDER BY updated_at DESC LIMIT 500'
          )
            .bind(statusFilter)
            .all<AgreementRow>()
        : context.env.DB.prepare('SELECT * FROM agreements ORDER BY updated_at DESC LIMIT 500').all<AgreementRow>(),
      getLatestLinksMap(context),
    ]);

    let agreements = (agreementsRes.results || []).map((row) =>
      hydrateAgreementRow(row, latestLinks.get(row.id) || null)
    );
    if (q) {
      agreements = agreements.filter((a) =>
        [a.agreementNumber, a.renterName, a.plateNumber, a.typeOfVehicle, a.telephone]
          .map((v) => String(v || '').toLowerCase())
          .some((field) => field.includes(q))
      );
    }

    return jsonResponse({ agreements });
  } catch (err) {
    console.error('list agreements error:', err);
    return jsonResponse({ error: 'Failed to load agreements from server.' }, 500);
  }
};

export const onRequestPost = async (context: PagesFunctionContext): Promise<Response> => {
  const auth = await requireStaff(context.request, context.env);
  if (!auth.ok) return auth.response;

  try {
    let rawBody: unknown;
    try {
      rawBody = await context.request.json();
    } catch {
      return jsonResponse({ error: 'Invalid JSON request body' }, 400);
    }
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return jsonResponse({ error: 'Invalid agreement payload' }, 400);
    }

    const body = cleanAgreementPayload(rawBody as Record<string, unknown>);
    const incomingId = typeof body.id === 'string' && body.id.trim() ? sanitizeId(body.id) : '';
    const now = new Date().toISOString();

    const existing = incomingId
      ? await context.env.DB.prepare('SELECT * FROM agreements WHERE id = ? LIMIT 1')
          .bind(incomingId)
          .first<AgreementRow>()
      : null;

    const agreementId = existing ? existing.id : incomingId || generateId('agr');
    const existingData = existing
      ? (() => {
          try {
            return cleanAgreementPayload(JSON.parse(existing.data_json) as Record<string, unknown>);
          } catch {
            return {};
          }
        })()
      : {};

    const merged: Record<string, unknown> = {
      ...existingData,
      ...body,
      id: agreementId,
    };

    // Guard against stale browser drafts accidentally clearing a remote customer signature
    if (
      existing &&
      typeof existingData.hirerSignature === 'string' &&
      existingData.hirerSignature.length > 0 &&
      (existing.status === 'signed' || existing.status === 'returned' || Boolean(existing.signed_at)) &&
      body.hirerSignature === '' &&
      body.clearHirerSignature !== true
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

    const offloaded = await offloadBinaryFieldsToKV(context.env, agreementId, merged);
    if ('error' in offloaded) {
      return jsonResponse({ error: offloaded.error }, offloaded.status || 400);
    }

    const cleanData = offloaded.data;
    const agreementNumber = String(cleanData.agreementNumber || existing?.agreement_number || '0000')
      .trim()
      .slice(0, 40);
    const status = normalizeStatus(cleanData.status, existing?.status || 'draft');
    const renterName = String(cleanData.renterName || '').trim().slice(0, 160);
    const telephone = String(cleanData.telephone || '').trim().slice(0, 40);
    const plateNumber = String(cleanData.plateNumber || '').trim().slice(0, 40);
    const typeOfVehicle = String(cleanData.typeOfVehicle || '').trim().slice(0, 120);
    const fromDate = String(cleanData.fromDate || '').trim().slice(0, 32);
    const toDate = String(cleanData.toDate || '').trim().slice(0, 32);
    const signedAt =
      typeof cleanData.signedAt === 'string' && cleanData.signedAt
        ? cleanData.signedAt
        : existing?.signed_at || (status === 'signed' && cleanData.hirerSignature ? now : null);

    cleanData.agreementNumber = agreementNumber;
    cleanData.status = status;
    cleanData.createdAt = existing?.created_at || now;
    cleanData.updatedAt = now;
    if (signedAt) cleanData.signedAt = signedAt;
    delete cleanData.signTokenActive;
    delete cleanData.signTokenExpiresAt;
    delete cleanData.signTokenUsedAt;
    delete cleanData.accessStatus;
    delete cleanData.linkCreatedAt;
    delete cleanData.linkExpiresAt;
    delete cleanData.revisionNo;
    delete cleanData.failedAttempts;
    delete cleanData.maxAttempts;

    const dataJson = JSON.stringify(cleanData);

    if (existing) {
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
          dataJson,
          signedAt,
          now,
          agreementId
        )
        .run();
    } else {
      await context.env.DB.prepare(
        `INSERT INTO agreements (
           id, agreement_number, status, renter_name, telephone, plate_number,
           type_of_vehicle, from_date, to_date, data_json, signed_at,
           created_by, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          agreementId,
          agreementNumber,
          status,
          renterName,
          telephone,
          plateNumber,
          typeOfVehicle,
          fromDate,
          toDate,
          dataJson,
          signedAt,
          auth.user.id,
          now,
          now
        )
        .run();
    }

    await writeAuditLog(context.env, context.request, {
      eventType: existing ? 'agreement_updated' : 'agreement_created',
      actorType: 'staff',
      actorId: auth.user.id,
      agreementId,
      details: { agreementNumber, status },
    });

    const [savedRow, latestLink] = await Promise.all([
      context.env.DB.prepare('SELECT * FROM agreements WHERE id = ? LIMIT 1')
        .bind(agreementId)
        .first<AgreementRow>(),
      context.env.DB.prepare(
        'SELECT * FROM customer_access_links WHERE agreement_id = ? ORDER BY created_at DESC LIMIT 1'
      )
        .bind(agreementId)
        .first<CustomerAccessLinkRow>(),
    ]);

    if (!savedRow) {
      return jsonResponse({ error: 'Failed to retrieve saved agreement.' }, 500);
    }
    return jsonResponse(
      { agreement: hydrateAgreementRow(savedRow, latestLink || null) },
      existing ? 200 : 201
    );
  } catch (err) {
    console.error('save agreement error:', err);
    return jsonResponse({ error: 'Failed to save agreement to server database.' }, 500);
  }
};
