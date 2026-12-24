import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(__dirname, 'data');
const ASSETS_DIR = path.join(DATA_DIR, 'r2');
const DB_FILE = path.join(DATA_DIR, 'store.json');
const LOCAL_KEY_FILE = path.join(DATA_DIR, 'hmac.key');

const SESSION_COOKIE_NAME = 'bm_staff_session';
const CUSTOMER_COOKIE_NAME = 'bm_customer_session';
const CUSTOMER_SESSION_TTL_HOURS = 2;
const PBKDF2_ITERATIONS = 100_000;
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const LOCK_DURATION_MS = 30 * 60 * 1000;
const RATE_LIMIT_MAX_ATTEMPTS = 8;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_BLOCK_MS = 15 * 60 * 1000;

interface StaffUser {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'staff';
  passwordHash: string;
  passwordSalt: string;
  iterations: number;
  isTemporaryPassword: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
}

interface StaffSession {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
  revokedAt?: string | null;
  createdAt: string;
  userAgent: string;
}

interface AppSettings {
  companyName: string;
  companyNameAr: string;
  companyEmail: string;
  companyPhone: string;
  defaultLanguage: 'en' | 'ar';
  recoveryEmail: string;
  recoveryEmailVerifiedAt: string | null;
  pendingRecoveryEmail: string | null;
  pendingRecoveryOldVerifiedAt: string | null;
  sessionTimeoutHours: number;
  defaultSignLinkHours: number;
  customerCodeExpiryHours: number;
  maxCodeAttempts: number;
  passwordChangedAt: string | null;
  updatedAt: string;
}

interface EmailVerification {
  id: string;
  userId: string;
  purpose: 'password_change' | 'recovery_email_old' | 'recovery_email_new';
  targetEmail: string;
  codeHmac: string;
  codeSalt: string;
  payloadJson: string | null;
  attempts: number;
  maxAttempts: number;
  expiresAt: string;
  usedAt?: string | null;
  invalidatedAt?: string | null;
  createdAt: string;
}

interface PasswordResetToken {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
  usedAt?: string | null;
  invalidatedAt?: string | null;
  createdAt: string;
}

interface CustomerAccessLink {
  id: string;
  agreementId: string;
  tokenHash: string;
  codeHmac: string;
  codeSalt: string;
  status: 'active' | 'expired' | 'revoked' | 'locked' | 'signed';
  revisionNo: number;
  maxAttempts: number;
  failedAttempts: number;
  lockedUntil?: string | null;
  expiresAt: string;
  codeExpiresAt: string;
  revokedAt?: string | null;
  signedAt?: string | null;
  createdBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

interface CustomerSession {
  id: string;
  accessLinkId: string;
  agreementId: string;
  tokenHash: string;
  expiresAt: string;
  revokedAt?: string | null;
  createdAt: string;
  userAgent: string;
}

interface AssetRecord {
  id: string;
  agreementId: string;
  kind: 'hirer_signature' | 'handover_signature' | 'receipt_signature' | 'doc_image' | 'pdf';
  label: string;
  relPath: string;
  contentType: string;
  byteSize: number;
  originalName: string;
  createdAt: string;
}

interface StoredAgreement {
  id: string;
  agreementNumber: string;
  status: 'draft' | 'awaiting_signature' | 'signed' | 'returned';
  createdAt: string;
  updatedAt: string;
  signedAt?: string;
  createdBy?: string | null;
  data: Record<string, unknown>;
}

interface AuditLogRecord {
  id: string;
  eventType: string;
  actorType: 'staff' | 'customer' | 'system';
  actorId: string | null;
  agreementId: string | null;
  details: Record<string, unknown>;
  ipHint: string;
  createdAt: string;
}

interface LocalStore {
  users: StaffUser[];
  sessions: StaffSession[];
  settings: AppSettings;
  emailVerifications: EmailVerification[];
  passwordResets: PasswordResetToken[];
  customerLinks: CustomerAccessLink[];
  customerSessions: CustomerSession[];
  agreements: StoredAgreement[];
  assets: AssetRecord[];
  fleetVehicles: Array<{
    id: string;
    name: string;
    plate_code: string;
    plate_number: string;
    plate_key: string;
    colour: string;
    vehicle_class: 'salon' | '4wd';
    daily_rate_omr: string;
    weekly_rate_omr: string;
    monthly_rate_omr: string;
    is_active: number;
    archived_at: string | null;
    created_by: string | null;
    created_at: string;
    updated_at: string;
  }>;
  auditLogs: AuditLogRecord[];
}

const rateLimits = new Map<string, { attempts: number; windowStart: number; blockedUntil: number }>();

const ALLOWED_IMAGE_MIMES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};
const ALLOWED_ASSET_MIMES: Record<string, string> = {
  ...ALLOWED_IMAGE_MIMES,
  'application/pdf': 'pdf',
};
const ALLOWED_STATUSES = new Set(['draft', 'awaiting_signature', 'signed', 'returned']);
const FORBIDDEN_KEYS = new Set([
  '__proto__',
  'constructor',
  'prototype',
  'signToken',
  'signTokenHash',
  'sign_token_hash',
  'accessCode',
  'code_hmac',
]);
const BLOCKED_AUDIT_KEYS = /pass|secret|token|code|hmac|salt|cookie|auth|api[_-]?key/i;

function getInitialAdminPassword(): string {
  return (process.env.INITIAL_ADMIN_PASSWORD || process.env.STAFF_ADMIN_PASSWORD || '').trim();
}

function getInitialRecoveryEmail(): string {
  return (process.env.RECOVERY_EMAIL || process.env.STAFF_ADMIN_EMAIL || '').trim().toLowerCase();
}

function getAccessCodeSecret(): string {
  const envSecret = (process.env.ACCESS_CODE_SECRET || '').trim();
  if (envSecret) return envSecret;
  // For local preview only: persist a randomly generated secret inside gitignored data/
  ensureDir();
  if (fs.existsSync(LOCAL_KEY_FILE)) {
    return fs.readFileSync(LOCAL_KEY_FILE, 'utf8').trim();
  }
  const generated = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(LOCAL_KEY_FILE, generated, { mode: 0o600 });
  return generated;
}

function ensureDir(): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(ASSETS_DIR)) fs.mkdirSync(ASSETS_DIR, { recursive: true });
}

function defaultSettings(): AppSettings {
  const now = new Date().toISOString();
  const rec = getInitialRecoveryEmail();
  return {
    companyName: 'BIN MOHAMMED LUXURY CAR RENTAL',
    companyNameAr: 'بن محمد لتأجير السيارات',
    companyEmail: rec || '',
    companyPhone: '+968 72420098',
    defaultLanguage: 'en',
    recoveryEmail: rec,
    recoveryEmailVerifiedAt: rec ? now : null,
    pendingRecoveryEmail: null,
    pendingRecoveryOldVerifiedAt: null,
    sessionTimeoutHours: Number(process.env.SESSION_TTL_HOURS || 168),
    defaultSignLinkHours: Number(process.env.SIGN_TOKEN_TTL_HOURS || 24),
    customerCodeExpiryHours: 24,
    maxCodeAttempts: 5,
    passwordChangedAt: null,
    updatedAt: now,
  };
}

function ensureStore(): void {
  ensureDir();
  if (!fs.existsSync(DB_FILE)) {
    const empty: LocalStore = {
      users: [],
      sessions: [],
      settings: defaultSettings(),
      emailVerifications: [],
      passwordResets: [],
      customerLinks: [],
      customerSessions: [],
      agreements: [],
      assets: [],
      fleetVehicles: [],
      auditLogs: [],
    };
    fs.writeFileSync(DB_FILE, JSON.stringify(empty, null, 2), 'utf8');
  }
}

function readStore(): LocalStore {
  ensureStore();
  try {
    const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) as Partial<LocalStore>;
    const settings = { ...defaultSettings(), ...(parsed.settings || {}) };
    if (!settings.recoveryEmail && getInitialRecoveryEmail()) {
      settings.recoveryEmail = getInitialRecoveryEmail();
    }
    return {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      settings,
      emailVerifications: Array.isArray(parsed.emailVerifications) ? parsed.emailVerifications : [],
      passwordResets: Array.isArray(parsed.passwordResets) ? parsed.passwordResets : [],
      customerLinks: Array.isArray(parsed.customerLinks) ? parsed.customerLinks : [],
      customerSessions: Array.isArray(parsed.customerSessions) ? parsed.customerSessions : [],
      agreements: Array.isArray(parsed.agreements) ? parsed.agreements : [],
      assets: Array.isArray(parsed.assets) ? parsed.assets : [],
      fleetVehicles: Array.isArray(parsed.fleetVehicles) ? parsed.fleetVehicles : [],
      auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
    };
  } catch {
    return {
      users: [],
      sessions: [],
      settings: defaultSettings(),
      emailVerifications: [],
      passwordResets: [],
      customerLinks: [],
      customerSessions: [],
      agreements: [],
      assets: [],
      fleetVehicles: [],
      auditLogs: [],
    };
  }
}

function writeStore(store: LocalStore): void {
  ensureStore();
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
}

function sanitizeId(raw: string): string {
  return String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
}

function sanitizeFilename(raw: string, fallback: string): string {
  return String(raw || '').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || fallback;
}

function normalizeEmail(raw: string): string {
  return String(raw || '').trim().toLowerCase();
}

function generateToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

function generateNumericCode(digits: 4 | 6 = 4): string {
  const max = digits === 6 ? 1_000_000 : 10_000;
  return String(crypto.randomInt(0, max)).padStart(digits, '0');
}

