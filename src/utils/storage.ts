import type { FleetVehicle, RentalAgreement, UploadedDocImage, VehicleClass } from '../types/agreement';
import { clearProtectedImageCache } from './protectedImage';

const LOCAL_DRAFT_KEY = 'bm_car_rental_draft_v1';

// In-memory session tokens for iframe/Bearer fallback alongside HttpOnly session cookies.
// Never persisted in localStorage or sessionStorage.
let inMemoryStaffToken: string | null = null;
let inMemoryCustomerToken: string | null = null;

export function setSessionBearerToken(token: string | null): void {
  inMemoryStaffToken = token || null;
}

export function setCustomerBearerToken(token: string | null): void {
  inMemoryCustomerToken = token || null;
}

export function getAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'BM-Car-Rental',
    ...(extra || {}),
  };
  if (inMemoryStaffToken) {
    headers.Authorization = `Bearer ${inMemoryStaffToken}`;
  }
  return headers;
}

export function getCustomerAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'BM-Car-Rental',
    ...(extra || {}),
  };
  if (inMemoryCustomerToken) {
    headers.Authorization = `Bearer ${inMemoryCustomerToken}`;
  }
  return headers;
}

export class ApiError extends Error {
  status: number;
  remainingAttempts?: number;
  accessStatus?: string;
  detail?: string;
  constructor(
    message: string,
    status: number,
    extra?: { remainingAttempts?: number; accessStatus?: string; detail?: string }
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.remainingAttempts = extra?.remainingAttempts;
    this.accessStatus = extra?.accessStatus;
    this.detail = extra?.detail;
  }
}

export interface StaffUser {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'staff';
  isTemporaryPassword?: boolean;
}

export interface CompanyBranding {
  name: string;
  nameAr: string;
  phone: string;
  email?: string;
  defaultLanguage?: 'en' | 'ar';
}

export interface AuthStatusResponse {
  authenticated: boolean;
  passwordNotConfigured?: boolean;
  emailConfigured?: boolean;
  user: StaffUser | null;
  company?: CompanyBranding;
}

export interface AppSettings {
  companyName: string;
  companyNameAr: string;
  companyEmail: string;
  companyPhone: string;
  defaultLanguage: 'en' | 'ar';
  recoveryEmail: string;
  recoveryEmailVerifiedAt?: string | null;
  pendingRecoveryEmail?: string | null;
  pendingRecoveryOldVerified?: boolean;
  sessionTimeoutHours: number;
  defaultSignLinkHours: number;
  customerCodeExpiryHours: number;
  maxCodeAttempts: number;
  passwordChangedAt?: string | null;
  emailConfigured: boolean;
  updatedAt?: string;
}

export interface AuditLogEntry {
  id: string;
  eventType: string;
  actorType: 'staff' | 'customer' | 'system';
  actorId?: string | null;
  agreementId?: string | null;
  details: Record<string, unknown>;
  ipHint?: string;
  createdAt: string;
}

export interface SigningLinkResponse {
  linkId: string;
  token: string;
  accessCode: string;
  expiresAt: string;
  codeExpiresAt: string;
  maxAttempts: number;
  revisionNo: number;
  status: RentalAgreement['status'];
  accessStatus: RentalAgreement['accessStatus'];
  relativePath: string;
}

export interface CustomerLinkStatus {
  valid: boolean;
  status: 'active' | 'signed' | 'expired' | 'revoked' | 'locked' | 'invalid';
  expiresAt?: string;
  lockedUntil?: string;
  remainingAttempts?: number;
  error?: string;
  company?: CompanyBranding;
}

async function parseJsonSafe(res: Response): Promise<Record<string, unknown>> {
  try {
    const data = await res.json();
    return data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(getAuthHeaders());
  if (init.headers) {
    new Headers(init.headers).forEach((value, key) => headers.set(key, value));
  }
  return fetch(input, { ...init, credentials: 'same-origin', cache: 'no-store', headers });
}

async function customerFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(getCustomerAuthHeaders());
  if (init.headers) {
    new Headers(init.headers).forEach((value, key) => headers.set(key, value));
  }
  return fetch(input, { ...init, credentials: 'same-origin', cache: 'no-store', headers });
}

