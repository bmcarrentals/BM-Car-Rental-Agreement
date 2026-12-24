import { generateId, generateToken, hashPassword, sha256Hex, timingSafeEqual } from './crypto';
import type { Env, SafeStaffUser, StaffUserRow } from './types';

export const SESSION_COOKIE_NAME = 'bm_staff_session';
export const DEFAULT_SESSION_TTL_HOURS = 168; // 7 days
export const DEFAULT_SIGN_TOKEN_TTL_HOURS = 24; // 24 hours

const RATE_LIMIT_MAX_ATTEMPTS = 8;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_BLOCK_MS = 15 * 60 * 1000;

export function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders?: Record<string, string>
): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'private, no-store, no-cache, must-revalidate',
    'Pragma': 'no-cache',
    'Expires': '0',
    'X-Content-Type-Options': 'nosniff',
    'X-Robots-Tag': 'noindex, nofollow',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    ...(extraHeaders || {}),
  });
  return new Response(JSON.stringify(body), { status, headers });
}

export function getInitialAdminPassword(env: Env): string {
  return (env.INITIAL_ADMIN_PASSWORD || env.STAFF_ADMIN_PASSWORD || '').trim();
}

export function getInitialRecoveryEmail(env: Env): string {
  return normalizeEmail(env.RECOVERY_EMAIL || env.STAFF_ADMIN_EMAIL || '');
}

export function getSessionTtlHours(env: Env, overrideHours?: number): number {
  if (typeof overrideHours === 'number' && Number.isFinite(overrideHours) && overrideHours >= 1 && overrideHours <= 720) {
    return overrideHours;
  }
  const parsed = Number(env.SESSION_TTL_HOURS);
  if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 720) return parsed;
  return DEFAULT_SESSION_TTL_HOURS;
}

export function getSignTokenTtlHours(env: Env, overrideHours?: number): number {
  if (typeof overrideHours === 'number' && Number.isFinite(overrideHours) && overrideHours >= 1 && overrideHours <= 720) {
    return overrideHours;
  }
  const parsed = Number(env.SIGN_TOKEN_TTL_HOURS);
  if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 720) return parsed;
  return DEFAULT_SIGN_TOKEN_TTL_HOURS;
}

export function toSafeUser(row: StaffUserRow): SafeStaffUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    isTemporaryPassword: Boolean(row.is_temporary_password),
  };
}

export function normalizeEmail(raw: string): string {
  return String(raw || '').trim().toLowerCase();
}

export function isHttpsRequest(request: Request): boolean {
  const forwardedProto = request.headers.get('X-Forwarded-Proto')?.split(',')[0]?.trim().toLowerCase();
  if (forwardedProto === 'https') return true;
  if (forwardedProto === 'http') return false;
  try {
    return new URL(request.url).protocol === 'https:';
  } catch {
    return true;
  }
}

