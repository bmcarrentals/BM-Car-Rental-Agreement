import {
  checkRateLimit,
  clearRateLimit,
  createStaffSession,
  ensureInitialAdminFromEnv,
  getPrimaryAdminUser,
  hasEnvBootstrapAdmin,
  jsonResponse,
  normalizeEmail,
  recordFailedAttempt,
  toSafeUser,
} from '../../_lib/auth';
import { verifyPassword } from '../../_lib/crypto';
import { getOrInitAppSettings, writeAuditLog } from '../../_lib/security';
import type { PagesFunctionContext, StaffUserRow } from '../../_lib/types';

export const onRequestPost = async (context: PagesFunctionContext): Promise<Response> => {
  try {
    const rate = await checkRateLimit(context.request, context.env, 'staff_login');
    if (!rate.allowed) {
      return jsonResponse(
        { error: 'Too many failed login attempts. Please try again later.' },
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

    const email = normalizeEmail(String(body.email || ''));
    const password = String(body.password || '');
    if (!password) {
      return jsonResponse({ error: 'Password is required.' }, 400);
    }

    let user: StaffUserRow | null = null;
    if (email) {
      user = await context.env.DB.prepare('SELECT * FROM staff_users WHERE email = ? LIMIT 1')
        .bind(email)
        .first<StaffUserRow>();
    } else {
      user = await getPrimaryAdminUser(context.env);
    }

    let valid = false;
    if (user) {
      valid = await verifyPassword(
        password,
        user.password_hash,
        user.password_salt,
        user.iterations
      );
    } else if (hasEnvBootstrapAdmin(context.env)) {
      // First-run bootstrap from INITIAL_ADMIN_PASSWORD secret
      const bootstrapped = await ensureInitialAdminFromEnv(context.env, password);
      if (bootstrapped) {
        user = bootstrapped;
        valid = true;
      }
    } else {
      return jsonResponse(
        {
          error:
            'Initial admin password is not configured. Set the INITIAL_ADMIN_PASSWORD secret in Cloudflare Pages Settings.',
        },
        503
      );
    }

    if (!valid || !user) {
      await recordFailedAttempt(context.request, context.env, 'staff_login');
      await writeAuditLog(context.env, context.request, {
        eventType: 'staff_login_failed',
        actorType: 'staff',
        actorId: user?.id || null,
        details: { method: email ? 'email_password' : 'password' },
      });
      return jsonResponse({ error: 'Incorrect password. Please try again.' }, 401);
    }

    await clearRateLimit(context.request, context.env, 'staff_login');
    const settings = await getOrInitAppSettings(context.env);
    const now = new Date().toISOString();
    await context.env.DB.prepare(
      'UPDATE staff_users SET last_login_at = ?, updated_at = ? WHERE id = ?'
    )
      .bind(now, now, user.id)
      .run();

    const session = await createStaffSession(
      context.request,
      context.env,
      user.id,
      settings.session_timeout_hours
    );

    await writeAuditLog(context.env, context.request, {
      eventType: 'staff_login_success',
      actorType: 'staff',
      actorId: user.id,
      details: { isTemporaryPassword: Boolean(user.is_temporary_password) },
    });

    return jsonResponse(
      {
        authenticated: true,
        user: toSafeUser(user),
        sessionToken: session.rawToken,
        expiresAt: session.expiresAt,
      },
      200,
      { 'Set-Cookie': session.cookie }
    );
  } catch (err) {
    console.error('auth login error:', err);
    return jsonResponse({ error: 'Sign in failed. Please try again.' }, 500);
  }
};
