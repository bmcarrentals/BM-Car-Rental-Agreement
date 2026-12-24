import {
  generateId,
  generateToken,
  hmacSha256Hex,
  sha256Hex,
  verifyHmacSha256Hex,
} from './crypto';
import { isHttpsRequest, jsonResponse } from './auth';
import type { AppSettingsRow, CustomerSessionRow, Env } from './types';

export const CUSTOMER_COOKIE_NAME = 'bm_customer_session';
export const CUSTOMER_SESSION_TTL_HOURS = 2; // Short-lived customer session (2 hours)

const BLOCKED_AUDIT_KEYS = /pass|secret|token|code|hmac|salt|cookie|auth|api[_-]?key/i;

export function getClientIpHint(request: Request): string {
  const ip =
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    '';
  if (!ip) return '';
  if (ip.includes('.')) {
    const parts = ip.split('.');
    return parts.length === 4 ? `${parts[0]}.${parts[1]}.${parts[2]}.x` : 'ipv4';
  }
  return `${ip.split(':').slice(0, 3).join(':')}:*`;
}

export function sanitizeAuditDetails(details: Record<string, unknown>): string {
  const safe: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(details || {})) {
    if (BLOCKED_AUDIT_KEYS.test(key)) continue;
    if (typeof val === 'string') {
      safe[key] = val.slice(0, 200);
    } else if (typeof val === 'number' || typeof val === 'boolean' || val === null) {
      safe[key] = val;
    }
  }
  return JSON.stringify(safe);
}