function generateId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(10).toString('hex')}`;
}

function sha256Hex(val: string): string {
  return crypto.createHash('sha256').update(val).digest('hex');
}

function hmacHex(message: string): string {
  return crypto.createHmac('sha256', getAccessCodeSecret()).update(message).digest('hex');
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) {
    const pad = Buffer.alloc(Math.max(ab.length, bb.length));
    ab.copy(pad);
    crypto.timingSafeEqual(pad, Buffer.alloc(pad.length));
    return false;
  }
  return crypto.timingSafeEqual(ab, bb);
}

function hashPassword(password: string, saltHex?: string, iterations = PBKDF2_ITERATIONS) {
  const safeIter = Math.min(Math.max(iterations, 50_000), 100_000);
  const salt = saltHex ? Buffer.from(saltHex, 'hex') : crypto.randomBytes(16);
  const hash = crypto.pbkdf2Sync(password, salt, safeIter, 32, 'sha256');
  return { hashHex: hash.toString('hex'), saltHex: salt.toString('hex'), iterations: safeIter };
}

function verifyPassword(password: string, user: StaffUser): boolean {
  if (!password || !user.passwordHash || !user.passwordSalt) return false;
  const derived = hashPassword(password, user.passwordSalt, user.iterations);
  return safeEqual(derived.hashHex, user.passwordHash);
}

function validateStrongPassword(password: string): string | null {
  if (password.length < 10) return 'Password must be at least 10 characters long.';
  if (password.length > 128) return 'Password must be 128 characters or fewer.';
  if (!/[a-z]/.test(password)) return 'Password must include a lowercase letter.';
  if (!/[A-Z]/.test(password)) return 'Password must include an uppercase letter.';
  if (!/[0-9]/.test(password)) return 'Password must include a number.';
  if (!/[^a-zA-Z0-9]/.test(password)) return 'Password must include a special character (e.g. !@#$%).';
  return null;
}

function resolveEmailConfig() {
  const fromEmail = (process.env.EMAIL_FROM || '').trim();
  const fromName = (process.env.EMAIL_FROM_NAME || 'BM Car Rental').trim();
  const providerPref = (process.env.EMAIL_PROVIDER || '').trim().toLowerCase();
  const brevoKey = (process.env.BREVO_API_KEY || (providerPref === 'brevo' ? process.env.EMAIL_API_KEY : '') || '').trim();
  const resendKey = (process.env.RESEND_API_KEY || (providerPref === 'resend' ? process.env.EMAIL_API_KEY : '') || '').trim();
  if (!fromEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fromEmail)) return null;
  if (providerPref === 'resend' && resendKey) return { provider: 'resend' as const, apiKey: resendKey, fromEmail, fromName };
  if (brevoKey) return { provider: 'brevo' as const, apiKey: brevoKey, fromEmail, fromName };
  if (resendKey) return { provider: 'resend' as const, apiKey: resendKey, fromEmail, fromName };
  return null;
}

async function sendEmail(opts: { to: string; subject: string; html: string; text: string }) {
  const cfg = resolveEmailConfig();
  if (!cfg) {
    return {
      ok: false,
      error:
        'Email delivery is not configured on the server. Set EMAIL_FROM and BREVO_API_KEY (or RESEND_API_KEY) to send verification emails.',
    };
  }
  try {
    if (cfg.provider === 'brevo') {
      const r = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { accept: 'application/json', 'api-key': cfg.apiKey, 'content-type': 'application/json' },
        body: JSON.stringify({
          sender: { name: cfg.fromName, email: cfg.fromEmail },
          to: [{ email: opts.to }],
          subject: opts.subject,
          htmlContent: opts.html,
          textContent: opts.text,
        }),
      });
      return r.ok ? { ok: true } : { ok: false, error: 'Email provider rejected the request.' };
    }
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: `${cfg.fromName} <${cfg.fromEmail}>`, to: [opts.to], subject: opts.subject, html: opts.html, text: opts.text }),
    });
    return r.ok ? { ok: true } : { ok: false, error: 'Email provider rejected the request.' };
  } catch {
    return { ok: false, error: 'Email service unreachable.' };
  }
}

function getIpHint(req: Request): string {
  const raw = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  if (!raw) return '';
  if (raw.includes('.')) {
    const p = raw.split('.');
    return p.length === 4 ? `${p[0]}.${p[1]}.${p[2]}.x` : 'ipv4';
  }
  return `${raw.split(':').slice(0, 3).join(':')}:*`;
}

function logAudit(
  store: LocalStore,
  req: Request,
  entry: {
    eventType: string;
    actorType: 'staff' | 'customer' | 'system';
    actorId?: string | null;
    agreementId?: string | null;
    details?: Record<string, unknown>;
  }
) {
  const details: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(entry.details || {})) {
    if (BLOCKED_AUDIT_KEYS.test(k)) continue;
    details[k] = typeof v === 'string' ? v.slice(0, 200) : v;
  }
  store.auditLogs.unshift({
    id: generateId('aud'),
    eventType: entry.eventType,
    actorType: entry.actorType,
    actorId: entry.actorId || null,
    agreementId: entry.agreementId || null,
    details,
    ipHint: getIpHint(req),
    createdAt: new Date().toISOString(),
  });
  if (store.auditLogs.length > 500) store.auditLogs.length = 500;
}

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

function isSecureRequest(req: Request): boolean {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || '')
    .split(',')[0]
    ?.trim()
    .toLowerCase();
  return proto === 'https';
}

function setCookie(req: Request, res: Response, name: string, val: string, pathStr: string, maxAge: number) {
  const parts = [`${name}=${encodeURIComponent(val)}`, `Path=${pathStr}`, 'HttpOnly', `Max-Age=${Math.floor(Math.max(0, maxAge))}`];
  if (isSecureRequest(req)) parts.push('Secure', 'SameSite=None', 'Partitioned');
  else parts.push('SameSite=Lax');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearCookie(req: Request, res: Response, name: string, pathStr: string) {
  const base = `${name}=; Path=${pathStr}; HttpOnly; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`;
  if (isSecureRequest(req)) {
    res.setHeader('Set-Cookie', [
      `${base}; Secure; SameSite=None; Partitioned`,
      `${base}; Secure; SameSite=None`,
      `${base}; Secure; SameSite=Lax`,
      `${base}; SameSite=Lax`,
    ]);
  } else {
    res.setHeader('Set-Cookie', `${base}; SameSite=Lax`);
  }
}

function extractStaffToken(req: Request): { token: string; source: 'bearer' | 'cookie' | 'none' } {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) {
    const t = auth.slice(7).trim();
    if (t) return { token: t, source: 'bearer' };
  }
  const c = parseCookies(req.headers.cookie);
  return c[SESSION_COOKIE_NAME] ? { token: c[SESSION_COOKIE_NAME], source: 'cookie' } : { token: '', source: 'none' };
}

function extractAllStaffTokens(req: Request): string[] {
  const tokens: string[] = [];
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) {
    const t = auth.slice(7).trim();
    if (t) tokens.push(t);
  }
  const cookieToken = parseCookies(req.headers.cookie)[SESSION_COOKIE_NAME];
  if (cookieToken && !tokens.includes(cookieToken)) {
    tokens.push(cookieToken);
  }
  return tokens;
}

function extractCustomerToken(req: Request): string {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) {
    const t = auth.slice(7).trim();
    if (t) return t;
  }
  return parseCookies(req.headers.cookie)[CUSTOMER_COOKIE_NAME] || '';
}

function isOriginAllowed(origin: string, req: Request): boolean {
  try {
    const originUrl = new URL(origin);
    const originHost = originUrl.host.toLowerCase();
    const expectedProto = isSecureRequest(req) ? 'https:' : 'http:';
    const appOrigin = String(process.env.APP_ORIGIN || '').trim();
    if (appOrigin && origin === appOrigin) return true;
    const forwardedHost = String(req.headers['x-forwarded-host'] || '')
      .split(',')[0]
      ?.trim()
      .toLowerCase();
    if (forwardedHost && originHost === forwardedHost) {
      return originUrl.protocol === expectedProto;
    }
    const hostHeader = String(req.headers.host || '')
      .split(',')[0]
      ?.trim()
      .toLowerCase();
    if (hostHeader && originHost === hostHeader) {
      return originUrl.protocol === expectedProto;
    }
    return false;
  } catch {
    return false;
  }
}

function isCsrfValid(req: Request): boolean {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase())) return true;
  if (extractStaffToken(req).source === 'bearer') return true;
  const xrw = req.headers['x-requested-with'];
  const origin = String(req.headers.origin || '');
  const secFetchSite = String(req.headers['sec-fetch-site'] || '').trim().toLowerCase();
  const isSameSiteFetch = secFetchSite === 'same-origin' || secFetchSite === 'same-site';

  if (xrw === 'BM-Car-Rental') {
    if (!origin || origin === 'null') return true;
    return isOriginAllowed(origin, req) || isSameSiteFetch;
  }
  if (isSameSiteFetch && (!origin || origin === 'null' || isOriginAllowed(origin, req))) {
    return true;
  }
  if (!origin || origin === 'null') return false;
  return isOriginAllowed(origin, req);
}

function getAuthenticatedStaff(req: Request) {
  const { token } = extractStaffToken(req);
  if (!token) return null;
  const hash = sha256Hex(token);
  const store = readStore();
  const s = store.sessions.find((x) => x.tokenHash === hash && !x.revokedAt && new Date(x.expiresAt).getTime() > Date.now());
  if (!s) return null;
  const u = store.users.find((x) => x.id === s.userId);
  if (!u) return null;
  return { id: u.id, email: u.email, name: u.name, role: u.role, isTemporaryPassword: Boolean(u.isTemporaryPassword) };
}

function requireStaff(req: Request, res: Response, next: NextFunction) {
  const user = getAuthenticatedStaff(req);
  if (!user) { res.status(401).json({ error: 'Authentication required' }); return; }
  if (!isCsrfValid(req)) { res.status(403).json({ error: 'Invalid request origin' }); return; }
  (req as Request & { staffUser?: typeof user }).staffUser = user;
  next();
}

function getCustomerSession(store: LocalStore, req: Request) {
  const token = extractCustomerToken(req);
  if (!token) return null;
  const hash = sha256Hex(token);
  const now = Date.now();
  const sess = store.customerSessions.find((s) => s.tokenHash === hash && !s.revokedAt && new Date(s.expiresAt).getTime() > now);
  if (!sess) return null;
  const link = store.customerLinks.find((l) => l.id === sess.accessLinkId);
  if (!link || link.revokedAt || new Date(link.expiresAt).getTime() <= now) return null;
  const eff = computeLinkStatus(link);
  if (eff === 'revoked' || eff === 'locked' || eff === 'expired') return null;
  return { sess, link };
}

function computeLinkStatus(link: CustomerAccessLink | null): 'none' | 'active' | 'expired' | 'revoked' | 'locked' | 'signed' {
  if (!link) return 'none';
  if (link.status === 'signed' || link.signedAt) return 'signed';
  if (link.status === 'revoked' || link.revokedAt) return 'revoked';
  const now = Date.now();
  if (link.lockedUntil && new Date(link.lockedUntil).getTime() > now) return 'locked';
  if (new Date(link.expiresAt).getTime() <= now) return 'expired';
  return 'active';
}

function checkRate(req: Request, scope: string) {
  const e = rateLimits.get(`${scope}:${getIpHint(req)}`);
  if (e && e.blockedUntil > Date.now()) {
    return { allowed: false, retryAfterSec: Math.ceil((e.blockedUntil - Date.now()) / 1000) };
  }
  return { allowed: true };
}
function recordFail(req: Request, scope: string) {
  const key = `${scope}:${getIpHint(req)}`;
  const now = Date.now();
  const e = rateLimits.get(key);
  if (!e || now - e.windowStart > RATE_LIMIT_WINDOW_MS) {
    rateLimits.set(key, { attempts: 1, windowStart: now, blockedUntil: 0 });
    return;
  }
  const attempts = e.attempts + 1;
  rateLimits.set(key, { attempts, windowStart: e.windowStart, blockedUntil: attempts >= RATE_LIMIT_MAX_ATTEMPTS ? now + RATE_LIMIT_BLOCK_MS : 0 });
}
function clearRate(req: Request, scope: string) {
  rateLimits.delete(`${scope}:${getIpHint(req)}`);
}

function cleanPayload(raw: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!FORBIDDEN_KEYS.has(k)) out[k] = v;
  }
  return out;
}

function parseDataUrl(dataUrl: string, allowPdf = false) {
  const m = dataUrl.match(/^data:([a-zA-Z0-9.+/-]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!m) return { ok: false as const, error: 'Unsupported data URL encoding' };
  const contentType = m[1].toLowerCase();
  const ext = (allowPdf ? ALLOWED_ASSET_MIMES : ALLOWED_IMAGE_MIMES)[contentType];
  if (!ext) return { ok: false as const, error: `Unsupported file type: ${contentType}` };
  const buf = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
  if (buf.length === 0 || buf.length > MAX_UPLOAD_BYTES) return { ok: false as const, error: 'File exceeds 5 MB limit' };
  return { ok: true as const, buffer: buf, contentType, extension: ext };
}

function removeAssetFile(relPath: string) {
  const abs = path.resolve(ASSETS_DIR, relPath);
  if (abs.startsWith(ASSETS_DIR + path.sep) && fs.existsSync(abs)) fs.unlinkSync(abs);
}

function storeDataUrlAsset(store: LocalStore, agreementId: string, kind: AssetRecord['kind'], dataUrl: string, label: string, origName: string, allowPdf = false) {
  const parsed = parseDataUrl(dataUrl, allowPdf);
  if (!parsed.ok) return { error: parsed.error };
  const assetId = generateId('ast');
  const folder = kind === 'doc_image' ? 'docs' : kind === 'pdf' ? 'pdfs' : 'signatures';
  const relPath = path.join(folder, sanitizeId(agreementId), `${assetId}.${parsed.extension}`);
  const abs = path.resolve(ASSETS_DIR, relPath);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, parsed.buffer);
  store.assets.push({
    id: assetId,
    agreementId,
    kind,
    label,
    relPath,
    contentType: parsed.contentType,
    byteSize: parsed.buffer.length,
    originalName: sanitizeFilename(origName, `${kind}.${parsed.extension}`),
    createdAt: new Date().toISOString(),
  });
  return {
    assetId,
    url: `/api/agreements/${encodeURIComponent(agreementId)}/assets/${encodeURIComponent(assetId)}`,
    contentType: parsed.contentType,
    sizeBytes: parsed.buffer.length,
  };
}

function deleteSignatureKind(store: LocalStore, agreementId: string, kind: AssetRecord['kind']) {
  for (const a of store.assets.filter((x) => x.agreementId === agreementId && x.kind === kind)) removeAssetFile(a.relPath);
  store.assets = store.assets.filter((x) => !(x.agreementId === agreementId && x.kind === kind));
}

function offloadBinaryFields(store: LocalStore, agreementId: string, payload: Record<string, unknown>) {
  const data = { ...payload };
  const sigs: Array<[string, AssetRecord['kind']]> = [
    ['hirerSignature', 'hirer_signature'],
    ['inChargeHandoverSignature', 'handover_signature'],
    ['inChargeReceiptSignature', 'receipt_signature'],
  ];
  for (const [field, kind] of sigs) {
    const val = data[field];
    if (typeof val !== 'string') continue;
    if (val.startsWith('data:image/')) {
      deleteSignatureKind(store, agreementId, kind);
      const s = storeDataUrlAsset(store, agreementId, kind, val, kind, `${kind}.png`);
      if (s.error) return { error: s.error };
      data[field] = s.url;
    } else if (val === '') {
      deleteSignatureKind(store, agreementId, kind);
    } else if (!val.startsWith(`/api/agreements/${encodeURIComponent(agreementId)}/assets/`)) {
      data[field] = '';
    }
  }

  if (Array.isArray(data.docImages)) {
    const ALLOWED_CIVIL_ID_LABELS = new Set(['id_front', 'id_back']);
    const existingDocAssets = store.assets.filter(
      (a) => a.agreementId === agreementId && a.kind === 'doc_image'
    );
    const existingIds = new Set(existingDocAssets.map((a) => a.id));
    const assetPrefix = `/api/agreements/${encodeURIComponent(agreementId)}/assets/`;
    const bySlot = new Map<string, Record<string, unknown>>();

    for (const rawDoc of data.docImages) {
      if (!rawDoc || typeof rawDoc !== 'object' || Array.isArray(rawDoc)) continue;
      const doc = rawDoc as Record<string, unknown>;
      const dataUrl = typeof doc.dataUrl === 'string' ? doc.dataUrl : '';
      const label = typeof doc.label === 'string' ? doc.label.trim() : '';
      const fallbackName = label === 'id_back' ? 'civil-id-back.jpg' : 'civil-id-front.jpg';
      const name = typeof doc.name === 'string' && doc.name.trim() ? doc.name : fallbackName;

      if (dataUrl.startsWith('data:')) {
        if (!ALLOWED_CIVIL_ID_LABELS.has(label)) {
          return { error: 'Only Civil ID front and back image uploads are allowed.' };
        }
        const saved = storeDataUrlAsset(store, agreementId, 'doc_image', dataUrl, label, name, false);
        if ('error' in saved) return { error: saved.error };
        bySlot.set(label, {
          id: saved.assetId,
          label,
          dataUrl: saved.url,
          name: sanitizeFilename(name, fallbackName),
          addedAt: typeof doc.addedAt === 'string' ? doc.addedAt : new Date().toISOString(),
          sizeBytes: saved.sizeBytes,
          contentType: saved.contentType,
        });
      } else if (dataUrl.startsWith(assetPrefix)) {
        const match = dataUrl.match(/\/assets\/([^/?#]+)$/);
        const parsedAssetId = match ? decodeURIComponent(match[1]) : '';
        if (!parsedAssetId || !existingIds.has(parsedAssetId)) continue;
        if (!ALLOWED_CIVIL_ID_LABELS.has(label)) continue;
        bySlot.set(label, {
          id: parsedAssetId,
          label,
          dataUrl: `${assetPrefix}${encodeURIComponent(parsedAssetId)}`,
          name: sanitizeFilename(name, fallbackName),
          addedAt: typeof doc.addedAt === 'string' ? doc.addedAt : new Date().toISOString(),
          ...(typeof doc.sizeBytes === 'number' && doc.sizeBytes > 0
            ? { sizeBytes: doc.sizeBytes }
            : {}),
          ...(typeof doc.contentType === 'string' && doc.contentType.startsWith('image/')
            ? { contentType: doc.contentType }
            : {}),
        });
      }
    }

    const nextDocs = Array.from(bySlot.values());
    const keptIds = new Set(nextDocs.map((d) => String(d.id || '')));
    for (const old of existingDocAssets) {
      if (!keptIds.has(old.id)) removeAssetFile(old.relPath);
    }
    store.assets = store.assets.filter(
      (a) => !(a.agreementId === agreementId && a.kind === 'doc_image' && !keptIds.has(a.id))
    );
    data.docImages = nextDocs;
  }

  return { data };
}

function getLatestLink(store: LocalStore, agreementId: string): CustomerAccessLink | null {
  return store.customerLinks
    .filter((l) => l.agreementId === agreementId)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0] || null;
}

function hydrateAgreement(store: LocalStore, a: StoredAgreement): Record<string, unknown> {
  const link = getLatestLink(store, a.id);
  const accessStatus = computeLinkStatus(link);
  return {
    ...cleanPayload(a.data),
    id: a.id,
    agreementNumber: a.agreementNumber,
    status: a.status,
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
    signedAt: link?.signedAt || a.signedAt || undefined,
    signTokenExpiresAt: link?.expiresAt || null,
    signTokenActive: accessStatus === 'active',
    signTokenUsedAt: link?.signedAt || null,
    accessStatus,
    linkCreatedAt: link?.createdAt || null,
    linkExpiresAt: link?.expiresAt || null,
    revisionNo: link?.revisionNo || 1,
    failedAttempts: link?.failedAttempts || 0,
    maxAttempts: link?.maxAttempts || 5,
    signToken: '',
  };
}

function toCustomerAgreement(store: LocalStore, a: StoredAgreement, link: CustomerAccessLink): Record<string, unknown> {
  const full = hydrateAgreement(store, a);
  const rewrite = (u: unknown) => {
    if (typeof u !== 'string' || !u) return '';
    const m = u.match(/\/api\/agreements\/[^/]+\/assets\/([^/?#]+)$/);
    return m ? `/api/customer/assets/${encodeURIComponent(decodeURIComponent(m[1]))}` : '';
  };
  const uploadedIdSides = Array.isArray(full.docImages)
    ? Array.from(
        new Set(
          full.docImages
            .map((d) => (d && typeof d === 'object' ? String((d as Record<string, unknown>).label || '').trim() : ''))
            .filter((l): l is 'id_front' | 'id_back' => l === 'id_front' || l === 'id_back')
        )
      )
    : [];
  return {
    ...full,
    hirerSignature: rewrite(full.hirerSignature),
    inChargeHandoverSignature: rewrite(full.inChargeHandoverSignature),
    inChargeReceiptSignature: rewrite(full.inChargeReceiptSignature),
    docImages: [],
    uploadedIdSides,
    signToken: '',
  };
}

function serializeSettings(s: AppSettings) {
  return {
    ...s,
    pendingRecoveryOldVerified: Boolean(s.pendingRecoveryOldVerifiedAt),
    emailConfigured: Boolean(resolveEmailConfig()),
  };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '15mb' }));

  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.get('/api/health', (_req, res) => res.json({ ok: true, storage: 'local-parity' }));

  app.get('/api/auth/status', (req, res) => {
    const store = readStore();
    const user = getAuthenticatedStaff(req);
    const hasBootstrap = getInitialAdminPassword().length >= 8;
    if (!user && extractAllStaffTokens(req).length > 0) {
      clearCookie(req, res, SESSION_COOKIE_NAME, '/');
    }
    res.json({
      authenticated: Boolean(user),
      setupRequired: false,
      passwordNotConfigured: store.users.length === 0 && !hasBootstrap,
      emailConfigured: Boolean(resolveEmailConfig()),
      user: user || null,
      company: {
        name: store.settings.companyName,
        nameAr: store.settings.companyNameAr,
        phone: store.settings.companyPhone,
        defaultLanguage: store.settings.defaultLanguage,
      },
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const rate = checkRate(req, 'staff_login');
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec || 900));
      res.status(429).json({ error: 'Too many failed login attempts. Please try again later.' });
      return;
    }
    const email = normalizeEmail(String(req.body?.email || ''));
    const password = String(req.body?.password || '');
    if (!password) { res.status(400).json({ error: 'Password is required.' }); return; }

    const store = readStore();
    let user = email ? store.users.find((u) => u.email === email) : store.users[0];
    let valid = user ? verifyPassword(password, user) : false;

    if (!user) {
      const initPass = getInitialAdminPassword();
      if (!initPass || initPass.length < 8) {
        res.status(503).json({
          error: 'Initial admin password is not configured. Set INITIAL_ADMIN_PASSWORD in server environment variables.',
        });
        return;
      }
      if (safeEqual(password, initPass)) {
        const now = new Date().toISOString();
        const hashed = hashPassword(initPass);
        user = {
          id: generateId('usr'),
          email: getInitialRecoveryEmail() || 'owner@bmrental.local',
          name: 'BM Rental Owner',
          role: 'admin',
          passwordHash: hashed.hashHex,
          passwordSalt: hashed.saltHex,
          iterations: hashed.iterations,
          isTemporaryPassword: true,
          createdAt: now,
          updatedAt: now,
          lastLoginAt: now,
        };
        store.users.push(user);
        valid = true;
      }
    }

    if (!valid || !user) {
      recordFail(req, 'staff_login');
      logAudit(store, req, { eventType: 'staff_login_failed', actorType: 'staff', actorId: user?.id || null });
      writeStore(store);
      res.status(401).json({ error: 'Incorrect password. Please try again.' });
      return;
    }

    clearRate(req, 'staff_login');
    const rawToken = generateToken(32);
    const now = new Date();
    const ttlHours = Math.min(720, Math.max(1, store.settings.sessionTimeoutHours || 168));
    const expiresAt = new Date(now.getTime() + ttlHours * 3600 * 1000).toISOString();
    store.sessions = store.sessions.filter((s) => !s.revokedAt && new Date(s.expiresAt).getTime() > now.getTime());
    store.sessions.push({ id: generateId('ses'), userId: user.id, tokenHash: sha256Hex(rawToken), expiresAt, createdAt: now.toISOString(), userAgent: String(req.headers['user-agent'] || '').slice(0, 240) });
    user.lastLoginAt = now.toISOString();
    logAudit(store, req, { eventType: 'staff_login_success', actorType: 'staff', actorId: user.id, details: { isTemporaryPassword: user.isTemporaryPassword } });
    writeStore(store);

    setCookie(req, res, SESSION_COOKIE_NAME, rawToken, '/', ttlHours * 3600);
    res.json({
      authenticated: true,
      user: { id: user.id, email: user.email, name: user.name, role: user.role, isTemporaryPassword: user.isTemporaryPassword },
      sessionToken: rawToken,
      expiresAt,
    });
  });

  app.post('/api/auth/logout', (req, res) => {
    if (!isCsrfValid(req)) {
      res.status(403).json({ ok: false, error: 'Invalid request origin.' });
      return;
    }
    try {
      const staff = getAuthenticatedStaff(req);
      const store = readStore();
      const tokens = extractAllStaffTokens(req);
      const now = new Date().toISOString();
      let revokedCount = 0;
      if (tokens.length > 0) {
        const hashes = new Set(tokens.map((t) => sha256Hex(t)));
        for (const s of store.sessions) {
          if (hashes.has(s.tokenHash) && !s.revokedAt) {
            s.revokedAt = now;
            revokedCount += 1;
          }
        }
      }
      if (staff) {
        logAudit(store, req, { eventType: 'staff_logout', actorType: 'staff', actorId: staff.id, details: { revokedCount } });
      }
      writeStore(store);
      clearCookie(req, res, SESSION_COOKIE_NAME, '/');
      res.json({ ok: true, signedOut: true, revokedCount });
    } catch (err) {
      console.error('auth logout error:', err);
      res.status(500).json({ ok: false, error: 'Could not complete sign out on the server. Please try again.' });
    }
  });

  app.post('/api/auth/logout-all', (req, res) => {
    const staff = getAuthenticatedStaff(req);
    if (!staff) {
      clearCookie(req, res, SESSION_COOKIE_NAME, '/');
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!isCsrfValid(req)) {
      res.status(403).json({ ok: false, error: 'Invalid request origin.' });
      return;
    }
    try {
      const store = readStore();
      const now = new Date().toISOString();
      let revokedCount = 0;
      for (const s of store.sessions) {
        if (s.userId === staff.id && !s.revokedAt) {
          s.revokedAt = now;
          revokedCount += 1;
        }
      }
      logAudit(store, req, { eventType: 'staff_logout_all_devices', actorType: 'staff', actorId: staff.id, details: { revokedCount } });
      writeStore(store);
      clearCookie(req, res, SESSION_COOKIE_NAME, '/');
      res.json({ ok: true, signedOut: true, revokedCount });
    } catch (err) {
      console.error('logout-all error:', err);
      res.status(500).json({ ok: false, error: 'Could not sign out of all devices. Please try again.' });
    }
  });

  app.post('/api/auth/forgot-password', async (req, res) => {
    const rate = checkRate(req, 'forgot_password');
    if (!rate.allowed) { res.status(429).json({ error: 'Too many requests. Try again later.' }); return; }
    if (!resolveEmailConfig()) {
      res.status(503).json({ error: 'Email delivery is not configured on the server. Set EMAIL_FROM and BREVO_API_KEY (or RESEND_API_KEY).' });
      return;
    }
    const email = normalizeEmail(String(req.body?.email || ''));
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { res.status(400).json({ error: 'Valid email is required.' }); return; }
    recordFail(req, 'forgot_password');
    const store = readStore();
    const admin = store.users[0];
    const reg = normalizeEmail(store.settings.recoveryEmail || admin?.email || '');
    if (admin && reg && safeEqual(email, reg)) {
      const now = new Date();
      const rawToken = generateToken(32);
      for (const r of store.passwordResets) if (!r.usedAt && !r.invalidatedAt) r.invalidatedAt = now.toISOString();
      store.passwordResets.push({ id: generateId('rst'), userId: admin.id, tokenHash: sha256Hex(rawToken), expiresAt: new Date(now.getTime() + 15 * 60 * 1000).toISOString(), createdAt: now.toISOString() });
      const origin = `${req.protocol}://${req.headers['x-forwarded-host'] || req.headers.host}`;
      const url = `${origin}/?reset=${encodeURIComponent(rawToken)}`;
      const sent = await sendEmail({ to: reg, subject: 'BM Car Rental — Password Reset Link', html: `<p>Open this link within 15 minutes to reset your password:</p><p><a href="${url}">${url}</a></p>`, text: `Reset link (15 min expiry): ${url}` });
      if (!sent.ok) { res.status(503).json({ error: sent.error }); return; }
      logAudit(store, req, { eventType: 'password_reset_requested', actorType: 'staff', actorId: admin.id });
      writeStore(store);
    }
    res.json({ ok: true, message: 'If that email matches the registered recovery email, a reset link has been sent.' });
  });

  app.get('/api/auth/reset-password', (req, res) => {
    const token = String(req.query.token || '').trim();
    const store = readStore();
    const row = store.passwordResets.find((r) => r.tokenHash === sha256Hex(token));
    if (!row || row.usedAt || row.invalidatedAt || new Date(row.expiresAt).getTime() <= Date.now()) {
      res.status(410).json({ valid: false, error: 'This password reset link is invalid or has expired.' });
      return;
    }
    res.json({ valid: true, expiresAt: row.expiresAt });
  });

  app.post('/api/auth/reset-password', (req, res) => {
    const token = String(req.body?.token || '').trim();
    const newPassword = String(req.body?.newPassword || '');
    const confirmPassword = String(req.body?.confirmPassword || '');
    if (newPassword !== confirmPassword) { res.status(400).json({ error: 'Passwords do not match.' }); return; }
    const err = validateStrongPassword(newPassword);
    if (err) { res.status(400).json({ error: err }); return; }
    const store = readStore();
    const row = store.passwordResets.find((r) => r.tokenHash === sha256Hex(token));
    if (!row || row.usedAt || row.invalidatedAt || new Date(row.expiresAt).getTime() <= Date.now()) {
      res.status(410).json({ error: 'This password reset link is invalid or has expired.' });
      return;
    }
    const user = store.users.find((u) => u.id === row.userId);
    if (!user) { res.status(404).json({ error: 'Account not found.' }); return; }
    const now = new Date().toISOString();
    const h = hashPassword(newPassword);
    user.passwordHash = h.hashHex; user.passwordSalt = h.saltHex; user.iterations = h.iterations; user.isTemporaryPassword = false; user.updatedAt = now;
    row.usedAt = now;
    for (const r of store.passwordResets) if (!r.usedAt && !r.invalidatedAt) r.invalidatedAt = now;
    for (const s of store.sessions) {
      if (s.userId === user.id && !s.revokedAt) s.revokedAt = now;
    }
    store.settings.passwordChangedAt = now;
    logAudit(store, req, { eventType: 'password_reset_completed', actorType: 'staff', actorId: user.id });
    writeStore(store);
    clearCookie(req, res, SESSION_COOKIE_NAME, '/');
    res.json({ ok: true, message: 'Password reset successfully. Please sign in.' });
  });

  // Settings
  app.get('/api/settings', requireStaff, (_req, res) => {
    const store = readStore();
    res.json({ settings: serializeSettings(store.settings) });
  });

  app.patch('/api/settings', requireStaff, (req, res) => {
    const body = req.body || {};
    if ('recoveryEmail' in body || 'recovery_email' in body) {
      res.status(403).json({ error: 'Recovery email cannot be changed directly. Use the email verification flow.' });
      return;
    }
    const store = readStore();
    const s = store.settings;
    const clamp = (v: unknown, f: number, min: number, max: number) => Number.isFinite(Number(v)) ? Math.min(max, Math.max(min, Math.round(Number(v)))) : f;
    if (typeof body.companyName === 'string' && body.companyName.trim()) s.companyName = body.companyName.trim().slice(0, 120);
    if (typeof body.companyNameAr === 'string' && body.companyNameAr.trim()) s.companyNameAr = body.companyNameAr.trim().slice(0, 120);
    if (typeof body.companyEmail === 'string') s.companyEmail = body.companyEmail.trim().slice(0, 120);
    if (typeof body.companyPhone === 'string' && body.companyPhone.trim()) s.companyPhone = body.companyPhone.trim().slice(0, 40);
    if (body.defaultLanguage === 'en' || body.defaultLanguage === 'ar') s.defaultLanguage = body.defaultLanguage;
    s.sessionTimeoutHours = clamp(body.sessionTimeoutHours, s.sessionTimeoutHours, 1, 720);
    s.defaultSignLinkHours = clamp(body.defaultSignLinkHours, s.defaultSignLinkHours, 1, 168);
    s.customerCodeExpiryHours = clamp(body.customerCodeExpiryHours, s.customerCodeExpiryHours, 1, Math.min(168, s.defaultSignLinkHours));
    s.maxCodeAttempts = clamp(body.maxCodeAttempts, s.maxCodeAttempts, 3, 10);
    s.updatedAt = new Date().toISOString();
    const staff = (req as Request & { staffUser: { id: string } }).staffUser;
    logAudit(store, req, { eventType: 'settings_updated', actorType: 'staff', actorId: staff.id });
    writeStore(store);
    res.json({ settings: serializeSettings(s) });
  });

  app.post('/api/settings/password/request-code', requireStaff, async (req, res) => {
    if (!resolveEmailConfig()) {
      res.status(503).json({ error: 'Email delivery is not configured on the server. Set EMAIL_FROM and BREVO_API_KEY (or RESEND_API_KEY) before changing the password.' });
      return;
    }
    const { currentPassword, newPassword, confirmPassword } = req.body || {};
    if (newPassword !== confirmPassword) { res.status(400).json({ error: 'Passwords do not match.' }); return; }
    const strengthErr = validateStrongPassword(String(newPassword || ''));
    if (strengthErr) { res.status(400).json({ error: strengthErr }); return; }
    const store = readStore();
    const staff = (req as Request & { staffUser: { id: string } }).staffUser;
    const user = store.users.find((u) => u.id === staff.id);
    if (!user || !verifyPassword(String(currentPassword || ''), user)) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }
    const email = normalizeEmail(store.settings.recoveryEmail || user.email);
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'No valid registered recovery email is configured.' });
      return;
    }
    const id = generateId('evf');
    const code = generateNumericCode(6);
    const salt = crypto.randomBytes(16).toString('hex');
    const pendingHash = hashPassword(String(newPassword));
    const now = new Date();
    store.emailVerifications.push({
      id, userId: user.id, purpose: 'password_change', targetEmail: email,
      codeHmac: hmacHex(`${id}:${salt}:${code}`), codeSalt: salt,
      payloadJson: JSON.stringify(pendingHash), attempts: 0, maxAttempts: 5,
      expiresAt: new Date(now.getTime() + 10 * 60 * 1000).toISOString(), createdAt: now.toISOString(),
    });
    const sent = await sendEmail({ to: email, subject: 'BM Car Rental — Password Change Verification Code', html: `<p>Your 6-digit verification code (expires in 10 minutes):</p><h2>${code}</h2>`, text: `Your verification code (10 min expiry): ${code}` });
    if (!sent.ok) { res.status(503).json({ error: sent.error }); return; }
    logAudit(store, req, { eventType: 'password_change_code_sent', actorType: 'staff', actorId: user.id });
    writeStore(store);
    res.json({ ok: true, verificationId: id, maskedEmail: email.replace(/(^.).*(@.*$)/, '$1***$2') });
  });

  app.post('/api/settings/password/confirm', requireStaff, (req, res) => {
    const store = readStore();
    const staff = (req as Request & { staffUser: { id: string } }).staffUser;
    const verificationId = String(req.body?.verificationId || '');
    const code = String(req.body?.code || '').replace(/\D/g, '');
    const row = store.emailVerifications.find((v) => v.id === verificationId && v.userId === staff.id && v.purpose === 'password_change');
    if (!row || row.usedAt || row.invalidatedAt || new Date(row.expiresAt).getTime() <= Date.now()) {
      res.status(410).json({ error: 'Verification code is invalid or expired.' }); return;
    }
    if (!safeEqual(hmacHex(`${row.id}:${row.codeSalt}:${code}`), row.codeHmac)) {
      row.attempts += 1;
      if (row.attempts >= row.maxAttempts) row.invalidatedAt = new Date().toISOString();
      writeStore(store);
      res.status(401).json({ error: 'Incorrect verification code.' });
      return;
    }
    const pending = JSON.parse(row.payloadJson || '{}') as { hashHex: string; saltHex: string; iterations: number };
    const user = store.users.find((u) => u.id === staff.id);
    if (!user || !pending.hashHex) { res.status(400).json({ error: 'Invalid verification state.' }); return; }
    const now = new Date().toISOString();
    user.passwordHash = pending.hashHex; user.passwordSalt = pending.saltHex; user.iterations = pending.iterations; user.isTemporaryPassword = false; user.updatedAt = now;
    row.usedAt = now;
    for (const s of store.sessions) {
      if (s.userId === user.id && !s.revokedAt) s.revokedAt = now;
    }
    store.settings.passwordChangedAt = now;
    logAudit(store, req, { eventType: 'password_changed', actorType: 'staff', actorId: user.id });
    writeStore(store);
    clearCookie(req, res, SESSION_COOKIE_NAME, '/');
    res.json({ ok: true, signedOut: true, message: 'Password updated successfully.' });
  });

  app.post('/api/settings/recovery-email', requireStaff, (_req, res) => {
    if (!resolveEmailConfig()) {
      res.status(503).json({ error: 'Email delivery is not configured on the server. Cannot verify recovery email changes.' });
      return;
    }
    res.status(501).json({ error: 'Full recovery email verification runs on Cloudflare Pages Functions with your configured email provider.' });
  });

  app.get('/api/audit-logs', requireStaff, (req, res) => {
    const store = readStore();
    const agrId = sanitizeId(String(req.query.agreementId || ''));
    const limit = Math.min(200, Math.max(10, Number(req.query.limit || 60)));
    const logs = agrId ? store.auditLogs.filter((l) => l.agreementId === agrId) : store.auditLogs;
    res.json({ logs: logs.slice(0, limit) });
  });

  // Protected Agreement Routes
  // Protected Fleet Vehicle Management API (local parity with Cloudflare D1 Functions)
  app.get('/api/fleet', requireStaff, async (req, res) => {
    const { STARTER_FLEET_VEHICLES, buildPlateKey, hydrateFleetRow } = await import('./functions/_lib/fleet.ts');
    const store = readStore();
    if (store.fleetVehicles.length === 0) {
      const now = new Date().toISOString();
      store.fleetVehicles = STARTER_FLEET_VEHICLES.map((v) => ({
        id: v.id,
        name: v.name,
        plate_code: v.plateCode,
        plate_number: v.plateNumber,
        plate_key: buildPlateKey(v.plateCode, v.plateNumber),
        colour: v.colour,
        vehicle_class: v.vehicleClass,
        daily_rate_omr: v.dailyRateOmr,
        weekly_rate_omr: v.weeklyRateOmr,
        monthly_rate_omr: v.monthlyRateOmr,
        is_active: 1,
        archived_at: null,
        created_by: 'seed',
        created_at: now,
        updated_at: now,
      }));
      writeStore(store);
    }
    const activeOnly = String(req.query.activeOnly || '') === 'true';
    const includeArchived = String(req.query.includeArchived || '') === 'true';
    const q = String(req.query.q || '').trim().toLowerCase();

    let rows = store.fleetVehicles;
    if (!includeArchived) rows = rows.filter((r) => !r.archived_at);
    if (activeOnly) rows = rows.filter((r) => Boolean(r.is_active));
    rows = [...rows].sort((a, b) => {
      if (b.is_active !== a.is_active) return b.is_active - a.is_active;
      const byName = a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
      if (byName !== 0) return byName;
      return a.plate_number.localeCompare(b.plate_number);
    });
    let vehicles = rows.map(hydrateFleetRow);
    if (q) {
      vehicles = vehicles.filter((v) =>
        [v.name, v.plateCode, v.plateNumber, v.fullPlate, v.colour, v.vehicleClass]
          .map((f) => String(f || '').toLowerCase())
          .some((field) => field.includes(q))
      );
    }
    res.json({ vehicles });
  });

  app.post('/api/fleet', requireStaff, async (req, res) => {
    const { hydrateFleetRow, validateFleetInput } = await import('./functions/_lib/fleet.ts');
    const staff = (req as unknown as { staffUser: StaffUser }).staffUser;
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      res.status(400).json({ error: 'Invalid vehicle payload.' });
      return;
    }
    const validated = validateFleetInput(body as Record<string, unknown>);
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }
    const store = readStore();
    const v = validated.value;
    if (store.fleetVehicles.some((r) => !r.archived_at && r.plate_key === v.plateKey)) {
      res.status(409).json({ error: 'A vehicle with this registration plate already exists in the fleet.' });
      return;
    }
    const now = new Date().toISOString();
    const row = {
      id: generateId('flt'),
      name: v.name,
      plate_code: v.plateCode,
      plate_number: v.plateNumber,
      plate_key: v.plateKey,
      colour: v.colour,
      vehicle_class: v.vehicleClass,
      daily_rate_omr: v.dailyRateOmr,
      weekly_rate_omr: v.weeklyRateOmr,
      monthly_rate_omr: v.monthlyRateOmr,
      is_active: v.isActive ? 1 : 0,
      archived_at: null,
      created_by: staff.id,
      created_at: now,
      updated_at: now,
    };
    store.fleetVehicles.push(row);
    logAudit(store, req, {
      eventType: 'fleet_vehicle_created',
      actorType: 'staff',
      actorId: staff.id,
      details: {
        vehicleId: row.id,
        name: v.name,
        plate: v.plateCode ? `${v.plateCode} ${v.plateNumber}` : v.plateNumber,
        vehicleClass: v.vehicleClass,
        dailyRateOmr: v.dailyRateOmr,
        isActive: v.isActive,
      },
    });
    writeStore(store);
    res.status(201).json({ vehicle: hydrateFleetRow(row) });
  });

  app.get('/api/fleet/:id', requireStaff, async (req, res) => {
    const { hydrateFleetRow } = await import('./functions/_lib/fleet.ts');
    const store = readStore();
    const row = store.fleetVehicles.find((r) => r.id === sanitizeId(req.params.id));
    if (!row) { res.status(404).json({ error: 'Vehicle not found.' }); return; }
    res.json({ vehicle: hydrateFleetRow(row) });
  });

  app.patch('/api/fleet/:id', requireStaff, async (req, res) => {
    const { hydrateFleetRow, validateFleetInput } = await import('./functions/_lib/fleet.ts');
    const staff = (req as unknown as { staffUser: StaffUser }).staffUser;
    const store = readStore();
    const row = store.fleetVehicles.find((r) => r.id === sanitizeId(req.params.id));
    if (!row) { res.status(404).json({ error: 'Vehicle not found.' }); return; }
    const patch = req.body;
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
      res.status(400).json({ error: 'Invalid update payload.' });
      return;
    }
    const now = new Date().toISOString();
    if ((patch as Record<string, unknown>).archive === true || (patch as Record<string, unknown>).archived === true) {
      row.is_active = 0;
      row.archived_at = now;
      row.updated_at = now;
      logAudit(store, req, {
        eventType: 'fleet_vehicle_archived',
        actorType: 'staff',
        actorId: staff.id,
        details: { vehicleId: row.id, name: row.name, plate: row.plate_code ? `${row.plate_code} ${row.plate_number}` : row.plate_number },
      });
      writeStore(store);
      res.json({ vehicle: hydrateFleetRow(row) });
      return;
    }
    if (row.archived_at) {
      res.status(409).json({ error: 'Archived vehicles cannot be edited.' });
      return;
    }
    const validated = validateFleetInput(patch as Record<string, unknown>, { partial: true, existing: row });
    if (!validated.ok) { res.status(400).json({ error: validated.error }); return; }
    const v = validated.value;
    if (store.fleetVehicles.some((r) => !r.archived_at && r.id !== row.id && r.plate_key === v.plateKey)) {
      res.status(409).json({ error: 'Another vehicle with this registration plate already exists in the fleet.' });
      return;
    }
    row.name = v.name;
    row.plate_code = v.plateCode;
    row.plate_number = v.plateNumber;
    row.plate_key = v.plateKey;
    row.colour = v.colour;
    row.vehicle_class = v.vehicleClass;
    row.daily_rate_omr = v.dailyRateOmr;
    row.weekly_rate_omr = v.weeklyRateOmr;
    row.monthly_rate_omr = v.monthlyRateOmr;
    row.is_active = v.isActive ? 1 : 0;
    row.updated_at = now;
    logAudit(store, req, {
      eventType: 'fleet_vehicle_updated',
      actorType: 'staff',
      actorId: staff.id,
      details: {
        vehicleId: row.id,
        name: v.name,
        plate: v.plateCode ? `${v.plateCode} ${v.plateNumber}` : v.plateNumber,
        vehicleClass: v.vehicleClass,
        dailyRateOmr: v.dailyRateOmr,
        isActive: v.isActive,
      },
    });
    writeStore(store);
    res.json({ vehicle: hydrateFleetRow(row) });
  });

  app.delete('/api/fleet/:id', requireStaff, (req, res) => {
    const staff = (req as unknown as { staffUser: StaffUser }).staffUser;
    const store = readStore();
    const row = store.fleetVehicles.find((r) => r.id === sanitizeId(req.params.id));
    if (!row) { res.status(404).json({ error: 'Vehicle not found.' }); return; }
    const now = new Date().toISOString();
    row.is_active = 0;
    row.archived_at = now;
    row.updated_at = now;
    logAudit(store, req, {
      eventType: 'fleet_vehicle_archived',
      actorType: 'staff',
      actorId: staff.id,
      details: { vehicleId: row.id, name: row.name, plate: row.plate_code ? `${row.plate_code} ${row.plate_number}` : row.plate_number },
    });
    writeStore(store);
    res.json({ ok: true, archivedAt: now });
  });

  app.get('/api/agreements', requireStaff, (_req, res) => {
    const store = readStore();
    const agreements = [...store.agreements]
      .sort((a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime())
      .map((a) => hydrateAgreement(store, a));
    res.json({ agreements });
  });

  app.get('/api/agreements/:id', requireStaff, (req, res) => {
    const store = readStore();
    const found = store.agreements.find((a) => a.id === sanitizeId(req.params.id));
    if (!found) { res.status(404).json({ error: 'Agreement not found' }); return; }
    res.json({ agreement: hydrateAgreement(store, found) });
  });

  app.post('/api/agreements', requireStaff, (req, res) => {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      res.status(400).json({ error: 'Invalid agreement payload' }); return;
    }
    const store = readStore();
    const staff = (req as Request & { staffUser: { id: string } }).staffUser;
    const body = cleanPayload(req.body as Record<string, unknown>);
    const incomingId = typeof body.id === 'string' && body.id.trim() ? sanitizeId(body.id) : '';
    const idx = incomingId ? store.agreements.findIndex((a) => a.id === incomingId) : -1;
    const existing = idx >= 0 ? store.agreements[idx] : null;
    const id = existing ? existing.id : incomingId || generateId('agr');
    const now = new Date().toISOString();

    const merged: Record<string, unknown> = { ...(existing?.data || {}), ...body, id };
    if (
      existing &&
      typeof existing.data.hirerSignature === 'string' &&
      existing.data.hirerSignature.length > 0 &&
      (existing.status === 'signed' || existing.status === 'returned' || Boolean(existing.signedAt)) &&
      body.hirerSignature === '' &&
      body.clearHirerSignature !== true
    ) {
      merged.hirerSignature = existing.data.hirerSignature;
      if (!merged.signedAt && existing.signedAt) merged.signedAt = existing.signedAt;
      if (merged.status === 'draft' || merged.status === 'awaiting_signature') merged.status = existing.status;
    }
    delete merged.clearHirerSignature;

    const off = offloadBinaryFields(store, id, merged);
    if ('error' in off) { res.status(400).json({ error: off.error }); return; }

    const data = off.data;
    const status = typeof data.status === 'string' && ALLOWED_STATUSES.has(data.status)
      ? (data.status as StoredAgreement['status'])
      : existing?.status || 'draft';
    const agreementNumber = String(data.agreementNumber || existing?.agreementNumber || '0000').trim().slice(0, 40);
    data.agreementNumber = agreementNumber;
    data.status = status;
    data.createdAt = existing?.createdAt || now;
    data.updatedAt = now;
    delete data.accessStatus; delete data.linkCreatedAt; delete data.linkExpiresAt; delete data.revisionNo; delete data.failedAttempts; delete data.maxAttempts;

    const record: StoredAgreement = {
      id, agreementNumber, status, createdAt: existing?.createdAt || now, updatedAt: now,
      signedAt: typeof data.signedAt === 'string' ? data.signedAt : existing?.signedAt,
      createdBy: existing?.createdBy || staff.id, data,
    };
    if (idx >= 0) store.agreements[idx] = record;
    else store.agreements.unshift(record);
    logAudit(store, req, { eventType: existing ? 'agreement_updated' : 'agreement_created', actorType: 'staff', actorId: staff.id, agreementId: id, details: { agreementNumber, status } });
    writeStore(store);
    res.status(existing ? 200 : 201).json({ agreement: hydrateAgreement(store, record) });
  });

  app.delete('/api/agreements/:id', requireStaff, (req, res) => {
    const id = sanitizeId(req.params.id);
    const store = readStore();
    const staff = (req as Request & { staffUser: { id: string } }).staffUser;
    const found = store.agreements.find((a) => a.id === id);
    if (!found) { res.status(404).json({ error: 'Agreement not found' }); return; }
    for (const a of store.assets.filter((x) => x.agreementId === id)) removeAssetFile(a.relPath);
    store.assets = store.assets.filter((x) => x.agreementId !== id);
    store.customerLinks = store.customerLinks.filter((l) => l.agreementId !== id);
    store.customerSessions = store.customerSessions.filter((s) => s.agreementId !== id);
    store.agreements = store.agreements.filter((a) => a.id !== id);
    logAudit(store, req, { eventType: 'agreement_deleted', actorType: 'staff', actorId: staff.id, agreementId: id, details: { agreementNumber: found.agreementNumber } });
    writeStore(store);
    res.json({ ok: true });
  });

  app.post('/api/agreements/:id/signing-link', requireStaff, (req, res) => {
    const id = sanitizeId(req.params.id);
    const store = readStore();
    const staff = (req as Request & { staffUser: { id: string } }).staffUser;
    const agr = store.agreements.find((a) => a.id === id);
    if (!agr) { res.status(404).json({ error: 'Agreement not found' }); return; }

    const s = store.settings;
    const reqHours = Number(req.body?.expiresInHours);
    const linkHours = Number.isFinite(reqHours) && reqHours >= 1 && reqHours <= 168 ? reqHours : s.defaultSignLinkHours || 24;
    const codeHours = Math.min(linkHours, Math.max(1, s.customerCodeExpiryHours || 24));
    const maxAttempts = Math.min(10, Math.max(3, s.maxCodeAttempts || 5));

    const prev = getLatestLink(store, id);
    const isRev = Boolean(req.body?.reissueRevision);
    const revisionNo = prev ? prev.revisionNo + (isRev ? 1 : 0) : 1;

    const now = new Date();
    const nowIso = now.toISOString();
    for (const l of store.customerLinks) {
      if (l.agreementId === id && (l.status === 'active' || l.status === 'locked')) {
        l.status = 'revoked'; l.revokedAt = nowIso; l.updatedAt = nowIso;
      }
    }
    for (const cs of store.customerSessions) {
      if (cs.agreementId === id && !cs.revokedAt) cs.revokedAt = nowIso;
    }

    const linkId = generateId('lnk');
    const rawToken = generateToken(32);
    const accessCode = generateNumericCode(4);
    const codeSalt = crypto.randomBytes(16).toString('hex');
    const expiresAt = new Date(now.getTime() + linkHours * 3600 * 1000).toISOString();
    const codeExpiresAt = new Date(now.getTime() + codeHours * 3600 * 1000).toISOString();

    store.customerLinks.push({
      id: linkId, agreementId: id, tokenHash: sha256Hex(rawToken),
      codeHmac: hmacHex(`${linkId}:${codeSalt}:${accessCode}`), codeSalt,
      status: 'active', revisionNo, maxAttempts, failedAttempts: 0,
      expiresAt, codeExpiresAt, createdBy: staff.id, createdAt: nowIso, updatedAt: nowIso,
    });
    if ((isRev && agr.status === 'signed') || agr.status === 'draft') {
      agr.status = 'awaiting_signature'; agr.data.status = 'awaiting_signature';
    }
    agr.updatedAt = nowIso;
    logAudit(store, req, { eventType: isRev ? 'agreement_revision_issued' : 'customer_access_generated', actorType: 'staff', actorId: staff.id, agreementId: id, details: { agreementNumber: agr.agreementNumber, revisionNo, expiresAt } });
    writeStore(store);

    res.json({
      linkId, token: rawToken, accessCode, expiresAt, codeExpiresAt, maxAttempts,
      revisionNo, status: agr.status, accessStatus: 'active',
      relativePath: `/?sign=${encodeURIComponent(rawToken)}`,
    });
  });

  app.post('/api/agreements/:id/revoke-signing-link', requireStaff, (req, res) => {
    const id = sanitizeId(req.params.id);
    const store = readStore();
    const staff = (req as Request & { staffUser: { id: string } }).staffUser;
    const agr = store.agreements.find((a) => a.id === id);
    if (!agr) { res.status(404).json({ error: 'Agreement not found' }); return; }
    const now = new Date().toISOString();
    for (const l of store.customerLinks) {
      if (l.agreementId === id && (l.status === 'active' || l.status === 'locked')) { l.status = 'revoked'; l.revokedAt = now; l.updatedAt = now; }
    }
    for (const cs of store.customerSessions) {
      if (cs.agreementId === id && !cs.revokedAt) cs.revokedAt = now;
    }
    logAudit(store, req, { eventType: 'customer_access_revoked', actorType: 'staff', actorId: staff.id, agreementId: id, details: { agreementNumber: agr.agreementNumber } });
    writeStore(store);
    res.json({ ok: true, revokedAt: now, accessStatus: 'revoked' });
  });

  app.get('/api/agreements/:id/assets/:assetId', requireStaff, (req, res) => {
    const store = readStore();
    const asset = store.assets.find((a) => a.id === sanitizeId(req.params.assetId) && a.agreementId === sanitizeId(req.params.id));
    if (!asset) { res.status(404).json({ error: 'Asset not found' }); return; }
    const abs = path.resolve(ASSETS_DIR, asset.relPath);
    if (!abs.startsWith(ASSETS_DIR + path.sep) || !fs.existsSync(abs)) { res.status(404).json({ error: 'File missing' }); return; }
    res.setHeader('Content-Type', asset.contentType);
    res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Disposition', `inline; filename="${sanitizeFilename(asset.originalName, asset.kind)}"`);
    fs.createReadStream(abs).pipe(res);
  });

  // Customer Access Verification & Scoped Endpoints
  app.get('/api/customer/access/:token', (req, res) => {
    const store = readStore();
    const company = { name: store.settings.companyName, nameAr: store.settings.companyNameAr, phone: store.settings.companyPhone, email: store.settings.companyEmail };
    const raw = String(req.params.token || '').trim();
    if (raw.length < 16) { res.status(404).json({ valid: false, status: 'invalid', company, error: 'Invalid agreement link.' }); return; }
    const link = store.customerLinks.find((l) => l.tokenHash === sha256Hex(raw));
    if (!link) { res.status(404).json({ valid: false, status: 'invalid', company, error: 'Agreement link not found or expired.' }); return; }
    const eff = computeLinkStatus(link);
    if (eff === 'revoked') { res.status(410).json({ valid: false, status: 'revoked', company, error: 'This agreement access link has been revoked.' }); return; }
    if (eff === 'expired') { res.status(410).json({ valid: false, status: 'expired', company, expiresAt: link.expiresAt, error: 'This agreement access link has expired.' }); return; }
    if (eff === 'locked') { res.status(423).json({ valid: false, status: 'locked', company, lockedUntil: link.lockedUntil, error: 'Access locked due to too many incorrect attempts.' }); return; }
    res.json({ valid: true, status: eff, expiresAt: link.expiresAt, remainingAttempts: Math.max(0, link.maxAttempts - link.failedAttempts), company });
  });

  app.post('/api/customer/verify', (req, res) => {
    const rate = checkRate(req, 'customer_verify');
    if (!rate.allowed) { res.status(429).json({ error: 'Too many attempts. Please wait and try again.' }); return; }
    const rawToken = String(req.body?.token || '').trim();
    const code = String(req.body?.code || '').replace(/\D/g, '');
    if (code.length !== 4) { res.status(400).json({ error: 'Please enter the 4-digit access code.' }); return; }
    const store = readStore();
    const link = store.customerLinks.find((l) => l.tokenHash === sha256Hex(rawToken));
    if (!link) { recordFail(req, 'customer_verify'); res.status(404).json({ error: 'Invalid agreement link or access code.' }); return; }
    const eff = computeLinkStatus(link);
    if (eff === 'revoked') { res.status(410).json({ error: 'This access link has been revoked.' }); return; }
    if (eff === 'expired') { res.status(410).json({ error: 'This access link has expired.' }); return; }
    if (eff === 'locked') { res.status(423).json({ error: 'Access is locked due to too many incorrect attempts.' }); return; }
    if (new Date(link.codeExpiresAt).getTime() <= Date.now()) { res.status(410).json({ error: 'This access code has expired.' }); return; }

    const valid = safeEqual(hmacHex(`${link.id}:${link.codeSalt}:${code}`), link.codeHmac);
    const now = new Date();
    if (!valid) {
      recordFail(req, 'customer_verify');
      link.failedAttempts += 1;
      const shouldLock = link.failedAttempts >= link.maxAttempts;
      if (shouldLock) { link.status = 'locked'; link.lockedUntil = new Date(now.getTime() + LOCK_DURATION_MS).toISOString(); }
      link.updatedAt = now.toISOString();
      logAudit(store, req, { eventType: shouldLock ? 'customer_access_locked' : 'customer_verify_failed', actorType: 'customer', agreementId: link.agreementId, details: { failedAttempts: link.failedAttempts, maxAttempts: link.maxAttempts } });
      writeStore(store);
      if (shouldLock) { res.status(423).json({ error: 'Access locked after too many incorrect codes.', status: 'locked', remainingAttempts: 0 }); return; }
      const rem = Math.max(0, link.maxAttempts - link.failedAttempts);
      res.status(401).json({ error: `Incorrect 4-digit access code. ${rem} ${rem === 1 ? 'attempt' : 'attempts'} remaining.`, remainingAttempts: rem });
      return;
    }

    clearRate(req, 'customer_verify');
    const cToken = generateToken(32);
    const expiresMs = Math.min(now.getTime() + CUSTOMER_SESSION_TTL_HOURS * 3600 * 1000, new Date(link.expiresAt).getTime());
    store.customerSessions.push({ id: generateId('cses'), accessLinkId: link.id, agreementId: link.agreementId, tokenHash: sha256Hex(cToken), expiresAt: new Date(expiresMs).toISOString(), createdAt: now.toISOString(), userAgent: String(req.headers['user-agent'] || '').slice(0, 240) });
    logAudit(store, req, { eventType: 'customer_verify_success', actorType: 'customer', agreementId: link.agreementId, details: { revisionNo: link.revisionNo } });
    writeStore(store);
    setCookie(req, res, CUSTOMER_COOKIE_NAME, cToken, '/api/customer', Math.floor((expiresMs - now.getTime()) / 1000));
    res.json({ ok: true, customerSessionToken: cToken, expiresAt: new Date(expiresMs).toISOString() });
  });

  app.get('/api/customer/agreement', (req, res) => {
    const store = readStore();
    const cs = getCustomerSession(store, req);
    if (!cs) { res.status(401).json({ error: 'Access code verification required.' }); return; }
    const agr = store.agreements.find((a) => a.id === cs.sess.agreementId);
    if (!agr) { res.status(404).json({ error: 'Agreement not found.' }); return; }
    res.json({ agreement: toCustomerAgreement(store, agr, cs.link), canSign: !cs.link.signedAt && cs.link.status === 'active' });
  });

  app.get('/api/customer/assets/:assetId', (req, res) => {
    const store = readStore();
    const cs = getCustomerSession(store, req);
    if (!cs) { res.status(401).json({ error: 'Access code verification required.' }); return; }
    const asset = store.assets.find((a) => a.id === sanitizeId(req.params.assetId) && a.agreementId === cs.sess.agreementId && ['hirer_signature', 'handover_signature', 'receipt_signature'].includes(a.kind));
    if (!asset) { res.status(404).json({ error: 'Asset not found.' }); return; }
    const abs = path.resolve(ASSETS_DIR, asset.relPath);
    if (!abs.startsWith(ASSETS_DIR + path.sep) || !fs.existsSync(abs)) { res.status(404).json({ error: 'File missing' }); return; }
    res.setHeader('Content-Type', asset.contentType);
    res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Disposition', `inline; filename="${sanitizeFilename(asset.originalName, asset.kind)}"`);
    fs.createReadStream(abs).pipe(res);
  });

  app.post('/api/customer/sign', (req, res) => {
    const store = readStore();
    const cs = getCustomerSession(store, req);
    if (!cs) { res.status(401).json({ error: 'Access code verification required.' }); return; }
    if (cs.link.signedAt || cs.link.status === 'signed') {
      res.status(409).json({ error: 'This agreement has already been signed. Contact BM Car Rental if a revision is required.' });
      return;
    }
    const { hirerSignature, hirerName, leftDocumentOption, agreedTerms, docImages } = req.body || {};
    if (typeof hirerSignature !== 'string' || !hirerSignature.startsWith('data:image/')) { res.status(400).json({ error: 'Valid signature image is required.' }); return; }
    if (!agreedTerms) { res.status(400).json({ error: 'Please confirm you accept the rental terms.' }); return; }
    const agr = store.agreements.find((a) => a.id === cs.sess.agreementId);
    if (!agr) { res.status(404).json({ error: 'Agreement not found.' }); return; }

    // Validate and store optional customer-uploaded Civil ID front/back photos
    const uploadedSides: string[] = [];
    if (Array.isArray(docImages) && docImages.length > 0) {
      if (docImages.length > 2) {
        res.status(400).json({ error: 'Only Civil ID front and back image uploads are allowed.' });
        return;
      }
      const allowedSlots = new Set(['id_front', 'id_back']);
      const deduped = new Map<string, Record<string, unknown>>();
      for (const rawDoc of docImages) {
        if (!rawDoc || typeof rawDoc !== 'object' || Array.isArray(rawDoc)) {
          res.status(400).json({ error: 'Invalid Civil ID upload payload.' });
          return;
        }
        const doc = rawDoc as Record<string, unknown>;
        const label = typeof doc.label === 'string' ? doc.label.trim() : '';
        const dataUrl = typeof doc.dataUrl === 'string' ? doc.dataUrl : '';
        if (!allowedSlots.has(label)) {
          res.status(400).json({ error: 'Only Civil ID front and back image uploads are allowed.' });
          return;
        }
        if (!dataUrl.startsWith('data:image/')) {
          res.status(400).json({ error: 'Only JPG, PNG, or WebP Civil ID images are allowed.' });
          return;
        }
        deduped.set(label, doc);
      }

      const bySlot = new Map<string, Record<string, unknown>>();
      if (Array.isArray(agr.data.docImages)) {
        for (const rawExisting of agr.data.docImages) {
          if (!rawExisting || typeof rawExisting !== 'object' || Array.isArray(rawExisting)) continue;
          const ex = rawExisting as Record<string, unknown>;
          const label = typeof ex.label === 'string' ? ex.label.trim() : '';
          if (allowedSlots.has(label)) bySlot.set(label, { ...ex, label });
        }
      }

      for (const [label, doc] of deduped.entries()) {
        const fallbackName = label === 'id_back' ? 'civil-id-back.jpg' : 'civil-id-front.jpg';
        const name = typeof doc.name === 'string' && doc.name.trim() ? doc.name : fallbackName;
        const savedDoc = storeDataUrlAsset(store, agr.id, 'doc_image', String(doc.dataUrl || ''), label, name, false);
        if ('error' in savedDoc) {
          res.status(400).json({ error: savedDoc.error });
          return;
        }
        const prev = bySlot.get(label);
        if (prev && typeof prev.id === 'string' && prev.id !== savedDoc.assetId) {
          const oldAsset = store.assets.find((a) => a.id === prev.id && a.agreementId === agr.id && a.kind === 'doc_image');
          if (oldAsset) {
            removeAssetFile(oldAsset.relPath);
            store.assets = store.assets.filter((a) => a.id !== oldAsset.id);
          }
        }
        uploadedSides.push(label);
        bySlot.set(label, {
          id: savedDoc.assetId,
          label,
          dataUrl: savedDoc.url,
          name: sanitizeFilename(name, fallbackName),
          addedAt: new Date().toISOString(),
          sizeBytes: savedDoc.sizeBytes,
          contentType: savedDoc.contentType,
        });
      }
      agr.data.docImages = Array.from(bySlot.values());
    }

    deleteSignatureKind(store, agr.id, 'hirer_signature');
    const saved = storeDataUrlAsset(store, agr.id, 'hirer_signature', hirerSignature, 'hirer_signature', 'hirer_signature.png');
    if ('error' in saved) { res.status(400).json({ error: saved.error }); return; }
    const now = new Date().toISOString();
    agr.data.hirerSignature = saved.url;
    if (typeof hirerName === 'string' && hirerName.trim()) agr.data.hirerName = hirerName.trim().slice(0, 160);
    if (['id_card', 'passport', 'none'].includes(String(leftDocumentOption || ''))) agr.data.leftDocumentOption = leftDocumentOption;
    agr.status = 'signed'; agr.data.status = 'signed'; agr.signedAt = now; agr.data.signedAt = now; agr.updatedAt = now;
    cs.link.status = 'signed'; cs.link.signedAt = now; cs.link.updatedAt = now;
    logAudit(store, req, { eventType: 'signature_submitted', actorType: 'customer', agreementId: agr.id, details: { agreementNumber: agr.agreementNumber, revisionNo: cs.link.revisionNo, uploadedIdSides: uploadedSides.join(',') } });
    writeStore(store);
    res.json({ ok: true, agreement: toCustomerAgreement(store, agr, cs.link) });
  });

  app.post('/api/customer/logout', (req, res) => {
    const store = readStore();
    const t = extractCustomerToken(req);
    if (t) {
      const h = sha256Hex(t);
      for (const s of store.customerSessions) if (s.tokenHash === h) s.revokedAt = new Date().toISOString();
      writeStore(store);
    }
    setCookie(req, res, CUSTOMER_COOKIE_NAME, '', '/api/customer', 0);
    res.json({ ok: true });
  });

  // Disable legacy unverified signing endpoints
  app.all('/api/sign/:token', (_req, res) => {
    res.status(403).json({ error: 'A 4-digit access code is required to access this agreement.', codeRequired: true });
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => res.sendFile(path.join(distPath, 'index.html')));
  }

  app.listen(PORT, '0.0.0.0', () => console.log(`BM Car Rental server listening on http://localhost:${PORT}`));
}

startServer().catch((err) => { console.error('Failed to start server:', err); process.exit(1); });
