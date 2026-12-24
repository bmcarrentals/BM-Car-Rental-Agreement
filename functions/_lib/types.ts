// Minimal Cloudflare Pages / D1 / Workers KV ambient types so functions typecheck
// independently of React DOM types without global conflicts.

export interface D1Meta {
  changes?: number;
  last_row_id?: number;
  duration?: number;
}

export interface D1Result<T = Record<string, unknown>> {
  results: T[];
  success: boolean;
  meta?: D1Meta;
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  run<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
  exec(query: string): Promise<{ count: number; duration: number }>;
}

export interface KVGetWithMetadataResult<Value, Metadata = Record<string, unknown>> {
  value: Value | null;
  metadata: Metadata | null;
  cacheStatus?: string | null;
}

export interface KVNamespacePutOptions {
  expiration?: number;
  expirationTtl?: number;
  metadata?: Record<string, unknown>;
}

export interface KVNamespace {
  get(key: string, options: { type: 'arrayBuffer'; cacheTtl?: number }): Promise<ArrayBuffer | null>;
  get(key: string, type: 'arrayBuffer'): Promise<ArrayBuffer | null>;
  get(key: string, type: 'text'): Promise<string | null>;
  getWithMetadata<Metadata = Record<string, unknown>>(
    key: string,
    options: { type: 'arrayBuffer'; cacheTtl?: number }
  ): Promise<KVGetWithMetadataResult<ArrayBuffer, Metadata>>;
  getWithMetadata<Metadata = Record<string, unknown>>(
    key: string,
    type: 'arrayBuffer'
  ): Promise<KVGetWithMetadataResult<ArrayBuffer, Metadata>>;
  put(
    key: string,
    value: string | ArrayBuffer | ArrayBufferView | ReadableStream<Uint8Array>,
    options?: KVNamespacePutOptions
  ): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface Env {
  DB: D1Database;
  BM_KV: KVNamespace;
  /** Required initial temporary admin password (encrypted secret in Cloudflare Pages) */
  INITIAL_ADMIN_PASSWORD?: string;
  /** Legacy alias supported if already configured */
  STAFF_ADMIN_PASSWORD?: string;
  /** Initial registered recovery email for password reset and change approvals */
  RECOVERY_EMAIL?: string;
  /** Legacy alias supported if already configured */
  STAFF_ADMIN_EMAIL?: string;
  /** Server-side HMAC secret key for 4-digit customer access codes and OTP verification */
  ACCESS_CODE_SECRET?: string;
  /** Email delivery configuration: 'brevo' or 'resend' */
  EMAIL_PROVIDER?: string;
  EMAIL_API_KEY?: string;
  BREVO_API_KEY?: string;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  EMAIL_FROM_NAME?: string;
  /** Optional defaults */
  SIGN_TOKEN_TTL_HOURS?: string;
  SESSION_TTL_HOURS?: string;
  APP_ORIGIN?: string;
}

export type PagesFunctionContext<Params extends Record<string, string> = Record<string, string>> = {
  request: Request;
  env: Env;
  params: Params;
  waitUntil(promise: Promise<unknown>): void;
  next(): Promise<Response>;
};

export interface StaffUserRow {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'staff';
  password_hash: string;
  password_salt: string;
  iterations: number;
  is_temporary_password: number;
  created_at: string;
  updated_at: string;
  last_login_at: string | null;
}

export interface SafeStaffUser {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'staff';
  isTemporaryPassword?: boolean;
}

export interface AppSettingsRow {
  id: string;
  company_name: string;
  company_name_ar: string;
  company_email: string;
  company_phone: string;
  default_language: 'en' | 'ar';
  recovery_email: string;
  recovery_email_verified_at: string | null;
  pending_recovery_email: string | null;
  pending_recovery_old_verified_at: string | null;
  session_timeout_hours: number;
  default_sign_link_hours: number;
  customer_code_expiry_hours: number;
  max_code_attempts: number;
  password_changed_at: string | null;
  updated_at: string;
}

export interface CustomerAccessLinkRow {
  id: string;
  agreement_id: string;
  token_hash: string;
  code_hmac: string;
  code_salt: string;
  status: 'active' | 'expired' | 'revoked' | 'locked' | 'signed';
  revision_no: number;
  max_attempts: number;
  failed_attempts: number;
  locked_until: string | null;
  expires_at: string;
  code_expires_at: string;
  revoked_at: string | null;
  signed_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface CustomerSessionRow {
  id: string;
  access_link_id: string;
  agreement_id: string;
  token_hash: string;
  expires_at: string;
  revoked_at: string | null;
  created_at: string;
  user_agent: string | null;
}

export interface AgreementRow {
  id: string;
  agreement_number: string;
  status: 'draft' | 'awaiting_signature' | 'signed' | 'returned';
  renter_name: string;
  telephone: string;
  plate_number: string;
  type_of_vehicle: string;
  from_date: string;
  to_date: string;
  data_json: string;
  sign_token_hash: string | null;
  sign_token_expires_at: string | null;
  sign_token_revoked_at: string | null;
  sign_token_used_at: string | null;
  signed_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface AssetRow {
  id: string;
  agreement_id: string;
  kind: 'hirer_signature' | 'handover_signature' | 'receipt_signature' | 'doc_image' | 'pdf';
  label: string;
  kv_key: string;
  storage_version?: number;
  content_type: string;
  byte_size: number;
  original_name: string;
  created_at: string;
}

export interface FleetVehicleRow {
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
}
