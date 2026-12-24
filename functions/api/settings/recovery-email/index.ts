import {
  checkRateLimit,
  jsonResponse,
  normalizeEmail,
  recordFailedAttempt,
  requireStaff,
} from '../../../_lib/auth';
import { bytesToHex, generateId, generateNumericCode } from '../../../_lib/crypto';
import {
  buildSecurityNoticeEmail,
  buildVerificationCodeEmail,
  resolveEmailConfig,
  sendEmail,
} from '../../../_lib/email';
import {
  computeAccessCodeHmac,
  getOrInitAppSettings,
  verifyAccessCodeHmac,
  writeAuditLog,
} from '../../../_lib/security';
import type { PagesFunctionContext } from '../../../_lib/types';

const OTP_TTL_MINUTES = 10;

interface VerifRow {
  id: string;
  purpose: string;
  target_email: string;
  code_hmac: string;
  code_salt: string;
  payload_json: string | null;
  attempts: number;
  max_attempts: number;
  expires_at: string;
  used_at: string | null;
  invalidated_at: string | null;
}

export const onRequestPost = async (context: PagesFunctionContext): Promise<Response> => {
  const auth = await requireStaff(context.request, context.env);
  if (!auth.ok) return auth.response;

  if (!resolveEmailConfig(context.env)) {
    return jsonResponse(
      { error: 'Email delivery is not configured on the server. Cannot verify recovery email changes.' },
      503
    );
  }

  try {
    let body: Record<string, unknown> = {};
    try {
      body = (await context.request.json()) as Record<string, unknown>;
    } catch {
      return jsonResponse({ error: 'Invalid JSON request body' }, 400);
    }

    const action = String(body.action || '');
    const settings = await getOrInitAppSettings(context.env);
    const now = new Date();
    const nowIso = now.toISOString();

    if (action === 'request_old') {
      const rate = await checkRateLimit(context.request, context.env, 'recovery_email_req');
      if (!rate.allowed) {
        return jsonResponse(
          { error: 'Too many verification email requests. Please wait and try again later.' },
          429,
          { 'Retry-After': String(rate.retryAfterSec || 900) }
        );
      }
      const newEmail = normalizeEmail(String(body.newEmail || ''));
      if (!newEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) {
        return jsonResponse({ error: 'Please enter a valid new recovery email address.' }, 400);
      }
      const oldEmail = normalizeEmail(settings.recovery_email);
      if (!oldEmail) {
        return jsonResponse({ error: 'No existing recovery email is configured.' }, 400);
      }
      if (newEmail === oldEmail) {
        return jsonResponse({ error: 'New email must differ from the current recovery email.' }, 400);
      }
      await recordFailedAttempt(context.request, context.env, 'recovery_email_req');

      const id = generateId('evf');
      const code = generateNumericCode(6);
      const saltHex = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
      const codeHmac = await computeAccessCodeHmac(context.env, id, saltHex, code);
      if (!codeHmac) {
        return jsonResponse({ error: 'ACCESS_CODE_SECRET is not configured on the server.' }, 503);
      }

      await context.env.DB.prepare(
        `UPDATE email_verifications SET invalidated_at = ?
         WHERE user_id = ? AND purpose IN ('recovery_email_old', 'recovery_email_new') AND used_at IS NULL`
      )
        .bind(nowIso, auth.user.id)
        .run();

      await context.env.DB.prepare(
        `INSERT INTO email_verifications (id, user_id, purpose, target_email, code_hmac, code_salt, payload_json, expires_at, created_at)
         VALUES (?, ?, 'recovery_email_old', ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          id,
          auth.user.id,
          oldEmail,
          codeHmac,
          saltHex,
          JSON.stringify({ newEmail }),
          new Date(now.getTime() + OTP_TTL_MINUTES * 60 * 1000).toISOString(),
          nowIso
        )
        .run();

      await context.env.DB.prepare(
        `UPDATE app_settings SET pending_recovery_email = ?, pending_recovery_old_verified_at = NULL, updated_at = ? WHERE id = 'default'`
      )
        .bind(newEmail, nowIso)
        .run();

      const tpl = buildVerificationCodeEmail(
        'Confirm Ownership of Current Recovery Email',
        code,
        OTP_TTL_MINUTES
      );
      const sent = await sendEmail(context.env, {
        to: oldEmail,
        subject: 'BM Car Rental — Verify Current Recovery Email',
        title: tpl.title,
        bodyHtml: tpl.bodyHtml,
        text: tpl.text,
      });
      if (!sent.ok) {
        return jsonResponse({ error: sent.error || 'Could not send verification email.' }, 503);
      }

      return jsonResponse({
        ok: true,
        step: 'verify_old',
        verificationId: id,
        maskedEmail: oldEmail.replace(/(^.).*(@.*$)/, '$1***$2'),
      });
    }

    if (action === 'verify_old') {
      const verificationId = String(body.verificationId || '');
      const code = String(body.code || '').replace(/\D/g, '');
      const row = await context.env.DB.prepare(
        `SELECT * FROM email_verifications WHERE id = ? AND user_id = ? AND purpose = 'recovery_email_old' LIMIT 1`
      )
        .bind(verificationId, auth.user.id)
        .first<VerifRow>();

      if (!row || row.used_at || row.invalidated_at || new Date(row.expires_at).getTime() <= Date.now()) {
        return jsonResponse({ error: 'Verification code is invalid or expired.' }, 410);
      }
      if (row.attempts >= row.max_attempts) {
        return jsonResponse({ error: 'Maximum incorrect attempts reached. Please request a new code.' }, 429);
      }
      if (code.length !== 6) {
        return jsonResponse({ error: 'Please enter the 6-digit verification code.' }, 400);
      }
      const ok = await verifyAccessCodeHmac(context.env, row.id, row.code_salt, code, row.code_hmac);
      if (!ok) {
        const nextAttempts = row.attempts + 1;
        await context.env.DB.prepare(
          `UPDATE email_verifications
           SET attempts = attempts + 1,
               invalidated_at = CASE WHEN attempts + 1 >= max_attempts THEN ? ELSE invalidated_at END
           WHERE id = ? AND used_at IS NULL AND invalidated_at IS NULL`
        )
          .bind(nowIso, row.id)
          .run();
        await writeAuditLog(context.env, context.request, {
          eventType: 'recovery_email_old_code_failed',
          actorType: 'staff',
          actorId: auth.user.id,
          details: { attempts: nextAttempts },
        });
        return jsonResponse(
          { error: `Incorrect verification code for current email. ${Math.max(0, row.max_attempts - nextAttempts)} attempts remaining.` },
          401
        );
      }

      const payload = row.payload_json ? (JSON.parse(row.payload_json) as { newEmail: string }) : null;
      const newEmail = normalizeEmail(payload?.newEmail || settings.pending_recovery_email || '');
      if (!newEmail) {
        return jsonResponse({ error: 'Pending email missing. Please restart.' }, 400);
      }

      const consumed = await context.env.DB.prepare(
        'UPDATE email_verifications SET used_at = ? WHERE id = ? AND used_at IS NULL AND invalidated_at IS NULL'
      )
        .bind(nowIso, row.id)
        .run();
      if (!consumed.meta?.changes) {
        return jsonResponse({ error: 'Verification code has already been used.' }, 410);
      }

      const newId = generateId('evf');
      const newCode = generateNumericCode(6);
      const newSalt = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
      const newHmac = await computeAccessCodeHmac(context.env, newId, newSalt, newCode);
      if (!newHmac) {
        return jsonResponse({ error: 'ACCESS_CODE_SECRET is not configured on the server.' }, 503);
      }

      await context.env.DB.prepare(
        `INSERT INTO email_verifications (id, user_id, purpose, target_email, code_hmac, code_salt, payload_json, expires_at, created_at)
         VALUES (?, ?, 'recovery_email_new', ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          newId,
          auth.user.id,
          newEmail,
          newHmac,
          newSalt,
          JSON.stringify({ newEmail, oldEmail: row.target_email }),
          new Date(now.getTime() + OTP_TTL_MINUTES * 60 * 1000).toISOString(),
          nowIso
        )
        .run();

      await context.env.DB.prepare(
        `UPDATE app_settings SET pending_recovery_old_verified_at = ?, updated_at = ? WHERE id = 'default'`
      )
        .bind(nowIso, nowIso)
        .run();

      const tpl = buildVerificationCodeEmail(
        'Confirm Your New BM Car Rental Recovery Email',
        newCode,
        OTP_TTL_MINUTES
      );
      const sent = await sendEmail(context.env, {
        to: newEmail,
        subject: 'BM Car Rental — Verify New Recovery Email',
        title: tpl.title,
        bodyHtml: tpl.bodyHtml,
        text: tpl.text,
      });
      if (!sent.ok) {
        return jsonResponse({ error: sent.error || 'Could not send email to new address.' }, 503);
      }

      return jsonResponse({
        ok: true,
        step: 'verify_new',
        verificationId: newId,
        maskedEmail: newEmail.replace(/(^.).*(@.*$)/, '$1***$2'),
      });
    }

    if (action === 'confirm_new') {
      const verificationId = String(body.verificationId || '');
      const code = String(body.code || '').replace(/\D/g, '');
      const row = await context.env.DB.prepare(
        `SELECT * FROM email_verifications WHERE id = ? AND user_id = ? AND purpose = 'recovery_email_new' LIMIT 1`
      )
        .bind(verificationId, auth.user.id)
        .first<VerifRow>();

      if (!row || row.used_at || row.invalidated_at || new Date(row.expires_at).getTime() <= Date.now()) {
        return jsonResponse({ error: 'Verification code is invalid or expired.' }, 410);
      }
      if (row.attempts >= row.max_attempts) {
        return jsonResponse({ error: 'Maximum incorrect attempts reached. Please request a new code.' }, 429);
      }
      if (code.length !== 6) {
        return jsonResponse({ error: 'Please enter the 6-digit verification code.' }, 400);
      }
      const ok = await verifyAccessCodeHmac(context.env, row.id, row.code_salt, code, row.code_hmac);
      if (!ok) {
        const nextAttempts = row.attempts + 1;
        await context.env.DB.prepare(
          `UPDATE email_verifications
           SET attempts = attempts + 1,
               invalidated_at = CASE WHEN attempts + 1 >= max_attempts THEN ? ELSE invalidated_at END
           WHERE id = ? AND used_at IS NULL AND invalidated_at IS NULL`
        )
          .bind(nowIso, row.id)
          .run();
        await writeAuditLog(context.env, context.request, {
          eventType: 'recovery_email_new_code_failed',
          actorType: 'staff',
          actorId: auth.user.id,
          details: { attempts: nextAttempts },
        });
        return jsonResponse(
          { error: `Incorrect verification code for new email. ${Math.max(0, row.max_attempts - nextAttempts)} attempts remaining.` },
          401
        );
      }

      const payload = row.payload_json
        ? (JSON.parse(row.payload_json) as { newEmail: string; oldEmail: string })
        : null;
      const newEmail = normalizeEmail(payload?.newEmail || row.target_email);
      const oldEmail = normalizeEmail(payload?.oldEmail || settings.recovery_email);

      const consumed = await context.env.DB.prepare(
        'UPDATE email_verifications SET used_at = ? WHERE id = ? AND used_at IS NULL AND invalidated_at IS NULL'
      )
        .bind(nowIso, row.id)
        .run();
      if (!consumed.meta?.changes) {
        return jsonResponse({ error: 'Verification code has already been used.' }, 410);
      }

      await context.env.DB.prepare(
        `UPDATE app_settings
         SET recovery_email = ?, recovery_email_verified_at = ?, pending_recovery_email = NULL,
             pending_recovery_old_verified_at = NULL, updated_at = ?
         WHERE id = 'default'`
      )
        .bind(newEmail, nowIso, nowIso)
        .run();

      await context.env.DB.prepare(
        `UPDATE staff_users SET email = ?, updated_at = ? WHERE id = ?`
      )
        .bind(newEmail, nowIso, auth.user.id)
        .run();

      const notice = buildSecurityNoticeEmail(
        'Recovery Email Updated',
        `The registered recovery email for BM Car Rental was changed to ${newEmail}.`
      );
      if (oldEmail) {
        await sendEmail(context.env, {
          to: oldEmail,
          subject: 'BM Car Rental — Recovery Email Changed',
          title: notice.title,
          bodyHtml: notice.bodyHtml,
          text: notice.text,
        }).catch(() => undefined);
      }
      await sendEmail(context.env, {
        to: newEmail,
        subject: 'BM Car Rental — New Recovery Email Confirmed',
        title: notice.title,
        bodyHtml: notice.bodyHtml,
        text: notice.text,
      }).catch(() => undefined);

      await writeAuditLog(context.env, context.request, {
        eventType: 'recovery_email_changed',
        actorType: 'staff',
        actorId: auth.user.id,
      });

      return jsonResponse({ ok: true, recoveryEmail: newEmail });
    }

    return jsonResponse({ error: 'Unknown action.' }, 400);
  } catch (err) {
    console.error('recovery email change error:', err);
    return jsonResponse({ error: 'Could not update recovery email.' }, 500);
  }
};
