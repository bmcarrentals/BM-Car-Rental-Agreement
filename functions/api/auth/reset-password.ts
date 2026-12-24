import {
  appendClearSessionCookies,
  checkRateLimit,
  clearRateLimit,
  jsonResponse,
  recordFailedAttempt,
} from '../../_lib/auth';
import { hashPassword, sha256Hex, validateStrongPassword } from '../../_lib/crypto';
import { buildSecurityNoticeEmail, sendEmail } from '../../_lib/email';
import { getOrInitAppSettings, revokeAllStaffSessions, writeAuditLog } from '../../_lib/security';
import type { PagesFunctionContext } from '../../_lib/types';

interface ResetRow {
  id: string;
  user_id: string;
  expires_at: string;
  used_at: string | null;
  invalidated_at: string | null;
}

export const onRequestGet = async (context: PagesFunctionContext): Promise<Response> => {
  try {
    const rate = await checkRateLimit(context.request, context.env, 'reset_password');
    if (!rate.allowed) {
      return jsonResponse(
        { valid: false, error: 'Too many attempts. Please try again later.' },
        429,
        { 'Retry-After': String(rate.retryAfterSec || 900) }
      );
    }
    const token = (new URL(context.request.url).searchParams.get('token') || '').trim();
    if (token.length < 16 || token.length > 128) {
      await recordFailedAttempt(context.request, context.env, 'reset_password');
      return jsonResponse({ valid: false, error: 'Invalid or expired reset link.' }, 404);
    }
    const tokenHash = await sha256Hex(token);
    const row = await context.env.DB.prepare(
      'SELECT id, user_id, expires_at, used_at, invalidated_at FROM password_reset_tokens WHERE token_hash = ? LIMIT 1'
    )
      .bind(tokenHash)
      .first<ResetRow>();

    if (!row || row.used_at || row.invalidated_at || new Date(row.expires_at).getTime() <= Date.now()) {
      await recordFailedAttempt(context.request, context.env, 'reset_password');
      return jsonResponse({ valid: false, error: 'This password reset link is invalid or has expired.' }, 410);
    }
    return jsonResponse({ valid: true, expiresAt: row.expires_at });
  } catch (err) {
    console.error('reset verify error:', err);
    return jsonResponse({ valid: false, error: 'Could not verify reset link.' }, 500);
  }
};

export const onRequestPost = async (context: PagesFunctionContext): Promise<Response> => {
  try {
    const rate = await checkRateLimit(context.request, context.env, 'reset_password');
    if (!rate.allowed) {
      return jsonResponse(
        { error: 'Too many password reset attempts. Please try again later.' },
        429,
        { 'Retry-After': String(rate.retryAfterSec || 900) }
      );
    }
    let body: Record<string, unknown> = {};
    try {
      body = (await context.request.json()) as Record<string, unknown>;
    } catch {
      return jsonResponse({ error: 'Invalid JSON request body' }, 400);
    }

    const token = String(body.token || '').trim();
    const newPassword = String(body.newPassword || '');
    const confirmPassword = String(body.confirmPassword || '');

    if (token.length < 16 || token.length > 128) {
      return jsonResponse({ error: 'Invalid or expired reset link.' }, 400);
    }
    if (newPassword !== confirmPassword) {
      return jsonResponse({ error: 'New password and confirmation do not match.' }, 400);
    }
    const strengthErr = validateStrongPassword(newPassword);
    if (strengthErr) {
      return jsonResponse({ error: strengthErr }, 400);
    }

    const tokenHash = await sha256Hex(token);
    const now = new Date().toISOString();

    const row = await context.env.DB.prepare(
      'SELECT id, user_id, expires_at, used_at, invalidated_at FROM password_reset_tokens WHERE token_hash = ? LIMIT 1'
    )
      .bind(tokenHash)
      .first<ResetRow>();

    if (!row || row.used_at || row.invalidated_at || new Date(row.expires_at).getTime() <= Date.now()) {
      await recordFailedAttempt(context.request, context.env, 'reset_password');
      return jsonResponse({ error: 'This password reset link is invalid or has expired.' }, 410);
    }
    await clearRateLimit(context.request, context.env, 'reset_password');

    // Consume token atomically
    const consumeRes = await context.env.DB.prepare(
      `UPDATE password_reset_tokens
       SET used_at = ?
       WHERE id = ? AND used_at IS NULL AND invalidated_at IS NULL AND expires_at > ?`
    )
      .bind(now, row.id, now)
      .run();
    if (!consumeRes.meta?.changes) {
      return jsonResponse({ error: 'This password reset link has already been used.' }, 410);
    }

    const hashed = await hashPassword(newPassword);
    await context.env.DB.prepare(
      `UPDATE staff_users
       SET password_hash = ?, password_salt = ?, iterations = ?, is_temporary_password = 0, updated_at = ?
       WHERE id = ?`
    )
      .bind(hashed.hashHex, hashed.saltHex, hashed.iterations, now, row.user_id)
      .run();

    // Invalidate all other reset tokens & all active sessions
    await context.env.DB.prepare(
      `UPDATE password_reset_tokens SET invalidated_at = ? WHERE user_id = ? AND id != ? AND used_at IS NULL`
    )
      .bind(now, row.user_id, row.id)
      .run();
    await revokeAllStaffSessions(context.env, row.user_id);

    await context.env.DB.prepare(
      `UPDATE app_settings SET password_changed_at = ?, updated_at = ? WHERE id = 'default'`
    )
      .bind(now, now)
      .run();

    const settings = await getOrInitAppSettings(context.env);
    if (settings.recovery_email) {
      const tpl = buildSecurityNoticeEmail(
        'Your BM Car Rental Password Was Reset',
        'Your staff portal password was successfully reset and all previous login sessions have been signed out.'
      );
      await sendEmail(context.env, {
        to: settings.recovery_email,
        subject: 'BM Car Rental — Password Reset Confirmed',
        title: tpl.title,
        bodyHtml: tpl.bodyHtml,
        text: tpl.text,
      }).catch(() => undefined);
    }

    await writeAuditLog(context.env, context.request, {
      eventType: 'password_reset_completed',
      actorType: 'staff',
      actorId: row.user_id,
    });

    return appendClearSessionCookies(
      jsonResponse(
        { ok: true, message: 'Password reset successfully. Please sign in with your new password.' },
        200
      ),
      context.request
    );
  } catch (err) {
    console.error('reset password error:', err);
    return jsonResponse({ error: 'Could not reset password.' }, 500);
  }
};
