// Web Crypto utilities compatible with Cloudflare Workers / Pages Functions runtime.

const PBKDF2_DEFAULT_ITERATIONS = 100_000;
export const MAX_SIGNATURE_BYTES = 1 * 1024 * 1024; // 1 MB max per signature PNG
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024; // 4 MB max per ID/document upload (KV Free-plan friendly)

const ALLOWED_IMAGE_MIMES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

const ALLOWED_ASSET_MIMES: Record<string, string> = {
  ...ALLOWED_IMAGE_MIMES,
  'application/pdf': 'pdf',
};

export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

export function hexToBytes(hex: string): Uint8Array {
  if (!/^[0-9a-fA-F]*$/.test(hex) || hex.length % 2 !== 0) {
    return new Uint8Array(0);
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export function generateToken(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Generates a cryptographically uniform numeric code of the requested length
 * using rejection sampling so there is zero modulo bias.
 */
export function generateNumericCode(digits: 4 | 6 = 4): string {
  const max = digits === 6 ? 1_000_000 : 10_000;
  const limit = Math.floor(0x100000000 / max) * max;
  const buf = new Uint32Array(1);
  while (true) {
    crypto.getRandomValues(buf);
    const val = buf[0];
    if (val < limit) {
      return String(val % max).padStart(digits, '0');
    }
  }
}

export function generateId(prefix: string): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  return `${prefix}_${bytesToHex(bytes)}`;
}

export async function sha256Hex(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return bytesToHex(new Uint8Array(digest));
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return bytesToHex(new Uint8Array(sig));
}

export async function verifyHmacSha256Hex(
  secret: string,
  message: string,
  expectedHex: string
): Promise<boolean> {
  if (!secret || !expectedHex) return false;
  const computed = await hmacSha256Hex(secret, message);
  return timingSafeEqual(computed, expectedHex);
}

export function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  const maxLen = Math.max(ab.length, bb.length);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

export async function hashPassword(
  password: string,
  saltHex?: string,
  iterations = PBKDF2_DEFAULT_ITERATIONS
): Promise<{ hashHex: string; saltHex: string; iterations: number }> {
  const safeIterations = Math.min(Math.max(iterations, 50_000), 100_000);
  const saltBytes = saltHex ? hexToBytes(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes as BufferSource,
      iterations: safeIterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return {
    hashHex: bytesToHex(new Uint8Array(bits)),
    saltHex: bytesToHex(saltBytes),
    iterations: safeIterations,
  };
}

export async function verifyPassword(
  password: string,
  storedHashHex: string,
  storedSaltHex: string,
  iterations: number
): Promise<boolean> {
  if (!password || !storedHashHex || !storedSaltHex) return false;
  const derived = await hashPassword(password, storedSaltHex, iterations);
  return timingSafeEqual(derived.hashHex, storedHashHex);
}

export function validateStrongPassword(password: string): string | null {
  if (password.length < 10) return 'Password must be at least 10 characters long.';
  if (password.length > 128) return 'Password must be 128 characters or fewer.';
  if (!/[a-z]/.test(password)) return 'Password must include a lowercase letter.';
  if (!/[A-Z]/.test(password)) return 'Password must include an uppercase letter.';
  if (!/[0-9]/.test(password)) return 'Password must include a number.';
  if (!/[^a-zA-Z0-9]/.test(password)) return 'Password must include a special character (e.g. !@#$%).';
  return null;
}

export function sanitizeId(raw: string): string {
  return String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
}

export function sanitizeFilename(raw: string, fallback: string): string {
  const cleaned = String(raw || '')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 120);
  return cleaned || fallback;
}

export interface ParsedDataUrl {
  bytes: Uint8Array;
  contentType: string;
  extension: string;
}

export function parseDataUrl(
  dataUrl: string,
  allowPdf = false,
  maxBytes = MAX_UPLOAD_BYTES
): { ok: true; value: ParsedDataUrl } | { ok: false; error: string; status?: number } {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) {
    return { ok: false, error: 'Invalid data URL', status: 400 };
  }
  const match = dataUrl.match(/^data:([a-zA-Z0-9.+/-]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) {
    return { ok: false, error: 'Unsupported data URL encoding', status: 400 };
  }
  const contentType = match[1].toLowerCase();
  const allowlist = allowPdf ? ALLOWED_ASSET_MIMES : ALLOWED_IMAGE_MIMES;
  const extension = allowlist[contentType];
  if (!extension) {
    return { ok: false, error: `Unsupported file type: ${contentType}`, status: 400 };
  }
  const b64 = match[2].replace(/\s+/g, '');
  // Fast pre-check before calling atob() on an oversized payload
  const estimatedBytes = Math.floor((b64.length * 3) / 4);
  if (estimatedBytes > maxBytes + 1024) {
    const mb = (maxBytes / (1024 * 1024)).toFixed(maxBytes % (1024 * 1024) === 0 ? 0 : 1);
    return { ok: false, error: `File exceeds maximum allowed size (${mb} MB).`, status: 413 };
  }
  let binary: string;
  try {
    binary = atob(b64);
  } catch {
    return { ok: false, error: 'Malformed base64 payload', status: 400 };
  }
  if (binary.length === 0) {
    return { ok: false, error: 'Empty file payload', status: 400 };
  }
  if (binary.length > maxBytes) {
    const mb = (maxBytes / (1024 * 1024)).toFixed(maxBytes % (1024 * 1024) === 0 ? 0 : 1);
    return { ok: false, error: `File exceeds maximum allowed size (${mb} MB).`, status: 413 };
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { ok: true, value: { bytes, contentType, extension } };
}
