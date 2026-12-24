import {
  appendClearSessionCookies,
  getAuthenticatedStaff,
  isCsrfValid,
  jsonResponse,
  revokeCurrentSession,
} from '../../_lib/auth';
import { writeAuditLog } from '../../_lib/security';
import type { PagesFunctionContext } from '../../_lib/types';

export const onRequestPost = async (context: PagesFunctionContext): Promise<Response> => {
  if (!isCsrfValid(context.request, context.env)) {
    return jsonResponse({ ok: false, error: 'Invalid request origin.' }, 403);
  }

  try {
    const user = await getAuthenticatedStaff(context.request, context.env);
    const revokedCount = await revokeCurrentSession(context.request, context.env);
    if (user) {
      await writeAuditLog(context.env, context.request, {
        eventType: 'staff_logout',
        actorType: 'staff',
        actorId: user.id,
        details: { revokedCount },
      }).catch(() => undefined);
    }
    return appendClearSessionCookies(
      jsonResponse({ ok: true, signedOut: true, revokedCount }, 200),
      context.request
    );
  } catch (err) {
    console.error('auth logout error:', err);
    return jsonResponse(
      { ok: false, error: 'Could not complete sign out on the server. Please try again.' },
      500
    );
  }
};
