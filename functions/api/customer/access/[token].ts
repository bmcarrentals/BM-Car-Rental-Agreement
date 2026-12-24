import { jsonResponse } from '../../../_lib/auth';
import { computeEffectiveLinkStatus } from '../../../_lib/agreements';
import { sha256Hex } from '../../../_lib/crypto';
import { getOrInitAppSettings } from '../../../_lib/security';
import type { CustomerAccessLinkRow, PagesFunctionContext } from '../../../_lib/types';

/**
 * Returns ONLY minimal link validity & company contact details.
 * ZERO customer names, addresses, vehicle details, charges, or signatures are ever exposed here.
 */
export const onRequestGet = async (
  context: PagesFunctionContext<{ token: string }>
): Promise<Response> => {
  try {
    const rawToken = String(context.params.token || '').trim();
    const settings = await getOrInitAppSettings(context.env);
    const company = {
      name: settings.company_name,
      nameAr: settings.company_name_ar,
      phone: settings.company_phone,
      email: settings.company_email,
    };

    if (rawToken.length < 16 || rawToken.length > 128) {
      return jsonResponse({ valid: false, status: 'invalid', company, error: 'This agreement link is invalid.' }, 404);
    }

    const tokenHash = await sha256Hex(rawToken);
    const link = await context.env.DB.prepare(
      'SELECT * FROM customer_access_links WHERE token_hash = ? LIMIT 1'
    )
      .bind(tokenHash)
      .first<CustomerAccessLinkRow>();

    if (!link) {
      return jsonResponse({ valid: false, status: 'invalid', company, error: 'This agreement link is invalid or has expired.' }, 404);
    }

    const effective = computeEffectiveLinkStatus(link);
    if (effective === 'revoked') {
      return jsonResponse({ valid: false, status: 'revoked', company, error: 'This agreement access link has been revoked by BM Car Rental.' }, 410);
    }
    if (effective === 'expired') {
      return jsonResponse({ valid: false, status: 'expired', company, expiresAt: link.expires_at, error: 'This agreement access link has expired. Please contact BM Car Rental for a new link.' }, 410);
    }
    if (effective === 'locked') {
      return jsonResponse({
        valid: false,
        status: 'locked',
        company,
        lockedUntil: link.locked_until,
        error: 'This access link has been locked due to too many incorrect attempts. Please contact BM Car Rental.',
      }, 423);
    }

    return jsonResponse({
      valid: true,
      status: effective, // 'active' or 'signed' (still requires 4-digit code to view/download PDF!)
      expiresAt: link.expires_at,
      remainingAttempts: Math.max(0, link.max_attempts - link.failed_attempts),
      company,
    });
  } catch (err) {
    console.error('customer access lookup error:', err);
    return jsonResponse({ valid: false, error: 'Unable to check agreement access.' }, 500);
  }
};
