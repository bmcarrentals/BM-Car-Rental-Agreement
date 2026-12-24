import { jsonResponse } from '../../../_lib/auth';
import { getKvBinaryWithRetry } from '../../../_lib/agreements';
import { sanitizeFilename, sanitizeId } from '../../../_lib/crypto';
import { requireCustomerSession } from '../../../_lib/security';
import type { AssetRow, PagesFunctionContext } from '../../../_lib/types';

export const onRequestGet = async (
  context: PagesFunctionContext<{ assetId: string }>
): Promise<Response> => {
  const auth = await requireCustomerSession(context.request, context.env);
  if (!auth.ok) return auth.response;

  try {
    const assetId = sanitizeId(context.params.assetId);
    const row = await context.env.DB.prepare(
      `SELECT * FROM agreement_assets
       WHERE id = ? AND agreement_id = ?
         AND kind IN ('hirer_signature', 'handover_signature', 'receipt_signature')
       LIMIT 1`
    )
      .bind(assetId, auth.session.agreement_id)
      .first<AssetRow>();

    if (!row) {
      return jsonResponse({ error: 'Asset not found.' }, 404);
    }

    const object = await getKvBinaryWithRetry(context.env, row.kv_key);
    if (!object) {
      return jsonResponse(
        { error: 'Image is temporarily unavailable or missing from storage.' },
        404
      );
    }

    return new Response(object.value, {
      status: 200,
      headers: {
        'Content-Type': row.content_type || 'image/png',
        'Cache-Control': 'private, no-store, no-cache, must-revalidate',
        'X-Content-Type-Options': 'nosniff',
        'X-Robots-Tag': 'noindex, nofollow',
        'Content-Disposition': `inline; filename="${sanitizeFilename(row.original_name, 'signature.png')}"`,
        'Referrer-Policy': 'no-referrer',
      },
    });
  } catch (err) {
    console.error('customer asset proxy error:', err);
    return jsonResponse({ error: 'Could not load image.' }, 500);
  }
};
