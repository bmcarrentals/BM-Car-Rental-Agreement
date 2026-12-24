import { isCsrfValid, jsonResponse } from '../../_lib/auth';
import {
  cleanupAssetIds,
  cleanupAssetRows,
  saveCustomerCivilIdImagesToKV,
  saveRemoteSignatureToKV,
  toCustomerVerifiedAgreement,
} from '../../_lib/agreements';
import { generateId } from '../../_lib/crypto';
import {
  getClientIpHint,
  requireCustomerSession,
  writeAuditLog,
} from '../../_lib/security';
import type { AgreementRow, CustomerAccessLinkRow, PagesFunctionContext } from '../../_lib/types';

export const onRequestPost = async (context: PagesFunctionContext): Promise<Response> => {
  const auth = await requireCustomerSession(context.request, context.env);
  if (!auth.ok) return auth.response;
  if (!isCsrfValid(context.request, context.env)) {
    return jsonResponse({ error: 'Invalid request origin.' }, 403);
  }

  try {
    let body: Record<string, unknown> = {};
    try {
      body = (await context.request.json()) as Record<string, unknown>;
    } catch {
      return jsonResponse({ error: 'Invalid JSON request body' }, 400);
    }

    const hirerSignature = String(body.hirerSignature || '');
    const hirerName = String(body.hirerName || '').trim().slice(0, 160);
    const agreedTerms = Boolean(body.agreedTerms);
    const leftDocumentOption = ['id_card', 'passport', 'none'].includes(
      String(body.leftDocumentOption || '')
    )
      ? String(body.leftDocumentOption)
      : undefined;

    if (!hirerSignature.startsWith('data:image/')) {
      return jsonResponse({ error: 'A valid signature image is required.' }, 400);
    }
    if (!agreedTerms) {
      return jsonResponse({ error: 'Please confirm you accept the rental terms.' }, 400);
    }

    const [agreementRow, linkRow] = await Promise.all([
      context.env.DB.prepare('SELECT * FROM agreements WHERE id = ? LIMIT 1')
        .bind(auth.session.agreement_id)
        .first<AgreementRow>(),
      context.env.DB.prepare('SELECT * FROM customer_access_links WHERE id = ? LIMIT 1')
        .bind(auth.session.access_link_id)
        .first<CustomerAccessLinkRow>(),
    ]);

    if (!agreementRow || !linkRow) {
      return jsonResponse({ error: 'Agreement not found.' }, 404);
    }

    // Prevent repeat signing or overwriting an already-submitted signature
    if (linkRow.signed_at || linkRow.status === 'signed') {
      return jsonResponse(
        { error: 'This agreement has already been signed. Contact BM Car Rental if a revision is required.' },
        409
      );
    }

    let existingData: Record<string, unknown> = {};
    try {
      existingData = JSON.parse(agreementRow.data_json) as Record<string, unknown>;
    } catch {
      existingData = {};
    }

    // Optional Civil ID front/back uploads submitted together with the customer signature
    let savedDocs: {
      docImages: Array<Record<string, unknown>>;
      uploadedSides: Array<'id_front' | 'id_back'>;
      createdAssetIds: string[];
      replacedAssets: Array<{ id: string; kv_key: string }>;
    } | null = null;
    if (Array.isArray(body.docImages) && body.docImages.length > 0) {
      const docResult = await saveCustomerCivilIdImagesToKV(
        context.env,
        agreementRow.id,
        existingData.docImages,
        body.docImages
      );
      if ('error' in docResult) {
        return jsonResponse({ error: docResult.error }, docResult.status || 400);
      }
      savedDocs = docResult;
    }

    const storedSig = await saveRemoteSignatureToKV(context.env, agreementRow.id, hirerSignature);
    if ('error' in storedSig) {
      if (savedDocs) {
        await cleanupAssetIds(context.env, savedDocs.createdAssetIds);
      }
      return jsonResponse({ error: storedSig.error }, storedSig.status || 400);
    }

    const now = new Date().toISOString();

    // Customers may ONLY add their signature, acceptance name, optional Civil ID front/back, and left-doc choice.
    // Rates, vehicle, dates, charges, company info, and terms remain untouched!
    existingData.hirerSignature = storedSig.url;
    if (savedDocs) {
      existingData.docImages = savedDocs.docImages;
    }
    if (hirerName) existingData.hirerName = hirerName;
    if (leftDocumentOption) existingData.leftDocumentOption = leftDocumentOption;
    existingData.status = 'signed';
    existingData.signedAt = now;
    existingData.updatedAt = now;

    // Atomically lock link to 'signed'
    const linkUpdate = await context.env.DB.prepare(
      `UPDATE customer_access_links
       SET status = 'signed', signed_at = ?, updated_at = ?
       WHERE id = ? AND signed_at IS NULL AND status = 'active'`
    )
      .bind(now, now, linkRow.id)
      .run();

    if (!linkUpdate.meta?.changes) {
      if (savedDocs) {
        await cleanupAssetIds(context.env, savedDocs.createdAssetIds);
      }
      await cleanupAssetIds(context.env, [storedSig.assetId]);
      return jsonResponse({ error: 'This agreement has already been signed.' }, 409);
    }

    await context.env.DB.prepare(
      `UPDATE agreements
       SET data_json = ?, status = 'signed', signed_at = ?, sign_token_used_at = ?, updated_at = ?
       WHERE id = ?`
    )
      .bind(JSON.stringify(existingData), now, now, now, agreementRow.id)
      .run();

    // Clean up replaced Civil ID slot assets only after D1 commit succeeds
    if (savedDocs && savedDocs.replacedAssets.length > 0) {
      await cleanupAssetRows(context.env, savedDocs.replacedAssets);
    }

    await context.env.DB.prepare(
      `INSERT INTO agreement_signatures (id, agreement_id, access_link_id, revision_no, signer_role, signer_name, asset_id, signed_at, ip_hint, user_agent)
       VALUES (?, ?, ?, ?, 'hirer', ?, ?, ?, ?, ?)`
    )
      .bind(
        generateId('sig'),
        agreementRow.id,
        linkRow.id,
        linkRow.revision_no,
        hirerName || String(existingData.renterName || ''),
        storedSig.assetId,
        now,
        getClientIpHint(context.request),
        (context.request.headers.get('User-Agent') || '').slice(0, 240)
      )
      .run();

    await writeAuditLog(context.env, context.request, {
      eventType: 'signature_submitted',
      actorType: 'customer',
      agreementId: agreementRow.id,
      details: {
        agreementNumber: agreementRow.agreement_number,
        revisionNo: linkRow.revision_no,
        uploadedIdSides: savedDocs ? savedDocs.uploadedSides.join(',') : '',
      },
    });

    const [updatedAgreement, updatedLink] = await Promise.all([
      context.env.DB.prepare('SELECT * FROM agreements WHERE id = ? LIMIT 1')
        .bind(agreementRow.id)
        .first<AgreementRow>(),
      context.env.DB.prepare('SELECT * FROM customer_access_links WHERE id = ? LIMIT 1')
        .bind(linkRow.id)
        .first<CustomerAccessLinkRow>(),
    ]);

    return jsonResponse({
      ok: true,
      agreement:
        updatedAgreement && updatedLink
          ? toCustomerVerifiedAgreement(updatedAgreement, updatedLink)
          : null,
    });
  } catch (err) {
    console.error('customer sign submit error:', err);
    return jsonResponse({ error: 'Could not submit signature. Please try again.' }, 500);
  }
};