// Local unsaved draft helpers — strictly for recovering in-progress edits on the device.
export function saveDraftLocally(draft: RentalAgreement): void {
  try {
    localStorage.setItem(LOCAL_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Ignore storage quota limits
  }
}

export function loadDraftLocally(): RentalAgreement | null {
  try {
    const raw = localStorage.getItem(LOCAL_DRAFT_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as RentalAgreement;
  } catch {
    return null;
  }
}

export function clearDraftLocally(): void {
  try {
    localStorage.removeItem(LOCAL_DRAFT_KEY);
  } catch {
    // ignore
  }
}

export function clearAllClientAuthState(): void {
  setSessionBearerToken(null);
  clearProtectedImageCache();
  clearDraftLocally();
}

export function getNextAgreementNumber(list: RentalAgreement[]): string {
  let maxNum = 218;
  for (const item of list) {
    const digits = String(item.agreementNumber || '').replace(/\D/g, '');
    const parsed = parseInt(digits, 10);
    if (Number.isFinite(parsed) && parsed > maxNum) {
      maxNum = parsed;
    }
  }
  return String(maxNum + 1).padStart(4, '0');
}

// ----- Staff Authentication API -----

export async function fetchAuthStatus(): Promise<AuthStatusResponse> {
  const res = await apiFetch('/api/auth/status');
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new ApiError(String(data.error || 'Could not verify session status.'), res.status);
  }
  const authenticated = Boolean(data.authenticated) && Boolean(data.user);
  if (!authenticated) {
    setSessionBearerToken(null);
    clearProtectedImageCache();
  }
  return {
    authenticated,
    passwordNotConfigured: Boolean(data.passwordNotConfigured),
    emailConfigured: Boolean(data.emailConfigured),
    user: authenticated ? (data.user as StaffUser) : null,
    company: data.company as CompanyBranding | undefined,
  };
}

export async function loginStaff(payload: { password: string; email?: string }): Promise<StaffUser> {
  const res = await apiFetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new ApiError(String(data.error || 'Incorrect password.'), res.status);
  }
  if (typeof data.sessionToken === 'string') {
    setSessionBearerToken(data.sessionToken);
  }
  return data.user as StaffUser;
}

type RawHttpResult = {
  ok: boolean;
  status: number;
  data: Record<string, unknown>;
};

function delayMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function postViaXhr(
  url: string,
  headers: Record<string, string>,
  body: string,
  timeoutMs = 10000
): Promise<RawHttpResult> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url, true);
    xhr.withCredentials = true;
    xhr.timeout = timeoutMs;
    for (const [key, value] of Object.entries(headers)) {
      xhr.setRequestHeader(key, value);
    }
    xhr.onload = () => {
      let data: Record<string, unknown> = {};
      try {
        const parsed = xhr.responseText ? JSON.parse(xhr.responseText) : {};
        if (parsed && typeof parsed === 'object') data = parsed as Record<string, unknown>;
      } catch {
        data = {};
      }
      resolve({
        ok: xhr.status >= 200 && xhr.status < 300,
        status: xhr.status,
        data,
      });
    };
    xhr.onerror = () => reject(new Error('Request blocked or network unavailable'));
    xhr.ontimeout = () => reject(new Error('Request timed out'));
    xhr.onabort = () => reject(new Error('Request was aborted'));
    try {
      xhr.send(body);
    } catch (err) {
      reject(err instanceof Error ? err : new Error('Could not send request'));
    }
  });
}

