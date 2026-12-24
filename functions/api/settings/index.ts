import { jsonResponse, requireStaff } from '../../_lib/auth';
import { resolveEmailConfig } from '../../_lib/email';
import { getOrInitAppSettings, writeAuditLog } from '../../_lib/security';
import type { PagesFunctionContext } from '../../_lib/types';

function serializeSettings(row: Awaited<ReturnType<typeof getOrInitAppSettings>>, emailConfigured: boolean) {
  return {
    companyName: row.company_name,
    companyNameAr: row.company_name_ar,
    companyEmail: row.company_email,
    companyPhone: row.company_phone,
    defaultLanguage: row.default_language,
    recoveryEmail: row.recovery_email,
    recoveryEmailVerifiedAt: row.recovery_email_verified_at,
    pendingRecoveryEmail: row.pending_recovery_email,
    pendingRecoveryOldVerified: Boolean(row.pending_recovery_old_verified_at),
    sessionTimeoutHours: row.session_timeout_hours,
    defaultSignLinkHours: row.default_sign_link_hours,
    customerCodeExpiryHours: row.customer_code_expiry_hours,
    maxCodeAttempts: row.max_code_attempts,
    passwordChangedAt: row.password_changed_at,
    emailConfigured,
    updatedAt: row.updated_at,
  };
}

export const onRequestGet = async (context: PagesFunctionContext): Promise<Response> => {
  const auth = await requireStaff(context.request, context.env);
  if (!auth.ok) return auth.response;

  try {
    const row = await getOrInitAppSettings(context.env);
    return jsonResponse({ settings: serializeSettings(row, Boolean(resolveEmailConfig(context.env))) });
  } catch (err) {
    console.error('get settings error:', err);
    return jsonResponse({ error: 'Could not load settings.' }, 500);
  }
};

export const onRequestPatch = async (context: PagesFunctionContext): Promise<Response> => {
  const auth = await requireStaff(context.request, context.env);
  if (!auth.ok) return auth.response;

  try {
    let body: Record<string, unknown> = {};
    try {
      body = (await context.request.json()) as Record<string, unknown>;
    } catch {
      return jsonResponse({ error: 'Invalid JSON request body' }, 400);
    }

    // Recovery email can NEVER be updated directly — must go through dual email verification
    if ('recoveryEmail' in body || 'recovery_email' in body) {
      return jsonResponse(
        { error: 'Recovery email cannot be changed directly. Use the email verification flow.' },
        403
      );
    }

    const current = await getOrInitAppSettings(context.env);
    const companyName =
      typeof body.companyName === 'string' && body.companyName.trim()
        ? body.companyName.trim().slice(0, 120)
        : current.company_name;
    const companyNameAr =
      typeof body.companyNameAr === 'string' && body.companyNameAr.trim()
        ? body.companyNameAr.trim().slice(0, 120)
        : current.company_name_ar;
    const companyEmail =
      typeof body.companyEmail === 'string'
        ? body.companyEmail.trim().slice(0, 120)
        : current.company_email;
    const companyPhone =
      typeof body.companyPhone === 'string' && body.companyPhone.trim()
        ? body.companyPhone.trim().slice(0, 40)
        : current.company_phone;
    const defaultLanguage =
      body.defaultLanguage === 'ar' || body.defaultLanguage === 'en'
        ? body.defaultLanguage
        : current.default_language;

    const clampInt = (raw: unknown, fallback: number, min: number, max: number) => {
      const n = Number(raw);
      return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
    };

    const sessionTimeoutHours = clampInt(
      body.sessionTimeoutHours,
      current.session_timeout_hours,
      1,
      720
    );
    const defaultSignLinkHours = clampInt(
      body.defaultSignLinkHours,
      current.default_sign_link_hours,
      1,
      168
    );
    const customerCodeExpiryHours = clampInt(
      body.customerCodeExpiryHours,
      current.customer_code_expiry_hours,
      1,
      Math.min(168, defaultSignLinkHours)
    );
    const maxCodeAttempts = clampInt(body.maxCodeAttempts, current.max_code_attempts, 3, 10);
    const now = new Date().toISOString();

    await context.env.DB.prepare(
      `UPDATE app_settings
       SET company_name = ?, company_name_ar = ?, company_email = ?, company_phone = ?,
           default_language = ?, session_timeout_hours = ?, default_sign_link_hours = ?,
           customer_code_expiry_hours = ?, max_code_attempts = ?, updated_at = ?
       WHERE id = 'default'`
    )
      .bind(
        companyName,
        companyNameAr,
        companyEmail,
        companyPhone,
        defaultLanguage,
        sessionTimeoutHours,
        defaultSignLinkHours,
        customerCodeExpiryHours,
        maxCodeAttempts,
        now
      )
      .run();

    await writeAuditLog(context.env, context.request, {
      eventType: 'settings_updated',
      actorType: 'staff',
      actorId: auth.user.id,
      details: {
        sessionTimeoutHours,
        defaultSignLinkHours,
        customerCodeExpiryHours,
        maxCodeAttempts,
        defaultLanguage,
      },
    });

    const updated = await getOrInitAppSettings(context.env);
    return jsonResponse({ settings: serializeSettings(updated, Boolean(resolveEmailConfig(context.env))) });
  } catch (err) {
    console.error('update settings error:', err);
    return jsonResponse({ error: 'Could not save settings.' }, 500);
  }
};
