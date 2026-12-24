import {
  MAX_SIGNATURE_BYTES,
  MAX_UPLOAD_BYTES,
  generateId,
  generateToken,
  parseDataUrl,
  sanitizeFilename,
  sanitizeId,
} from './crypto';
import type { AgreementRow, AssetRow, CustomerAccessLinkRow, Env } from './types';

type SignatureKind = 'hirer_signature' | 'handover_signature' | 'receipt_signature';

const STORAGE_VERSION = 1;
const KV_READ_RETRY_DELAYS_MS = [250, 650];

const ALLOWED_STATUSES = new Set(['draft', 'awaiting_signature', 'signed', 'returned']);
const FORBIDDEN_KEYS = new Set([
  '__proto__',
  'constructor',
  'prototype',
  'signToken',
  'sign_token_hash',
  'signTokenHash',
  'accessCode',
  'code_hmac',
]);

export type CustomerAccessStatus =
  | 'none'
  | 'active'
  | 'expired'
  | 'revoked'
  | 'locked'
  | 'signed';

export interface HydratedAgreement {
  id: string;
  agreementNumber: string;
  status: 'draft' | 'awaiting_signature' | 'signed' | 'returned';
  createdAt: string;
  updatedAt: string;
  signedAt?: string;
  signTokenExpiresAt?: string | null;
  signTokenActive: boolean;
  signTokenUsedAt?: string | null;
  accessStatus: CustomerAccessStatus;
  linkCreatedAt?: string | null;
  linkExpiresAt?: string | null;
  revisionNo: number;
  failedAttempts: number;
  maxAttempts: number;
  [key: string]: unknown;
}

export interface StorageError {
  error: string;
  status?: number;
}

export function cleanAgreementPayload(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (FORBIDDEN_KEYS.has(k)) continue;
    out[k] = v;
  }
  return out;
}

export function getAssetProxyUrl(agreementId: string, assetId: string): string {
  return `/api/agreements/${encodeURIComponent(agreementId)}/assets/${encodeURIComponent(assetId)}`;
}

export function getCustomerAssetProxyUrl(assetId: string): string {
  return `/api/customer/assets/${encodeURIComponent(assetId)}`;
}

export function computeEffectiveLinkStatus(link: CustomerAccessLinkRow | null): CustomerAccessStatus {
  if (!link) return 'none';
  if (link.status === 'signed' || link.signed_at) return 'signed';
  if (link.status === 'revoked' || link.revoked_at) return 'revoked';
  const now = Date.now();
  if (link.locked_until && new Date(link.locked_until).getTime() > now) return 'locked';
  if (link.status === 'locked' && (!link.locked_until || new Date(link.locked_until).getTime() > now)) return 'locked';
  if (new Date(link.expires_at).getTime() <= now) return 'expired';
  return 'active';
}