async function postAuthLogout(
  url: string,
  fallbackError: string,
  networkError: string
): Promise<void> {
  const jsonHeaders = getAuthHeaders({ 'Content-Type': 'application/json' });
  const body = '{}';
  let result: RawHttpResult | null = null;
  let lastError: unknown = null;

  // Attempt 1: Standard fetch with timeout + explicit JSON body (matches loginStaff).
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 10000) : null;
  try {
    const res = await apiFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      ...(controller ? { signal: controller.signal } : {}),
    });
    const data = await parseJsonSafe(res);
    result = { ok: res.ok, status: res.status, data };
  } catch (err) {
    lastError = err;
    console.warn(`[logout] fetch failed for ${url}, retrying via XHR:`, err);
  } finally {
    if (timer) clearTimeout(timer);
  }

  // Attempt 2: Same-origin XMLHttpRequest with full auth headers (bypasses broken fetch wrappers / QUIC hiccups).
  if (!result) {
    await delayMs(200);
    try {
      result = await postViaXhr(url, jsonHeaders, body);
    } catch (err) {
      lastError = err;
      console.warn(`[logout] XHR retry failed for ${url}, retrying minimal headers:`, err);
    }
  }

  // Attempt 3: Minimal same-origin XHR relying on HttpOnly cookie + Origin/Sec-Fetch-Site.
  if (!result) {
    await delayMs(200);
    try {
      result = await postViaXhr(url, { 'Content-Type': 'application/json' }, body);
    } catch (err) {
      lastError = err;
      console.error(`[logout] all attempts failed for ${url}:`, err);
    }
  }

  if (!result) {
    const rawDetail =
      lastError instanceof Error && lastError.message
        ? lastError.message.slice(0, 120)
        : '';
    throw new ApiError(networkError, 0, rawDetail ? { detail: rawDetail } : undefined);
  }

  // 401 means the server session is already expired or revoked — proceed to clear client state.
  if (!result.ok && result.status !== 401) {
    throw new ApiError(String(result.data.error || fallbackError), result.status);
  }
  clearAllClientAuthState();
}

export async function logoutStaff(): Promise<void> {
  await postAuthLogout(
    '/api/auth/logout',
    'Could not sign out. Please try again.',
    'Network error while signing out. Check your connection and try again.'
  );
}

export async function logoutAllDevices(): Promise<void> {
  await postAuthLogout(
    '/api/auth/logout-all',
    'Could not sign out of all devices. Please try again.',
    'Network error while signing out of all devices. Check your connection and try again.'
  );
}

export async function requestPasswordReset(email: string): Promise<string> {
  const res = await apiFetch('/api/auth/forgot-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new ApiError(String(data.error || 'Could not send password reset email.'), res.status);
  }
  return String(data.message || 'If that email matches our records, a reset link has been sent.');
}

export async function verifyResetToken(token: string): Promise<{ valid: boolean; error?: string }> {
  const res = await fetch(`/api/auth/reset-password?token=${encodeURIComponent(token)}`, {
    credentials: 'omit',
    headers: { 'X-Requested-With': 'BM-Car-Rental' },
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    return { valid: false, error: String(data.error || 'This reset link is invalid or has expired.') };
  }
  return { valid: Boolean(data.valid) };
}

export async function completePasswordReset(payload: {
  token: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<string> {
  const res = await fetch('/api/auth/reset-password', {
    method: 'POST',
    credentials: 'omit',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'BM-Car-Rental' },
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new ApiError(String(data.error || 'Could not reset password.'), res.status);
  }
  return String(data.message || 'Password updated successfully.');
}

// ----- Settings & Audit Logs API -----

export async function fetchSettings(): Promise<AppSettings> {
  const res = await apiFetch('/api/settings');
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new ApiError(String(data.error || 'Could not load settings.'), res.status);
  }
  return data.settings as AppSettings;
}

export async function updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const res = await apiFetch('/api/settings', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new ApiError(String(data.error || 'Could not save settings.'), res.status);
  }
  return data.settings as AppSettings;
}

export async function requestPasswordChangeCode(payload: {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<{ verificationId: string; maskedEmail: string }> {
  const res = await apiFetch('/api/settings/password/request-code', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new ApiError(String(data.error || 'Could not send verification code.'), res.status);
  }
  return {
    verificationId: String(data.verificationId || ''),
    maskedEmail: String(data.maskedEmail || ''),
  };
}

export async function confirmPasswordChange(payload: {
  verificationId: string;
  code: string;
}): Promise<string> {
  const res = await apiFetch('/api/settings/password/confirm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new ApiError(String(data.error || 'Could not confirm password change.'), res.status);
  }
  clearAllClientAuthState();
  return String(data.message || 'Password updated successfully.');
}

export async function recoveryEmailAction(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  const res = await apiFetch('/api/settings/recovery-email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new ApiError(String(data.error || 'Recovery email update failed.'), res.status);
  }
  return data;
}

export async function fetchAuditLogs(agreementId?: string): Promise<AuditLogEntry[]> {
  const qs = agreementId ? `?agreementId=${encodeURIComponent(agreementId)}` : '';
  const res = await apiFetch(`/api/audit-logs${qs}`);
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new ApiError(String(data.error || 'Could not load audit logs.'), res.status);
  }
  return Array.isArray(data.logs) ? (data.logs as AuditLogEntry[]) : [];
}

// ----- Protected Agreement Management API -----

export async function fetchAgreements(): Promise<RentalAgreement[]> {
  const res = await apiFetch('/api/agreements');
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new ApiError(String(data.error || 'Failed to load agreements from server.'), res.status);
  }
  return Array.isArray(data.agreements) ? (data.agreements as RentalAgreement[]) : [];
}

export async function fetchAgreementById(id: string): Promise<RentalAgreement> {
  const res = await apiFetch(`/api/agreements/${encodeURIComponent(id)}`);
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new ApiError(String(data.error || 'Failed to load agreement from server.'), res.status);
  }
  if (!data.agreement || typeof data.agreement !== 'object') {
    throw new ApiError('Unexpected empty response from server.', 500);
  }
  return data.agreement as RentalAgreement;
}

