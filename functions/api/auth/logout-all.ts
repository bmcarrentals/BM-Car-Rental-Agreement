import { appendClearSessionCookies, jsonResponse, requireStaff } from '../../_lib/auth';
import { revokeAllStaffSessions, writeAuditLog } from '../../_lib/security';
import type { PagesFunctionContext } from '../../_lib/types';

export const onRequestPost = async (context: PagesFunctionContext): Promise<Response> => {
  const auth = await requireStaff(context.request, context.env);
  if (!auth.ok) return auth.response;

  try {
    const revokedCount = await revokeAllStaffSessions(context.env, auth.user.id);
    await writeAuditLog(context.env, context.request, {
      eventType: 'staff_logout_all_devices',
      actorType: 'staff',
      actorId: auth.user.id,
      details: { revokedCount },
    });
    return appendClearSessionCookies(
      jsonResponse({ ok: true, signedOut: true, revokedCount }, 200),
      context.request
    );
  } catch (err) {
    console.error('logout-all error:', err);
    return jsonResponse(
      { ok: false, error: 'Could not sign out of all devices. Please try again.' },
      500
    );
  }
};