function classifyKvError(err: unknown): StorageError {
  const msg = err instanceof Error ? err.message : String(err || '');
  const lower = msg.toLowerCase();
  if (
    lower.includes('limit') ||
    lower.includes('quota') ||
    lower.includes('429') ||
    lower.includes('too many') ||
    lower.includes('exceeded') ||
    lower.includes('capacity')
  ) {
    return {
      error:
        'Cloudflare KV storage quota or daily Free-plan write limit reached. Remove old agreements or try again later.',
      status: 507,
    };
  }
  if (lower.includes('value length') || lower.includes('too large')) {
    return {
      error: 'Uploaded file is too large for KV storage.',
      status: 413,
    };
  }
  return {
    error: 'Could not save file to Cloudflare KV storage. Please verify the BM_KV binding.',
    status: 503,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Reads an immutable binary object from Workers KV with short bounded retries
 * to handle KV eventual consistency immediately after a write.
 */
export async function getKvBinaryWithRetry(
  env: Env,
  kvKey: string
): Promise<{ value: ArrayBuffer; metadata: Record<string, unknown> | null } | null> {
  if (!env.BM_KV) return null;

  for (let attempt = 0; attempt <= KV_READ_RETRY_DELAYS_MS.length; attempt++) {
    const result = await env.BM_KV.getWithMetadata<Record<string, unknown>>(kvKey, 'arrayBuffer');
    if (result && result.value) {
      return { value: result.value, metadata: result.metadata || null };
    }
    if (attempt < KV_READ_RETRY_DELAYS_MS.length) {
      await sleep(KV_READ_RETRY_DELAYS_MS[attempt]);
    }
  }
  return null;
}

async function storeDataUrlInKV(
  env: Env,
  agreementId: string,
  kind: AssetRow['kind'],
  dataUrl: string,
  label: string,
  originalName: string,
  allowPdf = false
): Promise<{ assetId: string; url: string; contentType: string; sizeBytes: number } | StorageError> {
  if (!env.BM_KV) {
    return {
      error: 'BM_KV storage binding is not configured on this Cloudflare Pages project.',
      status: 503,
    };
  }

  const maxBytes =
    kind === 'doc_image' || kind === 'pdf' ? MAX_UPLOAD_BYTES : MAX_SIGNATURE_BYTES;
  const parsed = parseDataUrl(dataUrl, allowPdf, maxBytes);
  if (!parsed.ok) return { error: parsed.error, status: parsed.status || 400 };

  const assetId = generateId('ast');
  const immutableVersion = generateToken(8);
  const folder = kind === 'doc_image' ? 'docs' : kind === 'pdf' ? 'pdfs' : 'signatures';
  // Immutable versioned key: never overwritten, avoiding KV eventual consistency stale reads
  const kvKey = `v${STORAGE_VERSION}/${folder}/${sanitizeId(agreementId)}/${assetId}/${immutableVersion}.${parsed.value.extension}`;
  const safeName = sanitizeFilename(originalName, `${kind}.${parsed.value.extension}`);
  const nowIso = new Date().toISOString();

  // Copy Uint8Array into a standalone ArrayBuffer compatible with Workers KV
  const exactBuffer = parsed.value.bytes.buffer.slice(
    parsed.value.bytes.byteOffset,
    parsed.value.bytes.byteOffset + parsed.value.bytes.byteLength
  );

  try {
    await env.BM_KV.put(kvKey, exactBuffer as ArrayBuffer, {
      metadata: {
        agreementId,
        kind,
        contentType: parsed.value.contentType,
        originalName: safeName,
        byteSize: parsed.value.bytes.byteLength,
        storageVersion: STORAGE_VERSION,
        uploadedAt: nowIso,
      },
    });
  } catch (err) {
    console.error('KV put failed:', err);
    return classifyKvError(err);
  }

  try {
    await env.DB.prepare(
      `INSERT INTO agreement_assets (id, agreement_id, kind, label, kv_key, storage_version, content_type, byte_size, original_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        assetId,
        agreementId,
        kind,
        label.slice(0, 64),
        kvKey,
        STORAGE_VERSION,
        parsed.value.contentType,
        parsed.value.bytes.byteLength,
        safeName,
        nowIso
      )
      .run();
  } catch (err) {
    // Clean up orphaned KV object if D1 insert fails
    await env.BM_KV.delete(kvKey).catch(() => undefined);
    throw err;
  }

  return {
    assetId,
    url: getAssetProxyUrl(agreementId, assetId),
    contentType: parsed.value.contentType,
    sizeBytes: parsed.value.bytes.byteLength,
  };
}

export async function deleteAllAgreementAssets(env: Env, agreementId: string): Promise<void> {
  const existing = await env.DB.prepare(
    'SELECT kv_key FROM agreement_assets WHERE agreement_id = ?'
  )
    .bind(agreementId)
    .all<{ kv_key: string }>();

  await env.DB.prepare('DELETE FROM agreement_assets WHERE agreement_id = ?')
    .bind(agreementId)
    .run();

  if (env.BM_KV) {
    await Promise.all(
      (existing.results || [])
        .map((r) => r.kv_key)
        .filter(Boolean)
        .map((key) => env.BM_KV.delete(key).catch(() => undefined))
    );
  }
}

export async function offloadBinaryFieldsToKV(
  env: Env,
  agreementId: string,
  payload: Record<string, unknown>
): Promise<{ data: Record<string, unknown> } | StorageError> {
  const data = { ...payload };

  const signatureMap: Array<[string, SignatureKind]> = [
    ['hirerSignature', 'hirer_signature'],
    ['inChargeHandoverSignature', 'handover_signature'],
    ['inChargeReceiptSignature', 'receipt_signature'],
  ];

  for (const [field, kind] of signatureMap) {
    const val = data[field];
    if (typeof val !== 'string') continue;

    if (val.startsWith('data:image/')) {
      const stored = await storeDataUrlInKV(env, agreementId, kind, val, kind, `${kind}.png`);
      if ('error' in stored) return stored;
      // Only remove previous unreferenced signature assets after the new immutable version is committed
      const existingPrev = await env.DB.prepare(
        `SELECT a.id, a.kv_key FROM agreement_assets a
         WHERE a.agreement_id = ? AND a.kind = ? AND a.id != ?
           AND NOT EXISTS (SELECT 1 FROM agreement_signatures s WHERE s.asset_id = a.id)`
      )
        .bind(agreementId, kind, stored.assetId)
        .all<{ id: string; kv_key: string }>();
      for (const row of existingPrev.results || []) {
        await env.DB.prepare('DELETE FROM agreement_assets WHERE id = ?').bind(row.id).run();
        await env.BM_KV?.delete(row.kv_key).catch(() => undefined);
      }
      data[field] = stored.url;
    } else if (val === '') {
      // Only remove signature assets that are not pinned by an audit record
      const unreferenced = await env.DB.prepare(
        `SELECT a.id, a.kv_key FROM agreement_assets a
         WHERE a.agreement_id = ? AND a.kind = ?
           AND NOT EXISTS (SELECT 1 FROM agreement_signatures s WHERE s.asset_id = a.id)`
      )
        .bind(agreementId, kind)
        .all<{ id: string; kv_key: string }>();
      for (const row of unreferenced.results || []) {
        await env.DB.prepare('DELETE FROM agreement_assets WHERE id = ?').bind(row.id).run();
        await env.BM_KV?.delete(row.kv_key).catch(() => undefined);
      }
    } else if (!val.startsWith(`/api/agreements/${encodeURIComponent(agreementId)}/assets/`)) {
      data[field] = '';
    }
  }

  if (Array.isArray(data.docImages)) {
    const ALLOWED_CIVIL_ID_LABELS = new Set(['id_front', 'id_back']);
    const existingDocAssets = await env.DB.prepare(
      `SELECT id, kv_key FROM agreement_assets WHERE agreement_id = ? AND kind = 'doc_image'`
    )
      .bind(agreementId)
      .all<{ id: string; kv_key: string }>();
    const existingAssetIds = new Set((existingDocAssets.results || []).map((r) => r.id));
    const keptIds = new Set<string>();
    const bySlot = new Map<string, Record<string, unknown>>();
    const assetPrefix = `/api/agreements/${encodeURIComponent(agreementId)}/assets/`;

    for (const rawDoc of data.docImages) {
      if (!rawDoc || typeof rawDoc !== 'object' || Array.isArray(rawDoc)) continue;
      const doc = rawDoc as Record<string, unknown>;
      const dataUrl = typeof doc.dataUrl === 'string' ? doc.dataUrl : '';
      const label = typeof doc.label === 'string' ? doc.label.trim() : '';
      const fallbackName = label === 'id_back' ? 'civil-id-back.jpg' : 'civil-id-front.jpg';
      const name = typeof doc.name === 'string' && doc.name.trim() ? doc.name : fallbackName;

      if (dataUrl.startsWith('data:')) {
        if (!ALLOWED_CIVIL_ID_LABELS.has(label)) {
          return {
            error: 'Only Civil ID front and back image uploads are allowed.',
            status: 400,
          };
        }
        // Civil ID uploads strictly accept JPG, PNG, and WebP images (allowPdf = false)
        const stored = await storeDataUrlInKV(
          env,
          agreementId,
          'doc_image',
          dataUrl,
          label,
          name,
          false
        );
        if ('error' in stored) return stored;
        bySlot.set(label, {
          id: stored.assetId,
          label,
          dataUrl: stored.url,
          name: sanitizeFilename(name, fallbackName),
          addedAt: typeof doc.addedAt === 'string' ? doc.addedAt : new Date().toISOString(),
          sizeBytes: stored.sizeBytes,
          contentType: stored.contentType,
        });
      } else if (dataUrl.startsWith(assetPrefix)) {
        const match = dataUrl.match(/\/assets\/([^/?#]+)$/);
        const parsedAssetId = match ? decodeURIComponent(match[1]) : '';
        if (!parsedAssetId || !existingAssetIds.has(parsedAssetId)) continue;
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
    for (const item of nextDocs) {
      if (typeof item.id === 'string') keptIds.add(item.id);
    }

    for (const row of existingDocAssets.results || []) {
      if (!keptIds.has(row.id)) {
        await env.DB.prepare('DELETE FROM agreement_assets WHERE id = ?').bind(row.id).run();
        await env.BM_KV?.delete(row.kv_key).catch(() => undefined);
      }
    }
    data.docImages = nextDocs;
  }

  return { data };
}

export function hydrateAgreementRow(
  row: AgreementRow,
  latestLink?: CustomerAccessLinkRow | null
): HydratedAgreement {
  let parsed: Record<string, unknown> = {};
  try {
    const raw = JSON.parse(row.data_json);
    if (raw && typeof raw === 'object') {
      parsed = cleanAgreementPayload(raw as Record<string, unknown>);
    }
  } catch {
    parsed = {};
  }

  const accessStatus = computeEffectiveLinkStatus(latestLink || null);
  const signTokenActive = accessStatus === 'active';

  return {
    ...parsed,
    id: row.id,
    agreementNumber: row.agreement_number,
    status: row.status,
    renterName: (parsed.renterName as string) ?? row.renter_name,
    telephone: (parsed.telephone as string) ?? row.telephone,
    plateNumber: (parsed.plateNumber as string) ?? row.plate_number,
    typeOfVehicle: (parsed.typeOfVehicle as string) ?? row.type_of_vehicle,
    fromDate: (parsed.fromDate as string) ?? row.from_date,
    toDate: (parsed.toDate as string) ?? row.to_date,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    signedAt: latestLink?.signed_at || row.signed_at || undefined,
    signTokenExpiresAt: latestLink?.expires_at || row.sign_token_expires_at || null,
    signTokenActive,
    signTokenUsedAt: latestLink?.signed_at || row.sign_token_used_at || null,
    accessStatus,
    linkCreatedAt: latestLink?.created_at || null,
    linkExpiresAt: latestLink?.expires_at || null,
    revisionNo: latestLink?.revision_no || 1,
    failedAttempts: latestLink?.failed_attempts || 0,
    maxAttempts: latestLink?.max_attempts || 5,
    signToken: '',
  };
}

export function normalizeStatus(
  raw: unknown,
  fallback: AgreementRow['status'] = 'draft'
): AgreementRow['status'] {
  if (typeof raw === 'string' && ALLOWED_STATUSES.has(raw)) {
    return raw as AgreementRow['status'];
  }
  return fallback;
}

function rewriteAssetUrlForCustomer(url: unknown): string {
  if (typeof url !== 'string' || !url) return '';
  const match = url.match(/\/api\/agreements\/[^/]+\/assets\/([^/?#]+)$/);
  if (!match) return '';
  return getCustomerAssetProxyUrl(decodeURIComponent(match[1]));
}

function extractUploadedIdSides(docImages: unknown): Array<'id_front' | 'id_back'> {
  if (!Array.isArray(docImages)) return [];
  const sides = new Set<'id_front' | 'id_back'>();
  for (const item of docImages) {
    if (!item || typeof item !== 'object') continue;
    const label = String((item as Record<string, unknown>).label || '').trim();
    if (label === 'id_front' || label === 'id_back') {
      sides.add(label);
    }
  }
  return Array.from(sides);
}

/**
 * Customer-scoped read-only contract representation returned ONLY after
 * successful 4-digit access code verification and customer session creation.
 */
export function toCustomerVerifiedAgreement(
  row: AgreementRow,
  link: CustomerAccessLinkRow
): Record<string, unknown> {
  const full = hydrateAgreementRow(row, link);
  return {
    ...full,
    // Re-scope signature URLs to the customer-authorized asset proxy
    hirerSignature: rewriteAssetUrlForCustomer(full.hirerSignature),
    inChargeHandoverSignature: rewriteAssetUrlForCustomer(full.inChargeHandoverSignature),
    inChargeReceiptSignature: rewriteAssetUrlForCustomer(full.inChargeReceiptSignature),
    // Never expose uploaded ID image URLs or bytes back through customer endpoints
    docImages: [],
    uploadedIdSides: extractUploadedIdSides(full.docImages),
    signToken: '',
    accessStatus: computeEffectiveLinkStatus(link),
    revisionNo: link.revision_no,
    signedAt: link.signed_at || row.signed_at || undefined,
    linkExpiresAt: link.expires_at,
  };
}

export async function saveRemoteSignatureToKV(
  env: Env,
  agreementId: string,
  dataUrl: string
): Promise<{ assetId: string; url: string } | StorageError> {
  const stored = await storeDataUrlInKV(
    env,
    agreementId,
    'hirer_signature',
    dataUrl,
    'hirer_signature',
    'hirer_signature.png'
  );
  if ('error' in stored) return stored;

  // Preserve older hirer_signature assets that are referenced in agreement_signatures audit history
  const older = await env.DB.prepare(
    `SELECT a.id, a.kv_key FROM agreement_assets a
     WHERE a.agreement_id = ? AND a.kind = 'hirer_signature' AND a.id != ?
       AND NOT EXISTS (SELECT 1 FROM agreement_signatures s WHERE s.asset_id = a.id)`
  )
    .bind(agreementId, stored.assetId)
    .all<{ id: string; kv_key: string }>();
  for (const row of older.results || []) {
    await env.DB.prepare('DELETE FROM agreement_assets WHERE id = ?').bind(row.id).run();
    await env.BM_KV?.delete(row.kv_key).catch(() => undefined);
  }
  return stored;
}

/**
 * Validates and privately stores optional Civil ID front/back photos submitted by a verified
 * customer during remote signing. Merges by slot so existing staff-uploaded photos on the
 * other side are preserved, and cleans up replaced slot assets only after committing.
 */
export async function saveCustomerCivilIdImagesToKV(
  env: Env,
  agreementId: string,
  existingDocImages: unknown,
  incomingDocImages: unknown
): Promise<
  | {
      docImages: Array<Record<string, unknown>>;
      uploadedSides: Array<'id_front' | 'id_back'>;
      createdAssetIds: string[];
      replacedAssets: Array<{ id: string; kv_key: string }>;
    }
  | StorageError
> {
  const ALLOWED_SLOTS = new Set(['id_front', 'id_back']);
  const bySlot = new Map<string, Record<string, unknown>>();
  if (Array.isArray(existingDocImages)) {
    for (const rawDoc of existingDocImages) {
      if (!rawDoc || typeof rawDoc !== 'object' || Array.isArray(rawDoc)) continue;
      const doc = rawDoc as Record<string, unknown>;
      const label = typeof doc.label === 'string' ? doc.label.trim() : '';
      if (!ALLOWED_SLOTS.has(label)) continue;
      bySlot.set(label, { ...doc, label });
    }
  }

  if (!Array.isArray(incomingDocImages) || incomingDocImages.length === 0) {
    const merged = Array.from(bySlot.values());
    return {
      docImages: merged,
      uploadedSides: [],
      createdAssetIds: [],
      replacedAssets: [],
    };
  }

  if (incomingDocImages.length > 2) {
    return {
      error: 'Only Civil ID front and back image uploads are allowed.',
      status: 400,
    };
  }

  const createdAssetIds: string[] = [];
  const uploadedSides: Array<'id_front' | 'id_back'> = [];
  const replacedSlotLabels = new Set<string>();
  const dedupedIncoming = new Map<string, Record<string, unknown>>();

  for (const rawDoc of incomingDocImages) {
    if (!rawDoc || typeof rawDoc !== 'object' || Array.isArray(rawDoc)) {
      return { error: 'Invalid Civil ID upload payload.', status: 400 };
    }
    const doc = rawDoc as Record<string, unknown>;
    const label = typeof doc.label === 'string' ? doc.label.trim() : '';
    const dataUrl = typeof doc.dataUrl === 'string' ? doc.dataUrl : '';
    if (!ALLOWED_SLOTS.has(label)) {
      return { error: 'Only Civil ID front and back image uploads are allowed.', status: 400 };
    }
    if (!dataUrl.startsWith('data:image/')) {
      return { error: 'Only JPG, PNG, or WebP Civil ID images are allowed.', status: 400 };
    }
    dedupedIncoming.set(label, doc);
  }

  const replacedAssets: Array<{ id: string; kv_key: string }> = [];

  for (const [label, doc] of dedupedIncoming.entries()) {
    const dataUrl = String(doc.dataUrl || '');
    const fallbackName = label === 'id_back' ? 'civil-id-back.jpg' : 'civil-id-front.jpg';
    const name = typeof doc.name === 'string' && doc.name.trim() ? doc.name : fallbackName;
    const stored = await storeDataUrlInKV(
      env,
      agreementId,
      'doc_image',
      dataUrl,
      label,
      name,
      false
    );
    if ('error' in stored) {
      // Clean up any assets created earlier in this request before returning the error
      for (const id of createdAssetIds) {
        const created = await env.DB.prepare('SELECT kv_key FROM agreement_assets WHERE id = ? LIMIT 1')
          .bind(id)
          .first<{ kv_key: string }>();
        await env.DB.prepare('DELETE FROM agreement_assets WHERE id = ?').bind(id).run();
        if (created?.kv_key) await env.BM_KV?.delete(created.kv_key).catch(() => undefined);
      }
      return stored;
    }

    const previousDoc = bySlot.get(label);
    if (previousDoc && typeof previousDoc.id === 'string' && previousDoc.id !== stored.assetId) {
      const prevRow = await env.DB.prepare(
        `SELECT id, kv_key FROM agreement_assets WHERE id = ? AND agreement_id = ? AND kind = 'doc_image' LIMIT 1`
      )
        .bind(previousDoc.id, agreementId)
        .first<{ id: string; kv_key: string }>();
      if (prevRow) replacedAssets.push(prevRow);
    }

    createdAssetIds.push(stored.assetId);
    uploadedSides.push(label as 'id_front' | 'id_back');
    replacedSlotLabels.add(label);

    bySlot.set(label, {
      id: stored.assetId,
      label,
      dataUrl: stored.url,
      name: sanitizeFilename(name, fallbackName),
      addedAt: new Date().toISOString(),
      sizeBytes: stored.sizeBytes,
      contentType: stored.contentType,
    });
  }

  return {
    docImages: Array.from(bySlot.values()),
    uploadedSides,
    createdAssetIds,
    replacedAssets,
  };
}

export async function cleanupAssetRows(
  env: Env,
  rows: Array<{ id: string; kv_key: string }>
): Promise<void> {
  for (const row of rows) {
    await env.DB.prepare('DELETE FROM agreement_assets WHERE id = ?').bind(row.id).run().catch(() => undefined);
    await env.BM_KV?.delete(row.kv_key).catch(() => undefined);
  }
}

export async function cleanupAssetIds(env: Env, assetIds: string[]): Promise<void> {
  for (const id of assetIds) {
    const row = await env.DB.prepare('SELECT id, kv_key FROM agreement_assets WHERE id = ? LIMIT 1')
      .bind(id)
      .first<{ id: string; kv_key: string }>();
    if (row) {
      await env.DB.prepare('DELETE FROM agreement_assets WHERE id = ?').bind(row.id).run().catch(() => undefined);
      await env.BM_KV?.delete(row.kv_key).catch(() => undefined);
    }
  }
}
