import { appendClearSessionCookies, jsonResponse, requireStaff } from '../../../_lib/auth';
import { buildSecurityNoticeEmail, sendEmail } from '../../../_lib/email';
import {
  getOrInitAppSettings,
  revokeAllStaffSessions,
  verifyAccessCodeHmac,
  writeAuditLog,
} from '../../../_lib/security';
import type { PagesFunctionContext } from '../../../_lib/types';

interface VerificationRow {
  id: string;
  user_id: string;
  target_email: string;
  code_hmac: string;
  code_salt: string;
  payload_json: string | null;
  attempts: number;
  max_attempts: number;
  expires_at: string;
  used_at: string | null;
  invalidated_at: string | null;
}

export const onRequestPost = async (context: PagesFunctionContext): Promise<Response> => {
  const auth = await requireStaff(context.request, context.env);
  if (!auth.ok) return auth.response;

  try {
    let body: Record<string, unknown> = {};
    try {
      body = (await context.request.json()) as Record<string, unknown>;
    } catch {
      return jsonResponse({ error: 'Invalid JSON request body' }, 400);
    }

    const verificationId = String(body.verificationId || '').trim();
    const code = String(body.code || '').replace(/\D/g, '');
    if (!verificationId || code.length !== 6) {
      return jsonResponse({ error: 'Please enter the 6-digit email verification code.' }, 400);
    }

    const row = await context.env.DB.prepare(
      `SELECT * FROM email_verifications
       WHERE id = ? AND user_id = ? AND purpose = 'password_change'
       LIMIT 1`
    )
      .bind(verificationId, auth.user.id)
      .first<VerificationRow>();

    const now = new Date().toISOString();
    if (!row || row.used_at || row.invalidated_at) {
      return jsonResponse({ error: 'Verification request is invalid or already used.' }, 410);
    }
    if (new Date(row.expires_at).getTime() <= Date.now()) {
      return jsonResponse({ error: 'Verification code has expired. Please request a new code.' }, 410);
    }
    if (row.attempts >= row.max_attempts) {
      return jsonResponse({ error: 'Maximum incorrect attempts reached. Please request a new code.' }, 429);
    }

    const valid = await verifyAccessCodeHmac(context.env, row.id, row.code_salt, code, row.code_hmac);
    if (!valid) {
      const nextAttempts = row.attempts + 1;
      await context.env.DB.prepare(
        `UPDATE email_verifications SET attempts = ?, invalidated_at = CASE WHEN ? >= max_attempts THEN ? ELSE invalidated_at END WHERE id = ?`
      )
        .bind(nextAttempts, nextAttempts, now, row.id)
        .run();
      await writeAuditLog(context.env, context.request, {
        eventType: 'password_change_code_failed',
        actorType: 'staff',
        actorId: auth.user.id,
        details: { attempts: nextAttempts },
      });
      return jsonResponse(
        { error: `Incorrect verification code. ${Math.max(0, row.max_attempts - nextAttempts)} attempts remaining.` },
        401
      );
    }

    const pendingHash = row.payload_json ? (JSON.parse(row.payload_json) as { hashHex: string; saltHex: string; iterations: number }) : null;
    if (!pendingHash?.hashHex || !pendingHash?.saltHex) {
      return jsonResponse({ error: 'Verification payload missing. Please restart password change.' }, 400);
    }

    // Consume atomically
    const consumed = await context.env.DB.prepare(
      `UPDATE email_verifications SET used_at = ? WHERE id = ? AND used_at IS NULL AND invalidated_at IS NULL`
    )
      .bind(now, row.id)
      .run();
    if (!consumed.meta?.changes) {
      return jsonResponse({ error: 'Verification code has already been used.' }, 410);
    }

    await context.env.DB.prepare(
      `UPDATE staff_users
       SET password_hash = ?, password_salt = ?, iterations = ?, is_temporary_password = 0, updated_at = ?
       WHERE id = ?`
    )
      .bind(pendingHash.hashHex, pendingHash.saltHex, pendingHash.iterations, now, auth.user.id)
      .run();

    // Invalidate ALL previous login sessions & pending reset tokens for this account
    await revokeAllStaffSessions(context.env, auth.user.id);
    await context.env.DB.prepare(
      `UPDATE password_reset_tokens SET invalidated_at = ? WHERE user_id = ? AND used_at IS NULL`
    )
      .bind(now, auth.user.id)
      .run();

    await context.env.DB.prepare(
      `UPDATE app_settings SET password_changed_at = ?, updated_at = ? WHERE id = 'default'`
    )
      .bind(now, now)
      .run();

    const settings = await getOrInitAppSettings(context.env);
    if (settings.recovery_email) {
      const tpl = buildSecurityNoticeEmail(
        'Your BM Car Rental Password Has Been Changed',
        'Your application password was updated successfully and all active login sessions were signed out.'
      );
      await sendEmail(context.env, {
        to: settings.recovery_email,
        subject: 'BM Car Rental — Password Changed Confirmation',
        title: tpl.title,
        bodyHtml: tpl.bodyHtml,
        text: tpl.text,
      }).catch(() => undefined);
    }

    await writeAuditLog(context.env, context.request, {
      eventType: 'password_changed',
      actorType: 'staff',
      actorId: auth.user.id,
    });

    return appendClearSessionCookies(
      jsonResponse(
        { ok: true, signedOut: true, message: 'Password updated successfully. Please sign in with your new password.' },
        200
      ),
      context.request
    );
  } catch (err) {
    console.error('password confirm error:', err);
    return jsonResponse({ error: 'Could not update password.' }, 500);
  }
};
