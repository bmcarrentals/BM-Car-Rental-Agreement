import {
  checkRateLimit,
  clearRateLimit,
  jsonResponse,
  recordFailedAttempt,
} from '../../_lib/auth';
import { computeEffectiveLinkStatus } from '../../_lib/agreements';
import { sha256Hex } from '../../_lib/crypto';
import {
  createCustomerSession,
  verifyAccessCodeHmac,
  writeAuditLog,
} from '../../_lib/security';
import type { CustomerAccessLinkRow, PagesFunctionContext } from '../../_lib/types';

const LOCK_DURATION_MS = 30 * 60 * 1000; // 30 minutes temporary lock

export const onRequestPost = async (context: PagesFunctionContext): Promise<Response> => {
  try {
    const rate = await checkRateLimit(context.request, context.env, 'customer_verify');
    if (!rate.allowed) {
      return jsonResponse(
        { error: 'Too many verification attempts. Please wait and try again later.' },
        429,
        { 'Retry-After': String(rate.retryAfterSec || 900) }
      );
    }

    let body: Record<string, unknown> = {};
    try {
      body = (await context.request.json()) as Record<string, unknown>;
    } catch {
      return jsonResponse({ error: 'Invalid JSON request body' }, 400);
    }

    const rawToken = String(body.token || '').trim();
    const code = String(body.code || '').replace(/\D/g, '');
    if (rawToken.length < 16 || rawToken.length > 128) {
      await recordFailedAttempt(context.request, context.env, 'customer_verify');
      return jsonResponse({ error: 'Invalid agreement link.' }, 404);
    }
    if (code.length !== 4) {
      return jsonResponse({ error: 'Please enter the 4-digit access code.' }, 400);
    }

    const tokenHash = await sha256Hex(rawToken);
    const link = await context.env.DB.prepare(
      'SELECT * FROM customer_access_links WHERE token_hash = ? LIMIT 1'
    )
      .bind(tokenHash)
      .first<CustomerAccessLinkRow>();

    if (!link) {
      await recordFailedAttempt(context.request, context.env, 'customer_verify');
      return jsonResponse({ error: 'Invalid agreement link or access code.' }, 404);
    }

    const effective = computeEffectiveLinkStatus(link);
    if (effective === 'revoked') {
      return jsonResponse({ error: 'This access link has been revoked.' }, 410);
    }
    if (effective === 'expired') {
      return jsonResponse({ error: 'This access link has expired.' }, 410);
    }
    if (effective === 'locked') {
      return jsonResponse(
        { error: 'Access is locked due to too many incorrect attempts. Contact BM Car Rental.' },
        423
      );
    }
    if (new Date(link.code_expires_at).getTime() <= Date.now()) {
      return jsonResponse(
        { error: 'This access code has expired. Please request a new code from BM Car Rental.' },
        410
      );
    }

    const valid = await verifyAccessCodeHmac(
      context.env,
      link.id,
      link.code_salt,
      code,
      link.code_hmac
    );

    const now = new Date();
    const nowIso = now.toISOString();

    if (!valid) {
      await recordFailedAttempt(context.request, context.env, 'customer_verify');
      const lockedUntilCandidate = new Date(now.getTime() + LOCK_DURATION_MS).toISOString();

      await context.env.DB.prepare(
        `UPDATE customer_access_links
         SET failed_attempts = failed_attempts + 1,
             status = CASE WHEN failed_attempts + 1 >= max_attempts THEN 'locked' ELSE status END,
             locked_until = CASE WHEN failed_attempts + 1 >= max_attempts THEN ? ELSE locked_until END,
             updated_at = ?
         WHERE id = ? AND status = 'active'`
      )
        .bind(lockedUntilCandidate, nowIso, link.id)
        .run();

      const updatedLink = await context.env.DB.prepare(
        'SELECT failed_attempts, max_attempts, status FROM customer_access_links WHERE id = ? LIMIT 1'
      )
        .bind(link.id)
        .first<{ failed_attempts: number; max_attempts: number; status: string }>();

      const nextFails = Number(updatedLink?.failed_attempts ?? link.failed_attempts + 1);
      const maxAttempts = Number(updatedLink?.max_attempts ?? link.max_attempts);
      const shouldLock = updatedLink?.status === 'locked' || nextFails >= maxAttempts;

      await writeAuditLog(context.env, context.request, {
        eventType: shouldLock ? 'customer_access_locked' : 'customer_verify_failed',
        actorType: 'customer',
        agreementId: link.agreement_id,
        details: { failedAttempts: nextFails, maxAttempts },
      });

      if (shouldLock) {
        return jsonResponse(
          {
            error: 'Access locked after too many incorrect codes. Please contact BM Car Rental.',
            status: 'locked',
            remainingAttempts: 0,
          },
          423
        );
      }

      const remaining = Math.max(0, maxAttempts - nextFails);
      return jsonResponse(
        {
          error: `Incorrect 4-digit access code. ${remaining} ${remaining === 1 ? 'attempt' : 'attempts'} remaining.`,
          remainingAttempts: remaining,
        },
        401
      );
    }

    await clearRateLimit(context.request, context.env, 'customer_verify');
    const session = await createCustomerSession(
      context.request,
      context.env,
      link.id,
      link.agreement_id,
      link.expires_at
    );

    await writeAuditLog(context.env, context.request, {
      eventType: 'customer_verify_success',
      actorType: 'customer',
      agreementId: link.agreement_id,
      details: { revisionNo: link.revision_no },
    });

    return jsonResponse(
      {
        ok: true,
        customerSessionToken: session.rawToken,
        expiresAt: session.expiresAt,
      },
      200,
      { 'Set-Cookie': session.cookie }
    );
  } catch (err) {
    console.error('customer verify error:', err);
    return jsonResponse({ error: 'Verification failed. Please try again.' }, 500);
  }
};
