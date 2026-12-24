import { jsonResponse } from '../../_lib/auth';
import { sha256Hex } from '../../_lib/crypto';
import { clearCustomerCookie, extractCustomerToken } from '../../_lib/security';
import type { PagesFunctionContext } from '../../_lib/types';

export const onRequestPost = async (context: PagesFunctionContext): Promise<Response> => {
  try {
    const rawToken = extractCustomerToken(context.request);
    if (rawToken) {
      const tokenHash = await sha256Hex(rawToken);
      await context.env.DB.prepare('UPDATE customer_sessions SET revoked_at = ? WHERE token_hash = ?')
        .bind(new Date().toISOString(), tokenHash)
        .run();
    }
  } catch {
    // ignore
  }
  return jsonResponse({ ok: true }, 200, { 'Set-Cookie': clearCustomerCookie(context.request) });
};
