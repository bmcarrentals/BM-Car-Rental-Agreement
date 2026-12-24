import { clearSessionCookie, jsonResponse, requireStaff } from '../../_lib/auth';
import { revokeAllStaffSessions, writeAuditLog } from '../../_lib/security';
import type { PagesFunctionContext } from '../../_lib/types';

export const onRequestPost = async (context: PagesFunctionContext): Promise<Response> => {
  const auth = await requireStaff(context.request, context.env);
  if (!auth.ok) return auth.response;

  try {
    await revokeAllStaffSessions(context.env);
    await writeAuditLog(context.env, context.request, {
      eventType: 'staff_logout_all_devices',
      actorType: 'staff',
      actorId: auth.user.id,
    });
    return jsonResponse({ ok: true }, 200, { 'Set-Cookie': clearSessionCookie(context.request) });
  } catch (err) {
    console.error('logout-all error:', err);
    return jsonResponse({ error: 'Could not sign out of all devices.' }, 500);
  }
};
