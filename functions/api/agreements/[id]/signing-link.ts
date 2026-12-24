import { jsonResponse, requireStaff } from '../../../_lib/auth';
import { bytesToHex, generateId, generateNumericCode, generateToken, sanitizeId, sha256Hex } from '../../../_lib/crypto';
import {
  computeAccessCodeHmac,
  getOrInitAppSettings,
  revokeCustomerSessionsForAgreement,
  writeAuditLog,
} from '../../../_lib/security';
import type { AgreementRow, CustomerAccessLinkRow, PagesFunctionContext } from '../../../_lib/types';

export const onRequestPost = async (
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

    let body: Record<string, unknown> = {};
    try {
      body = (await context.request.json()) as Record<string, unknown>;
    } catch {
      body = {};
    }

    const settings = await getOrInitAppSettings(context.env);
    const requestedHours = Number(body.expiresInHours);
    const linkHours =
      Number.isFinite(requestedHours) && requestedHours >= 1 && requestedHours <= 168
        ? requestedHours
        : settings.default_sign_link_hours || 24;
    const codeHours = Math.min(linkHours, Math.max(1, settings.customer_code_expiry_hours || 24));
    const maxAttempts = Math.min(10, Math.max(3, settings.max_code_attempts || 5));

    const prevLink = await context.env.DB.prepare(
      'SELECT * FROM customer_access_links WHERE agreement_id = ? ORDER BY created_at DESC LIMIT 1'
    )
      .bind(id)
      .first<CustomerAccessLinkRow>();

    const isNewRevision = Boolean(body.reissueRevision);
    const revisionNo = prevLink ? prevLink.revision_no + (isNewRevision ? 1 : 0) : 1;

    const linkId = generateId('lnk');
    const rawToken = generateToken(32);
    const tokenHash = await sha256Hex(rawToken);
    const accessCode = generateNumericCode(4);
    const codeSalt = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
    const codeHmac = await computeAccessCodeHmac(context.env, linkId, codeSalt, accessCode);

    if (!codeHmac) {
      return jsonResponse(
        {
          error:
            'ACCESS_CODE_SECRET is not configured on the server. Set ACCESS_CODE_SECRET in Cloudflare Pages Secrets before generating customer access codes.',
        },
        503
      );
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const expiresAt = new Date(now.getTime() + linkHours * 3600 * 1000).toISOString();
    const codeExpiresAt = new Date(now.getTime() + codeHours * 3600 * 1000).toISOString();

    // Immediately revoke all prior active links & customer sessions for this agreement
    await context.env.DB.prepare(
      `UPDATE customer_access_links
       SET status = 'revoked', revoked_at = ?, updated_at = ?
       WHERE agreement_id = ? AND status IN ('active', 'locked')`
    )
      .bind(nowIso, nowIso, id)
      .run();
    await revokeCustomerSessionsForAgreement(context.env, id);

    await context.env.DB.prepare(
      `INSERT INTO customer_access_links (
         id, agreement_id, token_hash, code_hmac, code_salt, status,
         revision_no, max_attempts, failed_attempts, expires_at, code_expires_at,
         created_by, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, 'active', ?, ?, 0, ?, ?, ?, ?, ?)`
    )
      .bind(
        linkId,
        id,
        tokenHash,
        codeHmac,
        codeSalt,
        revisionNo,
        maxAttempts,
        expiresAt,
        codeExpiresAt,
        auth.user.id,
        nowIso,
        nowIso
      )
      .run();

    // Keep agreement status synced; if explicitly starting a new revision after signing, reopen for signature
    const nextStatus =
      isNewRevision && existing.status === 'signed'
        ? 'awaiting_signature'
        : existing.status === 'draft'
          ? 'awaiting_signature'
          : existing.status;

    await context.env.DB.prepare(
      `UPDATE agreements
       SET sign_token_hash = ?,
           sign_token_expires_at = ?,
           sign_token_revoked_at = NULL,
           sign_token_used_at = NULL,
           status = ?,
           updated_at = ?
       WHERE id = ?`
    )
      .bind(tokenHash, expiresAt, nextStatus, nowIso, id)
      .run();

    await writeAuditLog(context.env, context.request, {
      eventType: isNewRevision ? 'agreement_revision_issued' : 'customer_access_generated',
      actorType: 'staff',
      actorId: auth.user.id,
      agreementId: id,
      details: { agreementNumber: existing.agreement_number, revisionNo, expiresAt, maxAttempts },
    });

    // Return raw token and 4-digit access code ONCE to authenticated staff; NEVER stored in plaintext
    return jsonResponse({
      linkId,
      token: rawToken,
      accessCode,
      expiresAt,
      codeExpiresAt,
      maxAttempts,
      revisionNo,
      status: nextStatus,
      accessStatus: 'active',
      relativePath: `/?sign=${encodeURIComponent(rawToken)}`,
    });
  } catch (err) {
    console.error('signing link generation error:', err);
    return jsonResponse({ error: 'Could not generate customer access link.' }, 500);
  }
};
