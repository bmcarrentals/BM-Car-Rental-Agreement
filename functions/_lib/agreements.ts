import { generateId, parseDataUrl, sanitizeFilename, sanitizeId } from './crypto';
import type { AgreementRow, AssetRow, CustomerAccessLinkRow, Env } from './types';

type SignatureKind = 'hirer_signature' | 'handover_signature' | 'receipt_signature';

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

async function storeDataUrlInR2(
  env: Env,
  agreementId: string,
  kind: AssetRow['kind'],
  dataUrl: string,
  label: string,
  originalName: string,
  allowPdf = false
): Promise<{ assetId: string; url: string } | { error: string }> {
  const parsed = parseDataUrl(dataUrl, allowPdf);
  if (!parsed.ok) return { error: parsed.error };

  const assetId = generateId('ast');
  const folder = kind === 'doc_image' ? 'docs' : kind === 'pdf' ? 'pdfs' : 'signatures';
  const r2Key = `${folder}/${sanitizeId(agreementId)}/${assetId}.${parsed.value.extension}`;
  const safeName = sanitizeFilename(originalName, `${kind}.${parsed.value.extension}`);

  await env.BM_R2.put(r2Key, parsed.value.bytes, {
    httpMetadata: {
      contentType: parsed.value.contentType,
      cacheControl: 'private, no-store',
    },
    customMetadata: {
      agreementId,
      kind,
      originalName: safeName,
    },
  });

  await env.DB.prepare(
    `INSERT INTO agreement_assets (id, agreement_id, kind, label, r2_key, content_type, byte_size, original_name, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      assetId,
      agreementId,
      kind,
      label.slice(0, 64),
      r2Key,
      parsed.value.contentType,
      parsed.value.bytes.byteLength,
      safeName,
      new Date().toISOString()
    )
    .run();

  return { assetId, url: getAssetProxyUrl(agreementId, assetId) };
}

async function deleteSignatureAssetsOfKind(
  env: Env,
  agreementId: string,
  kind: SignatureKind
): Promise<void> {
  const existing = await env.DB.prepare(
    'SELECT id, r2_key FROM agreement_assets WHERE agreement_id = ? AND kind = ?'
  )
    .bind(agreementId, kind)
    .all<{ id: string; r2_key: string }>();

  for (const row of existing.results || []) {
    await env.BM_R2.delete(row.r2_key).catch(() => undefined);
    await env.DB.prepare('DELETE FROM agreement_assets WHERE id = ?').bind(row.id).run();
  }
}

export async function deleteAllAgreementAssets(env: Env, agreementId: string): Promise<void> {
  const existing = await env.DB.prepare(
    'SELECT r2_key FROM agreement_assets WHERE agreement_id = ?'
  )
    .bind(agreementId)
    .all<{ r2_key: string }>();

  const keys = (existing.results || []).map((r) => r.r2_key).filter(Boolean);
  if (keys.length > 0) {
    await env.BM_R2.delete(keys).catch(() => undefined);
  }
  await env.DB.prepare('DELETE FROM agreement_assets WHERE agreement_id = ?')
    .bind(agreementId)
    .run();
}

export async function offloadBinaryFieldsToR2(
  env: Env,
  agreementId: string,
  payload: Record<string, unknown>
): Promise<{ data: Record<string, unknown> } | { error: string }> {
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
      await deleteSignatureAssetsOfKind(env, agreementId, kind);
      const stored = await storeDataUrlInR2(env, agreementId, kind, val, kind, `${kind}.png`);
      if ('error' in stored) return stored;
      data[field] = stored.url;
    } else if (val === '') {
      await deleteSignatureAssetsOfKind(env, agreementId, kind);
    } else if (!val.startsWith(`/api/agreements/${encodeURIComponent(agreementId)}/assets/`)) {
      data[field] = '';
    }
  }

  if (Array.isArray(data.docImages)) {
    const existingDocAssets = await env.DB.prepare(
      `SELECT id, r2_key FROM agreement_assets WHERE agreement_id = ? AND kind = 'doc_image'`
    )
      .bind(agreementId)
      .all<{ id: string; r2_key: string }>();
    const keptIds = new Set<string>();
    const nextDocs: unknown[] = [];

    for (const rawDoc of data.docImages) {
      if (!rawDoc || typeof rawDoc !== 'object') continue;
      const doc = rawDoc as Record<string, unknown>;
      const dataUrl = typeof doc.dataUrl === 'string' ? doc.dataUrl : '';
      const label = typeof doc.label === 'string' ? doc.label : 'doc';
      const name = typeof doc.name === 'string' ? doc.name : `${label}.jpg`;
      if (dataUrl.startsWith('data:')) {
        const stored = await storeDataUrlInR2(
          env,
          agreementId,
          'doc_image',
          dataUrl,
          label,
          name,
          true
        );
        if ('error' in stored) return stored;
        keptIds.add(stored.assetId);
        nextDocs.push({
          ...doc,
          id: stored.assetId,
          dataUrl: stored.url,
          name: sanitizeFilename(name, `${label}.jpg`),
        });
      } else if (dataUrl.startsWith(`/api/agreements/${encodeURIComponent(agreementId)}/assets/`)) {
        const match = dataUrl.match(/\/assets\/([^/?#]+)$/);
        if (match) keptIds.add(decodeURIComponent(match[1]));
        nextDocs.push(doc);
      }
    }

    for (const row of existingDocAssets.results || []) {
      if (!keptIds.has(row.id)) {
        await env.BM_R2.delete(row.r2_key).catch(() => undefined);
        await env.DB.prepare('DELETE FROM agreement_assets WHERE id = ?').bind(row.id).run();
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
    // Never expose raw uploaded staff ID images back to unauthenticated browser download caches unnecessarily
    docImages: [],
    signToken: '',
    accessStatus: computeEffectiveLinkStatus(link),
    revisionNo: link.revision_no,
    signedAt: link.signed_at || row.signed_at || undefined,
    linkExpiresAt: link.expires_at,
  };
}

export async function saveRemoteSignatureToR2(
  env: Env,
  agreementId: string,
  dataUrl: string
): Promise<{ assetId: string; url: string } | { error: string }> {
  await deleteSignatureAssetsOfKind(env, agreementId, 'hirer_signature');
  return storeDataUrlInR2(
    env,
    agreementId,
    'hirer_signature',
    dataUrl,
    'hirer_signature',
    'hirer_signature.png'
  );
}