export async function saveAgreementRecord(agreement: RentalAgreement): Promise<RentalAgreement> {
  const res = await apiFetch('/api/agreements', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(agreement),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new ApiError(String(data.error || 'Failed to save agreement to server.'), res.status);
  }
  if (!data.agreement || typeof data.agreement !== 'object') {
    throw new ApiError('Unexpected empty response from server.', 500);
  }
  return data.agreement as RentalAgreement;
}

export async function deleteAgreementRecord(id: string): Promise<void> {
  const res = await apiFetch(`/api/agreements/${encodeURIComponent(id)}`, { method: 'DELETE' });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new ApiError(String(data.error || 'Failed to delete agreement on server.'), res.status);
  }
}

export async function createSigningLink(
  id: string,
  options?: { expiresInHours?: number; reissueRevision?: boolean }
): Promise<SigningLinkResponse> {
  const res = await apiFetch(`/api/agreements/${encodeURIComponent(id)}/signing-link`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(options || {}),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new ApiError(String(data.error || 'Could not generate customer access link.'), res.status);
  }
  return {
    linkId: String(data.linkId || ''),
    token: String(data.token || ''),
    accessCode: String(data.accessCode || ''),
    expiresAt: String(data.expiresAt || ''),
    codeExpiresAt: String(data.codeExpiresAt || ''),
    maxAttempts: Number(data.maxAttempts || 5),
    revisionNo: Number(data.revisionNo || 1),
    status: (data.status as RentalAgreement['status']) || 'awaiting_signature',
    accessStatus: (data.accessStatus as RentalAgreement['accessStatus']) || 'active',
    relativePath: String(data.relativePath || ''),
  };
}

