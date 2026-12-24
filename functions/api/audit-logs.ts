import { jsonResponse, requireStaff } from '../_lib/auth';
import { sanitizeId } from '../_lib/crypto';
import type { PagesFunctionContext } from '../_lib/types';

export const onRequestGet = async (context: PagesFunctionContext): Promise<Response> => {
  const auth = await requireStaff(context.request, context.env);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(context.request.url);
    const agreementId = sanitizeId(url.searchParams.get('agreementId') || '');
    const limit = Math.min(200, Math.max(10, Number(url.searchParams.get('limit') || 60)));

    const res = agreementId
      ? await context.env.DB.prepare(
          `SELECT id, event_type, actor_type, actor_id, agreement_id, details_json, ip_hint, created_at
           FROM audit_logs WHERE agreement_id = ? ORDER BY created_at DESC LIMIT ?`
        )
          .bind(agreementId, limit)
          .all()
      : await context.env.DB.prepare(
          `SELECT id, event_type, actor_type, actor_id, agreement_id, details_json, ip_hint, created_at
           FROM audit_logs ORDER BY created_at DESC LIMIT ?`
        )
          .bind(limit)
          .all();

    return jsonResponse({
      logs: (res.results || []).map((row) => {
        const r = row as Record<string, unknown>;
        let details: Record<string, unknown> = {};
        try {
          details = JSON.parse(String(r.details_json || '{}'));
        } catch {
          details = {};
        }
        return {
          id: r.id,
          eventType: r.event_type,
          actorType: r.actor_type,
          actorId: r.actor_id,
          agreementId: r.agreement_id,
          details,
          ipHint: r.ip_hint,
          createdAt: r.created_at,
        };
      }),
    });
  } catch (err) {
    console.error('audit logs error:', err);
    return jsonResponse({ error: 'Could not load audit logs.' }, 500);
  }
};
