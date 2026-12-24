import { jsonResponse } from '../_lib/auth';
import type { PagesFunctionContext } from '../_lib/types';

export const onRequestGet = async (context: PagesFunctionContext): Promise<Response> => {
  try {
    await context.env.DB.prepare('SELECT 1 as ok').first();
    const kvBound = Boolean(context.env.BM_KV);
    return jsonResponse({ ok: kvBound, storage: 'd1+kv', kvBound });
  } catch {
    return jsonResponse({ ok: false, error: 'Database unavailable' }, 503);
  }
};
