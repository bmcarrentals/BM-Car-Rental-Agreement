import { jsonResponse, requireStaff } from '../../../../_lib/auth';
import { sanitizeFilename, sanitizeId } from '../../../../_lib/crypto';
import type { AssetRow, PagesFunctionContext } from '../../../../_lib/types';

export const onRequestGet = async (
  context: PagesFunctionContext<{ id: string; assetId: string }>
): Promise<Response> => {
  const auth = await requireStaff(context.request, context.env);
  if (!auth.ok) return auth.response;

  try {
    const agreementId = sanitizeId(context.params.id);
    const assetId = sanitizeId(context.params.assetId);

    const row = await context.env.DB.prepare(
      'SELECT * FROM agreement_assets WHERE id = ? AND agreement_id = ? LIMIT 1'
    )
      .bind(assetId, agreementId)
      .first<AssetRow>();

    if (!row) {
      return jsonResponse({ error: 'Asset not found' }, 404);
    }

    const object = await context.env.BM_R2.get(row.r2_key);
    if (!object) {
      return jsonResponse({ error: 'Asset object missing from storage' }, 404);
    }

    const safeFilename = sanitizeFilename(row.original_name, `${row.kind}`);
    const headers = new Headers({
      'Content-Type': row.content_type || object.httpMetadata?.contentType || 'application/octet-stream',
      'Cache-Control': 'private, no-store, no-cache, must-revalidate',
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': `inline; filename="${safeFilename}"`,
      'Referrer-Policy': 'no-referrer',
    });

    return new Response(object.body, { status: 200, headers });
  } catch (err) {
    console.error('asset proxy error:', err);
    return jsonResponse({ error: 'Could not retrieve file.' }, 500);
  }
};