export async function revokeSigningLink(id: string): Promise<void> {
  const res = await apiFetch(`/api/agreements/${encodeURIComponent(id)}/revoke-signing-link`, {
    method: 'POST',
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new ApiError(String(data.error || 'Could not revoke customer access.'), res.status);
  }
}

// ----- Secure Customer Agreement Access API -----

export async function checkCustomerLinkStatus(token: string): Promise<CustomerLinkStatus> {
  try {
    const res = await fetch(`/api/customer/access/${encodeURIComponent(token)}`, {
      credentials: 'omit',
      headers: { 'X-Requested-With': 'BM-Car-Rental' },
    });
    const data = await parseJsonSafe(res);
    return {
      valid: Boolean(data.valid),
      status: (data.status as CustomerLinkStatus['status']) || (res.ok ? 'active' : 'invalid'),
      expiresAt: data.expiresAt ? String(data.expiresAt) : undefined,
      lockedUntil: data.lockedUntil ? String(data.lockedUntil) : undefined,
      remainingAttempts:
        typeof data.remainingAttempts === 'number' ? data.remainingAttempts : undefined,
      error: data.error ? String(data.error) : undefined,
      company: data.company as CompanyBranding | undefined,
    };
  } catch {
    return {
      valid: false,
      status: 'invalid',
      error: 'Network error. Please check your connection and try again.',
    };
  }
}

export async function verifyCustomerAccessCode(
  token: string,
  code: string
): Promise<{ expiresAt: string }> {
  const res = await customerFetch('/api/customer/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, code }),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new ApiError(String(data.error || 'Verification failed.'), res.status, {
      remainingAttempts:
        typeof data.remainingAttempts === 'number' ? data.remainingAttempts : undefined,
      accessStatus: data.status ? String(data.status) : undefined,
    });
  }
  if (typeof data.customerSessionToken === 'string') {
    setCustomerBearerToken(data.customerSessionToken);
  }
  return { expiresAt: String(data.expiresAt || '') };
}

export async function fetchCustomerAgreement(): Promise<{
  agreement: RentalAgreement;
  canSign: boolean;
}> {
  const res = await customerFetch('/api/customer/agreement');
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new ApiError(String(data.error || 'Please verify your access code.'), res.status);
  }
  return {
    agreement: data.agreement as RentalAgreement,
    canSign: Boolean(data.canSign),
  };
}

export async function submitCustomerSignature(payload: {
  hirerSignature: string;
  hirerName: string;
  leftDocumentOption: RentalAgreement['leftDocumentOption'];
  agreedTerms: boolean;
  docImages?: UploadedDocImage[];
}): Promise<RentalAgreement> {
  const res = await customerFetch('/api/customer/sign', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new ApiError(String(data.error || 'Could not submit signature.'), res.status);
  }
  return data.agreement as RentalAgreement;
}

export async function logoutCustomer(): Promise<void> {
  try {
    await customerFetch('/api/customer/logout', { method: 'POST' });
  } finally {
    setCustomerBearerToken(null);
    clearProtectedImageCache();
  }
}

// ----- Protected Fleet Management API -----

export interface FleetVehiclePayload {
  name: string;
  plateCode: string;
  plateNumber: string;
  colour: string;
  vehicleClass: VehicleClass;
  dailyRateOmr: string;
  weeklyRateOmr: string;
  monthlyRateOmr: string;
  isActive: boolean;
}

export async function fetchFleetVehicles(options?: {
  activeOnly?: boolean;
  q?: string;
}): Promise<FleetVehicle[]> {
  const params = new URLSearchParams();
  if (options?.activeOnly) params.set('activeOnly', 'true');
  if (options?.q) params.set('q', options.q);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await apiFetch(`/api/fleet${qs}`);
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new ApiError(String(data.error || 'Failed to load fleet vehicles.'), res.status);
  }
  return Array.isArray(data.vehicles) ? (data.vehicles as FleetVehicle[]) : [];
}

export async function createFleetVehicle(payload: FleetVehiclePayload): Promise<FleetVehicle> {
  const res = await apiFetch('/api/fleet', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new ApiError(String(data.error || 'Failed to add vehicle.'), res.status);
  }
  return data.vehicle as FleetVehicle;
}

export async function updateFleetVehicle(
  id: string,
  patch: Partial<FleetVehiclePayload> & { archive?: boolean }
): Promise<FleetVehicle> {
  const res = await apiFetch(`/api/fleet/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new ApiError(String(data.error || 'Failed to update vehicle.'), res.status);
  }
  return data.vehicle as FleetVehicle;
}

export async function archiveFleetVehicle(id: string): Promise<void> {
  const res = await apiFetch(`/api/fleet/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new ApiError(String(data.error || 'Failed to archive vehicle.'), res.status);
  }
}