export function buildSessionCookie(
  request: Request,
  rawToken: string,
  maxAgeSeconds: number
): string {
  const secure = isHttpsRequest(request);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${Math.floor(maxAgeSeconds)}`,
  ];
  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

export function clearSessionCookies(request: Request): string[] {
  const base = `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`;
  if (isHttpsRequest(request)) {
    return [
      `${base}; Secure; SameSite=None; Partitioned`,
      `${base}; Secure; SameSite=None`,
      `${base}; Secure; SameSite=Lax`,
      `${base}; SameSite=Lax`,
    ];
  }
  return [`${base}; SameSite=Lax`];
}

export function clearSessionCookie(request: Request): string {
  return clearSessionCookies(request)[0];
}

export function appendClearSessionCookies(response: Response, request: Request): Response {
  const headers = new Headers(response.headers);
  headers.delete('Set-Cookie');
  for (const cookie of clearSessionCookies(request)) {
    headers.append('Set-Cookie', cookie);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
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

export function extractSessionToken(request: Request): {
  token: string;
  source: 'bearer' | 'cookie' | 'none';
} {
  const authHeader = request.headers.get('Authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return { token, source: 'bearer' };
  }
  const cookies = parseCookies(request.headers.get('Cookie'));
  if (cookies[SESSION_COOKIE_NAME]) {
    return { token: cookies[SESSION_COOKIE_NAME], source: 'cookie' };
  }
  return { token: '', source: 'none' };
}

export function extractAllSessionTokens(request: Request): {
  tokens: string[];
  source: 'bearer' | 'cookie' | 'both' | 'none';
} {
  const tokens: string[] = [];
  let hasBearer = false;
  let hasCookie = false;

  const authHeader = request.headers.get('Authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) {
      hasBearer = true;
      tokens.push(token);
    }
  }
  const cookies = parseCookies(request.headers.get('Cookie'));
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken) {
    hasCookie = true;
    if (!tokens.includes(cookieToken)) {
      tokens.push(cookieToken);
    }
  }
  const source =
    hasBearer && hasCookie ? 'both' : hasBearer ? 'bearer' : hasCookie ? 'cookie' : 'none';
  return { tokens, source };
}

function isOriginAllowed(origin: string, request: Request, env: Env): boolean {
  try {
    const originUrl = new URL(origin);
    const reqUrl = new URL(request.url);
    if (origin === reqUrl.origin) return true;
    if (env.APP_ORIGIN && origin === env.APP_ORIGIN) return true;
    const expectedProto = isHttpsRequest(request) ? 'https:' : 'http:';
    const forwardedHost = request.headers.get('X-Forwarded-Host')?.split(',')[0]?.trim().toLowerCase();
    if (forwardedHost && originUrl.host.toLowerCase() === forwardedHost) {
      return originUrl.protocol === expectedProto;
    }
    const hostHeader = request.headers.get('Host')?.split(',')[0]?.trim().toLowerCase();
    if (hostHeader && originUrl.host.toLowerCase() === hostHeader) {
      return originUrl.protocol === expectedProto;
    }
    return false;
  } catch {
    return false;
  }
}

export function isCsrfValid(request: Request, env: Env): boolean {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;

  const { source } = extractSessionToken(request);
  if (source === 'bearer') return true;

  const requestedWith = request.headers.get('X-Requested-With');
  const origin = request.headers.get('Origin');
  const secFetchSite = request.headers.get('Sec-Fetch-Site')?.trim().toLowerCase();
  const isSameSiteFetch = secFetchSite === 'same-origin' || secFetchSite === 'same-site';

  if (requestedWith === 'BM-Car-Rental') {
    if (!origin || origin === 'null') return true;
    return isOriginAllowed(origin, request, env) || isSameSiteFetch;
  }

  if (isSameSiteFetch && (!origin || origin === 'null' || isOriginAllowed(origin, request, env))) {
    return true;
  }

  if (!origin || origin === 'null') return false;
  return isOriginAllowed(origin, request, env);
}

export async function createStaffSession(
  request: Request,
  env: Env,
  userId: string,
  ttlHoursOverride?: number
): Promise<{ rawToken: string; expiresAt: string; cookie: string }> {
  const ttlHours = getSessionTtlHours(env, ttlHoursOverride);
  const rawToken = generateToken(32);
  const tokenHash = await sha256Hex(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlHours * 3600 * 1000).toISOString();
  const ua = (request.headers.get('User-Agent') || '').slice(0, 240);

  await env.DB.prepare(
    `INSERT INTO staff_sessions (id, user_id, token_hash, expires_at, created_at, user_agent)
     VALUES (?, ?, ?, ?, ?, ?)`
  )
    .bind(generateId('ses'), userId, tokenHash, expiresAt, now.toISOString(), ua)
    .run();

  await env.DB.prepare('DELETE FROM staff_sessions WHERE expires_at <= ? OR revoked_at IS NOT NULL')
    .bind(now.toISOString())
    .run()
    .catch(() => undefined);

  return {
    rawToken,
    expiresAt,
    cookie: buildSessionCookie(request, rawToken, ttlHours * 3600),
  };
}

export async function revokeCurrentSession(request: Request, env: Env): Promise<number> {
  const { tokens } = extractAllSessionTokens(request);
  if (tokens.length === 0) return 0;
  const nowIso = new Date().toISOString();
  let revokedCount = 0;
  for (const token of tokens) {
    const tokenHash = await sha256Hex(token);
    const result = await env.DB.prepare(
      'UPDATE staff_sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL'
    )
      .bind(nowIso, tokenHash)
      .run();
    revokedCount += Number(result.meta?.changes || 0);
  }
  return revokedCount;
}

export async function getAuthenticatedStaff(
  request: Request,
  env: Env
): Promise<SafeStaffUser | null> {
  const { token } = extractSessionToken(request);
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const nowIso = new Date().toISOString();

  const row = await env.DB.prepare(
    `SELECT u.id, u.email, u.name, u.role, u.is_temporary_password
     FROM staff_sessions s
     INNER JOIN staff_users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ?
     LIMIT 1`
  )
    .bind(tokenHash, nowIso)
    .first<{ id: string; email: string; name: string; role: 'admin' | 'staff'; is_temporary_password: number }>();

  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    isTemporaryPassword: Boolean(row.is_temporary_password),
  };
}

export async function requireStaff(
  request: Request,
  env: Env
): Promise<{ ok: true; user: SafeStaffUser } | { ok: false; response: Response }> {
  const user = await getAuthenticatedStaff(request, env);
  if (!user) {
    return {
      ok: false,
      response: jsonResponse({ error: 'Authentication required' }, 401),
    };
  }
  if (!isCsrfValid(request, env)) {
    return {
      ok: false,
      response: jsonResponse({ error: 'Invalid request origin' }, 403),
    };
  }
  return { ok: true, user };
}

export async function getPrimaryAdminUser(env: Env): Promise<StaffUserRow | null> {
  return await env.DB.prepare(
    `SELECT * FROM staff_users ORDER BY CASE WHEN role = 'admin' THEN 0 ELSE 1 END, created_at ASC LIMIT 1`
  ).first<StaffUserRow>();
}

export async function countStaffUsers(env: Env): Promise<number> {
  const row = await env.DB.prepare('SELECT COUNT(*) as total FROM staff_users').first<{
    total: number;
  }>();
  return Number(row?.total || 0);
}

export function hasEnvBootstrapAdmin(env: Env): boolean {
  return getInitialAdminPassword(env).length >= 8;
}

/**
 * Provisions the initial admin row from INITIAL_ADMIN_PASSWORD (and optional RECOVERY_EMAIL)
 * on first login when no staff user exists in D1 yet. Marks is_temporary_password = 1 so the
 * owner is prompted to change it to a strong password.
 */
export async function ensureInitialAdminFromEnv(
  env: Env,
  submittedPassword: string
): Promise<StaffUserRow | null> {
  const initialPassword = getInitialAdminPassword(env);
  if (!initialPassword || initialPassword.length < 8) return null;
  if (!timingSafeEqual(submittedPassword, initialPassword)) return null;

  const existingCount = await countStaffUsers(env);
  if (existingCount > 0) return null;

  const recoveryEmail = getInitialRecoveryEmail(env) || 'owner@bmrental.local';
  const hashed = await hashPassword(initialPassword);
  const id = generateId('usr');
  const now = new Date().toISOString();

  await env.DB.prepare(
    `INSERT INTO staff_users (id, email, name, role, password_hash, password_salt, iterations, is_temporary_password, created_at, updated_at, last_login_at)
     SELECT ?, ?, ?, 'admin', ?, ?, ?, 1, ?, ?, ?
     WHERE NOT EXISTS (SELECT 1 FROM staff_users)`
  )
    .bind(
      id,
      recoveryEmail,
      'BM Rental Owner',
      hashed.hashHex,
      hashed.saltHex,
      hashed.iterations,
      now,
      now,
      now
    )
    .run();

  return await getPrimaryAdminUser(env);
}

function getClientBucket(request: Request, scope: string): string {
  const ip =
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    'unknown';
  return `${scope}:${ip.slice(0, 64)}`;
}

export async function checkRateLimit(
  request: Request,
  env: Env,
  scope: string
): Promise<{ allowed: boolean; retryAfterSec?: number }> {
  const bucket = getClientBucket(request, scope);
  const now = Date.now();
  const row = await env.DB.prepare(
    'SELECT attempts, window_start, blocked_until FROM auth_rate_limits WHERE bucket = ? LIMIT 1'
  )
    .bind(bucket)
    .first<{ attempts: number; window_start: string; blocked_until: string | null }>();

  if (!row) return { allowed: true };
  if (row.blocked_until) {
    const blockedMs = new Date(row.blocked_until).getTime();
    if (blockedMs > now) {
      return { allowed: false, retryAfterSec: Math.ceil((blockedMs - now) / 1000) };
    }
  }
  return { allowed: true };
}

export async function recordFailedAttempt(
  request: Request,
  env: Env,
  scope: string
): Promise<void> {
  const bucket = getClientBucket(request, scope);
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const row = await env.DB.prepare(
    'SELECT attempts, window_start FROM auth_rate_limits WHERE bucket = ? LIMIT 1'
  )
    .bind(bucket)
    .first<{ attempts: number; window_start: string }>();

  if (!row || now - new Date(row.window_start).getTime() > RATE_LIMIT_WINDOW_MS) {
    await env.DB.prepare(
      `INSERT OR REPLACE INTO auth_rate_limits (bucket, attempts, window_start, blocked_until)
       VALUES (?, 1, ?, NULL)`
    )
      .bind(bucket, nowIso)
      .run();
    return;
  }

  const nextAttempts = row.attempts + 1;
  const blockedUntil =
    nextAttempts >= RATE_LIMIT_MAX_ATTEMPTS
      ? new Date(now + RATE_LIMIT_BLOCK_MS).toISOString()
      : null;

  await env.DB.prepare(
    'UPDATE auth_rate_limits SET attempts = ?, blocked_until = ? WHERE bucket = ?'
  )
    .bind(nextAttempts, blockedUntil, bucket)
    .run();
}

export async function clearRateLimit(
  request: Request,
  env: Env,
  scope: string
): Promise<void> {
  const bucket = getClientBucket(request, scope);
  await env.DB.prepare('DELETE FROM auth_rate_limits WHERE bucket = ?').bind(bucket).run();
}
