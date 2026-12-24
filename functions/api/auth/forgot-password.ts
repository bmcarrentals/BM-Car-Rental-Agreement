import {
  checkRateLimit,
  getPrimaryAdminUser,
  jsonResponse,
  normalizeEmail,
  recordFailedAttempt,
} from '../../_lib/auth';
import { generateId, generateToken, sha256Hex, timingSafeEqual } from '../../_lib/crypto';
import { buildPasswordResetEmail, resolveEmailConfig, sendEmail } from '../../_lib/email';
import { getOrInitAppSettings, writeAuditLog } from '../../_lib/security';
import type { PagesFunctionContext } from '../../_lib/types';

const RESET_TTL_MINUTES = 15;

export const onRequestPost = async (context: PagesFunctionContext): Promise<Response> => {
  try {
    const rate = await checkRateLimit(context.request, context.env, 'forgot_password');
    if (!rate.allowed) {
      return jsonResponse(
        { error: 'Too many password reset requests. Please try again later.' },
        429,
        { 'Retry-After': String(rate.retryAfterSec || 900) }
      );
    }

    if (!resolveEmailConfig(context.env)) {
      return jsonResponse(
        {
          error:
            'Email delivery is not configured on the server. Configure EMAIL_FROM and BREVO_API_KEY (or RESEND_API_KEY) to enable password recovery.',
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

    const email = normalizeEmail(String(body.email || ''));
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return jsonResponse({ error: 'Please enter a valid email address.' }, 400);
    }

    await recordFailedAttempt(context.request, context.env, 'forgot_password');

    const settings = await getOrInitAppSettings(context.env);
    const admin = await getPrimaryAdminUser(context.env);
    const registeredEmail = normalizeEmail(settings.recovery_email || admin?.email || '');

    // Always return a neutral success response if the email does not match to prevent account enumeration
    if (!registeredEmail || !admin || !timingSafeEqual(email, registeredEmail)) {
      await writeAuditLog(context.env, context.request, {
        eventType: 'password_reset_requested_unmatched',
        actorType: 'system',
        details: { matched: false },
      });
      return jsonResponse({
        ok: true,
        message: 'If that email matches the registered recovery email, a reset link has been sent.',
      });
    }

    const now = new Date();
    const expiresAt = new Date(now.getTime() + RESET_TTL_MINUTES * 60 * 1000).toISOString();
    const rawToken = generateToken(32);
    const tokenHash = await sha256Hex(rawToken);

    // Invalidate all previous pending reset tokens
    await context.env.DB.prepare(
      `UPDATE password_reset_tokens SET invalidated_at = ? WHERE user_id = ? AND used_at IS NULL AND invalidated_at IS NULL`
    )
      .bind(now.toISOString(), admin.id)
      .run();

    await context.env.DB.prepare(
      `INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?)`
    )
      .bind(generateId('rst'), admin.id, tokenHash, expiresAt, now.toISOString())
      .run();

    const origin = (context.env.APP_ORIGIN || new URL(context.request.url).origin).replace(/\/$/, '');
    const resetUrl = `${origin}/?reset=${encodeURIComponent(rawToken)}`;
    const tpl = buildPasswordResetEmail(resetUrl, RESET_TTL_MINUTES);

    const dispatched = await sendEmail(context.env, {
      to: registeredEmail,
      subject: 'BM Car Rental — Password Reset Link',
      title: tpl.title,
      bodyHtml: tpl.bodyHtml,
      text: tpl.text,
    });

    if (!dispatched.ok) {
      return jsonResponse({ error: dispatched.error || 'Failed to send reset email.' }, 503);
    }

    await writeAuditLog(context.env, context.request, {
      eventType: 'password_reset_requested',
      actorType: 'staff',
      actorId: admin.id,
      details: { expiresMinutes: RESET_TTL_MINUTES },
    });

    return jsonResponse({
      ok: true,
      message: 'If that email matches the registered recovery email, a reset link has been sent.',
    });
  } catch (err) {
    console.error('forgot password error:', err);
    return jsonResponse({ error: 'Could not process password reset request.' }, 500);
  }
};
