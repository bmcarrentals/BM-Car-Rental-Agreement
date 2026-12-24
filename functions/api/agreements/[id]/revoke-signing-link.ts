import { jsonResponse, requireStaff } from '../../../_lib/auth';
import { sanitizeId } from '../../../_lib/crypto';
import { revokeCustomerSessionsForAgreement, writeAuditLog } from '../../../_lib/security';
import type { PagesFunctionContext } from '../../../_lib/types';

export const onRequestPost = async (
  context: PagesFunctionContext<{ id: string }>
): Promise<Response> => {
  const auth = await requireStaff(context.request, context.env);
  if (!auth.ok) return auth.response;

  try {
    const id = sanitizeId(context.params.id);
    const now = new Date().toISOString();

    const exists = await context.env.DB.prepare('SELECT id, agreement_number FROM agreements WHERE id = ? LIMIT 1')
      .bind(id)
      .first<{ id: string; agreement_number: string }>();
    if (!exists) {
      return jsonResponse({ error: 'Agreement not found' }, 404);
    }

    await context.env.DB.prepare(
      `UPDATE customer_access_links
       SET status = 'revoked', revoked_at = ?, updated_at = ?
       WHERE agreement_id = ? AND status IN ('active', 'locked')`
    )
      .bind(now, now, id)
      .run();

    await revokeCustomerSessionsForAgreement(context.env, id);

    await context.env.DB.prepare(
      `UPDATE agreements
       SET sign_token_hash = NULL, sign_token_revoked_at = ?, updated_at = ?
       WHERE id = ?`
    )
      .bind(now, now, id)
      .run();

    await writeAuditLog(context.env, context.request, {
      eventType: 'customer_access_revoked',
      actorType: 'staff',
      actorId: auth.user.id,
      agreementId: id,
      details: { agreementNumber: exists.agreement_number },
    });

    return jsonResponse({ ok: true, revokedAt: now, accessStatus: 'revoked' });
  } catch (err) {
    console.error('revoke signing link error:', err);
    return jsonResponse({ error: 'Could not revoke customer access.' }, 500);
  }
};
