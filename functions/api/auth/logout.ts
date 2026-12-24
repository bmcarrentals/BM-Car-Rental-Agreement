import {
  clearSessionCookie,
  getAuthenticatedStaff,
  jsonResponse,
  revokeCurrentSession,
} from '../../_lib/auth';
import { writeAuditLog } from '../../_lib/security';
import type { PagesFunctionContext } from '../../_lib/types';

export const onRequestPost = async (context: PagesFunctionContext): Promise<Response> => {
  try {
    const user = await getAuthenticatedStaff(context.request, context.env);
    await revokeCurrentSession(context.request, context.env);
    if (user) {
      await writeAuditLog(context.env, context.request, {
        eventType: 'staff_logout',
        actorType: 'staff',
        actorId: user.id,
      });
    }
  } catch (err) {
    console.error('auth logout error:', err);
  }
  return jsonResponse({ ok: true }, 200, { 'Set-Cookie': clearSessionCookie(context.request) });
};