export async function writeAuditLog(
  env: Env,
  request: Request,
  entry: {
    eventType: string;
    actorType: 'staff' | 'customer' | 'system';
    actorId?: string | null;
    agreementId?: string | null;
    details?: Record<string, unknown>;
  }
): Promise<void> {
  try {
    await env.DB.prepare(
      `INSERT INTO audit_logs (id, event_type, actor_type, actor_id, agreement_id, details_json, ip_hint, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        generateId('aud'),
        String(entry.eventType).slice(0, 64),
        entry.actorType,
        entry.actorId ? String(entry.actorId).slice(0, 80) : null,
        entry.agreementId ? String(entry.agreementId).slice(0, 80) : null,
        sanitizeAuditDetails(entry.details || {}),
        getClientIpHint(request),
        new Date().toISOString()
      )
      .run();
  } catch (err) {
    console.error('audit log write failed:', err);
  }
}

export function getAccessCodeSecret(env: Env): string {
  return (env.ACCESS_CODE_SECRET || '').trim();
}

export async function computeAccessCodeHmac(
  env: Env,
  scopeId: string,
  saltHex: string,
  code: string
): Promise<string | null> {
  const secret = getAccessCodeSecret(env);
  if (!secret) return null;
  return hmacSha256Hex(secret, `${scopeId}:${saltHex}:${code}`);
}

export async function verifyAccessCodeHmac(
  env: Env,
  scopeId: string,
  saltHex: string,
  code: string,
  expectedHmac: string
): Promise<boolean> {
  const secret = getAccessCodeSecret(env);
  if (!secret) return false;
  return verifyHmacSha256Hex(secret, `${scopeId}:${saltHex}:${code}`, expectedHmac);
}

export async function getOrInitAppSettings(env: Env): Promise<AppSettingsRow> {
  const existing = await env.DB.prepare(
    `SELECT * FROM app_settings WHERE id = 'default' LIMIT 1`
  ).first<AppSettingsRow>();

  const envRecovery = (env.RECOVERY_EMAIL || env.STAFF_ADMIN_EMAIL || '').trim().toLowerCase();
  const now = new Date().toISOString();

  if (existing) {
    if (!existing.recovery_email && envRecovery) {
      await env.DB.prepare(
        `UPDATE app_settings SET recovery_email = ?, updated_at = ? WHERE id = 'default'`
      )
        .bind(envRecovery, now)
        .run();
      return { ...existing, recovery_email: envRecovery, updated_at: now };
    }
    return existing;
  }

  const defaultSignHours = Number(env.SIGN_TOKEN_TTL_HOURS);
  const defaultSessionHours = Number(env.SESSION_TTL_HOURS);

  const fresh: AppSettingsRow = {
    id: 'default',
    company_name: 'BIN MOHAMMED LUXURY CAR RENTAL',
    company_name_ar: 'بن محمد لتأجير السيارات',
    company_email: envRecovery || '',
    company_phone: '+968 72420098',
    default_language: 'en',
    recovery_email: envRecovery,
    recovery_email_verified_at: envRecovery ? now : null,
    pending_recovery_email: null,
    pending_recovery_old_verified_at: null,
    session_timeout_hours:
      Number.isFinite(defaultSessionHours) && defaultSessionHours >= 1 && defaultSessionHours <= 720
        ? defaultSessionHours
        : 168,
    default_sign_link_hours:
      Number.isFinite(defaultSignHours) && defaultSignHours >= 1 && defaultSignHours <= 720
        ? defaultSignHours
        : 24,
    customer_code_expiry_hours: 24,
    max_code_attempts: 5,
    password_changed_at: null,
    updated_at: now,
  };

  await env.DB.prepare(
    `INSERT OR IGNORE INTO app_settings (
       id, company_name, company_name_ar, company_email, company_phone,
       default_language, recovery_email, recovery_email_verified_at,
       session_timeout_hours, default_sign_link_hours, customer_code_expiry_hours,
       max_code_attempts, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      fresh.id,
      fresh.company_name,
      fresh.company_name_ar,
      fresh.company_email,
      fresh.company_phone,
      fresh.default_language,
      fresh.recovery_email,
      fresh.recovery_email_verified_at,
      fresh.session_timeout_hours,
      fresh.default_sign_link_hours,
      fresh.customer_code_expiry_hours,
      fresh.max_code_attempts,
      fresh.updated_at
    )
    .run();

  return fresh;
}

export function buildCustomerCookie(
  request: Request,
  rawToken: string,
  maxAgeSeconds: number
): string {
  const secure = isHttpsRequest(request);
  const parts = [
    `${CUSTOMER_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/api/customer',
    'HttpOnly',
    `Max-Age=${Math.floor(Math.max(0, maxAgeSeconds))}`,
  ];
  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

export function clearCustomerCookie(request: Request): string {
  return buildCustomerCookie(request, '', 0);
}

function parseCookies(cookieHeader: string | null): Record<string, string> {
  const map: Record<string, string> = {};
  if (!cookieHeader) return map;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    try {
      map[key] = decodeURIComponent(val);
    } catch {
      map[key] = val;
    }
  }
  return map;
}

export function extractCustomerToken(request: Request): string {
  const auth = request.headers.get('Authorization') || '';
  if (auth.startsWith('Bearer ')) {
    const token = auth.slice(7).trim();
    if (token) return token;
  }
  const cookies = parseCookies(request.headers.get('Cookie'));
  return cookies[CUSTOMER_COOKIE_NAME] || '';
}

export async function createCustomerSession(
  request: Request,
  env: Env,
  accessLinkId: string,
  agreementId: string,
  linkExpiresAtIso: string
): Promise<{ rawToken: string; expiresAt: string; cookie: string }> {
  const rawToken = generateToken(32);
  const tokenHash = await sha256Hex(rawToken);
  const now = Date.now();
  const maxBySession = now + CUSTOMER_SESSION_TTL_HOURS * 3600 * 1000;
  const maxByLink = new Date(linkExpiresAtIso).getTime();
  const expiresMs = Math.min(maxBySession, Math.max(now + 60_000, maxByLink));
  const expiresAt = new Date(expiresMs).toISOString();
  const ua = (request.headers.get('User-Agent') || '').slice(0, 240);

  await env.DB.prepare(
    `INSERT INTO customer_sessions (id, access_link_id, agreement_id, token_hash, expires_at, created_at, user_agent)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      generateId('cses'),
      accessLinkId,
      agreementId,
      tokenHash,
      expiresAt,
      new Date(now).toISOString(),
      ua
    )
    .run();

  return {
    rawToken,
    expiresAt,
    cookie: buildCustomerCookie(request, rawToken, Math.floor((expiresMs - now) / 1000)),
  };
}

export async function requireCustomerSession(
  request: Request,
  env: Env
): Promise<{ ok: true; session: CustomerSessionRow } | { ok: false; response: Response }> {
  const rawToken = extractCustomerToken(request);
  if (!rawToken) {
    return { ok: false, response: jsonResponse({ error: 'Access code verification required.' }, 401) };
  }
  const tokenHash = await sha256Hex(rawToken);
  const nowIso = new Date().toISOString();

  const row = await env.DB.prepare(
    `SELECT cs.*
     FROM customer_sessions cs
     INNER JOIN customer_access_links cal ON cal.id = cs.access_link_id
     WHERE cs.token_hash = ?
       AND cs.revoked_at IS NULL
       AND cs.expires_at > ?
       AND cal.revoked_at IS NULL
       AND cal.status NOT IN ('revoked', 'locked', 'expired')
       AND cal.expires_at > ?
     LIMIT 1`
  )
    .bind(tokenHash, nowIso, nowIso)
    .first<CustomerSessionRow>();

  if (!row) {
    return {
      ok: false,
      response: jsonResponse(
        { error: 'Your access session has expired or been revoked. Please re-verify your code.' },
        401,
        { 'Set-Cookie': clearCustomerCookie(request) }
      ),
    };
  }
  return { ok: true, session: row };
}

export async function revokeCustomerSessionsForAgreement(
  env: Env,
  agreementId: string
): Promise<void> {
  const now = new Date().toISOString();
  await env.DB.prepare(
    `UPDATE customer_sessions SET revoked_at = ? WHERE agreement_id = ? AND revoked_at IS NULL`
  )
    .bind(now, agreementId)
    .run();
}

export async function revokeAllStaffSessions(env: Env, userId?: string): Promise<number> {
  const now = new Date().toISOString();
  const result = userId
    ? await env.DB.prepare(
        `UPDATE staff_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`
      )
        .bind(now, userId)
        .run()
    : await env.DB.prepare(
        `UPDATE staff_sessions SET revoked_at = ? WHERE revoked_at IS NULL`
      )
        .bind(now)
        .run();
  return Number(result.meta?.changes || 0);
}
