import {
  checkRateLimit,
  clearRateLimit,
  jsonResponse,
  recordFailedAttempt,
  requireStaff,
} from '../../../_lib/auth';
import {
  bytesToHex,
  generateId,
  generateNumericCode,
  hashPassword,
  validateStrongPassword,
  verifyPassword,
} from '../../../_lib/crypto';
import { buildVerificationCodeEmail, resolveEmailConfig, sendEmail } from '../../../_lib/email';
import {
  computeAccessCodeHmac,
  getOrInitAppSettings,
  writeAuditLog,
} from '../../../_lib/security';
import type { PagesFunctionContext, StaffUserRow } from '../../../_lib/types';

const OTP_TTL_MINUTES = 10;

export const onRequestPost = async (context: PagesFunctionContext): Promise<Response> => {
  const auth = await requireStaff(context.request, context.env);
  if (!auth.ok) return auth.response;

  try {
    const rate = await checkRateLimit(context.request, context.env, 'password_change_req');
    if (!rate.allowed) {
      return jsonResponse(
        { error: 'Too many password change attempts. Please wait and try again later.' },
        429,
        { 'Retry-After': String(rate.retryAfterSec || 900) }
      );
    }
    if (!resolveEmailConfig(context.env)) {
      return jsonResponse(
        {
          error:
            'Email delivery is not configured on the server. Set EMAIL_FROM and BREVO_API_KEY (or RESEND_API_KEY) before changing the password.',
        },
        503
      );
    }

    let body: Record<string, unknown> = {};
    try {
      body = (await context.request.json()) as Record<string, unknown>;
    } catch {
      return jsonResponse({ error: 'Invalid JSON request body' }, 400);
    }

    const currentPassword = String(body.currentPassword || '');
    const newPassword = String(body.newPassword || '');
    const confirmPassword = String(body.confirmPassword || '');

    if (!currentPassword) {
      return jsonResponse({ error: 'Current password is required.' }, 400);
    }
    if (newPassword !== confirmPassword) {
      return jsonResponse({ error: 'New password and confirmation do not match.' }, 400);
    }
    if (newPassword === currentPassword) {
      return jsonResponse({ error: 'New password must be different from your current password.' }, 400);
    }

    const strengthErr = validateStrongPassword(newPassword);
    if (strengthErr) {
      return jsonResponse({ error: strengthErr }, 400);
    }

    const user = await context.env.DB.prepare('SELECT * FROM staff_users WHERE id = ? LIMIT 1')
      .bind(auth.user.id)
      .first<StaffUserRow>();
    if (!user) {
      return jsonResponse({ error: 'Account not found.' }, 404);
    }

    const matchesCurrent = await verifyPassword(
      currentPassword,
      user.password_hash,
      user.password_salt,
      user.iterations
    );
    if (!matchesCurrent) {
      await recordFailedAttempt(context.request, context.env, 'password_change_req');
      await writeAuditLog(context.env, context.request, {
        eventType: 'password_change_wrong_current',
        actorType: 'staff',
        actorId: auth.user.id,
      });
      return jsonResponse({ error: 'Current password is incorrect.' }, 401);
    }
    await clearRateLimit(context.request, context.env, 'password_change_req');

    const settings = await getOrInitAppSettings(context.env);
    const targetEmail = (settings.recovery_email || '').trim().toLowerCase();
    if (!targetEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
      return jsonResponse(
        {
          error:
            'No valid registered recovery email is configured. Set RECOVERY_EMAIL in Cloudflare Pages Secrets.',
        },
        400
      );
    }

    const verificationId = generateId('evf');
    const code = generateNumericCode(6);
    const saltHex = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
    const codeHmac = await computeAccessCodeHmac(context.env, verificationId, saltHex, code);
    if (!codeHmac) {
      return jsonResponse(
        {
          error:
            'ACCESS_CODE_SECRET is not configured on the server. Set this secret in Cloudflare Pages Settings.',
        },
        503
      );
    }

    const pendingHash = await hashPassword(newPassword);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + OTP_TTL_MINUTES * 60 * 1000).toISOString();

    // Invalidate prior pending password_change requests
    await context.env.DB.prepare(
      `UPDATE email_verifications SET invalidated_at = ?
       WHERE user_id = ? AND purpose = 'password_change' AND used_at IS NULL AND invalidated_at IS NULL`
    )
      .bind(now.toISOString(), auth.user.id)
      .run();

    await context.env.DB.prepare(
      `INSERT INTO email_verifications (id, user_id, purpose, target_email, code_hmac, code_salt, payload_json, max_attempts, expires_at, created_at)
       VALUES (?, ?, 'password_change', ?, ?, ?, ?, 5, ?, ?)`
    )
      .bind(
        verificationId,
        auth.user.id,
        targetEmail,
        codeHmac,
        saltHex,
        JSON.stringify(pendingHash),
        expiresAt,
        now.toISOString()
      )
      .run();

    const tpl = buildVerificationCodeEmail(
      'Approve Your Password Change',
      code,
      OTP_TTL_MINUTES
    );
    const dispatched = await sendEmail(context.env, {
      to: targetEmail,
      subject: 'BM Car Rental — Password Change Verification Code',
      title: tpl.title,
      bodyHtml: tpl.bodyHtml,
      text: tpl.text,
    });

    if (!dispatched.ok) {
      await context.env.DB.prepare('UPDATE email_verifications SET invalidated_at = ? WHERE id = ?')
        .bind(now.toISOString(), verificationId)
        .run();
      return jsonResponse({ error: dispatched.error || 'Failed to send verification code.' }, 503);
    }

    await writeAuditLog(context.env, context.request, {
      eventType: 'password_change_code_sent',
      actorType: 'staff',
      actorId: auth.user.id,
      details: { expiresMinutes: OTP_TTL_MINUTES },
    });

    return jsonResponse({
      ok: true,
      verificationId,
      expiresAt,
      maskedEmail: targetEmail.replace(/(^.).*(@.*$)/, '$1***$2'),
    });
  } catch (err) {
    console.error('password change request error:', err);
    return jsonResponse({ error: 'Could not send verification code.' }, 500);
  }
};
