import { jsonResponse } from '../_lib/auth';
import type { PagesFunctionContext } from '../_lib/types';

export const onRequestGet = async (context: PagesFunctionContext): Promise<Response> => {
  try {
    await context.env.DB.prepare('SELECT 1 as ok').first();
    return jsonResponse({ ok: true, storage: 'd1+r2' });
  } catch {
    return jsonResponse({ ok: false, error: 'Database unavailable' }, 503);
  }
};
