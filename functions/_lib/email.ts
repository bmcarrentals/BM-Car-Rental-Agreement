import type { Env } from './types';

export interface EmailSendResult {
  ok: boolean;
  error?: string;
  notConfigured?: boolean;
}

interface EmailConfig {
  provider: 'brevo' | 'resend';
  apiKey: string;
  fromEmail: string;
  fromName: string;
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function resolveEmailConfig(env: Env): EmailConfig | null {
  const fromEmail = (env.EMAIL_FROM || '').trim();
  const fromName = (env.EMAIL_FROM_NAME || 'BM Car Rental').trim();
  const providerPref = (env.EMAIL_PROVIDER || '').trim().toLowerCase();
  const brevoKey = (env.BREVO_API_KEY || (providerPref === 'brevo' ? env.EMAIL_API_KEY : '') || '').trim();
  const resendKey = (env.RESEND_API_KEY || (providerPref === 'resend' ? env.EMAIL_API_KEY : '') || '').trim();

  if (!fromEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fromEmail)) {
    return null;
  }

  if (providerPref === 'resend' && resendKey) {
    return { provider: 'resend', apiKey: resendKey, fromEmail, fromName };
  }
  if (brevoKey) {
    return { provider: 'brevo', apiKey: brevoKey, fromEmail, fromName };
  }
  if (resendKey) {
    return { provider: 'resend', apiKey: resendKey, fromEmail, fromName };
  }
  return null;
}

function wrapBrandedTemplate(title: string, bodyHtml: string, footerNote: string): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1.0" />
    <title>${escapeHtml(title)}</title>
  </head>
  <body style="margin:0;padding:0;background:#F3F6F9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#0D2538;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:28px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#FFFFFF;border:1px solid #DCE4EC;border-radius:14px;overflow:hidden;">
            <tr>
              <td style="background:#0D2538;padding:20px 24px;">
                <div style="font-size:16px;font-weight:700;color:#FFFFFF;letter-spacing:0.2px;">BM Car Rental</div>
                <div style="font-size:11px;color:#E7C873;margin-top:2px;">BIN MOHAMMED LUXURY CAR RENTAL</div>
              </td>
            </tr>
            <tr>
              <td style="padding:26px 24px;font-size:14px;line-height:1.65;color:#1D3244;">
                <h1 style="margin:0 0 14px;font-size:19px;color:#0D2538;">${escapeHtml(title)}</h1>
                ${bodyHtml}
              </td>
            </tr>
            <tr>
              <td style="background:#F7FAFC;border-top:1px solid #E4EBF1;padding:14px 24px;font-size:11.5px;color:#607182;">
                ${escapeHtml(footerNote)}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export async function sendEmail(
  env: Env,
  options: {
    to: string;
    subject: string;
    title: string;
    bodyHtml: string;
    text: string;
    footerNote?: string;
  }
): Promise<EmailSendResult> {
  const cfg = resolveEmailConfig(env);
  if (!cfg) {
    return {
      ok: false,
      notConfigured: true,
      error:
        'Email delivery is not configured on the server. Set EMAIL_FROM and BREVO_API_KEY (or RESEND_API_KEY) in Cloudflare Pages Secrets.',
    };
  }

  const html = wrapBrandedTemplate(
    options.title,
    options.bodyHtml,
    options.footerNote || 'This is an automated security email from BM Car Rental. Never share verification codes or reset links.'
  );

  try {
    if (cfg.provider === 'brevo') {
      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'api-key': cfg.apiKey,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          sender: { name: cfg.fromName, email: cfg.fromEmail },
          to: [{ email: options.to }],
          subject: options.subject,
          htmlContent: html,
          textContent: options.text,
        }),
      });
      if (!res.ok) {
        const msg = await res.text().catch(() => '');
        console.error('Brevo email error:', res.status, msg.slice(0, 200));
        return { ok: false, error: 'Failed to deliver verification email. Please check email provider settings.' };
      }
      return { ok: true };
    }

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: `${cfg.fromName} <${cfg.fromEmail}>`,
        to: [options.to],
        subject: options.subject,
        html,
        text: options.text,
      }),
    });
    if (!res.ok) {
      const msg = await res.text().catch(() => '');
      console.error('Resend email error:', res.status, msg.slice(0, 200));
      return { ok: false, error: 'Failed to deliver verification email. Please check email provider settings.' };
    }
    return { ok: true };
  } catch (err) {
    console.error('Email dispatch error:', err);
    return { ok: false, error: 'Email service is temporarily unreachable.' };
  }
}

export function buildVerificationCodeEmail(purposeLabel: string, code: string, expiresMinutes: number) {
  return {
    title: purposeLabel,
    bodyHtml: `<p style="margin:0 0 14px;">Use the single-use verification code below to continue:</p>
      <div style="margin:18px 0;padding:14px 18px;border-radius:10px;background:#E6F2F0;border:1px solid #B7DDD6;text-align:center;font-family:'SFMono-Regular',Consolas,monospace;font-size:28px;font-weight:700;letter-spacing:8px;color:#0B6E5F;">${escapeHtml(code)}</div>
      <p style="margin:0;color:#526576;font-size:13px;">This code expires in <strong>${expiresMinutes} minutes</strong> and can only be used once. If you did not request this, please ignore this email and review your security settings.</p>`,
    text: `${purposeLabel}\n\nYour single-use verification code is: ${code}\n\nThis code expires in ${expiresMinutes} minutes and can only be used once. If you did not request this, ignore this email.`,
  };
}

export function buildPasswordResetEmail(resetUrl: string, expiresMinutes: number) {
  const safeUrl = escapeHtml(resetUrl);
  return {
    title: 'Reset Your BM Car Rental Password',
    bodyHtml: `<p style="margin:0 0 14px;">We received a request to reset the password for your BM Car Rental staff portal.</p>
      <div style="margin:20px 0;text-align:center;">
        <a href="${safeUrl}" style="display:inline-block;padding:12px 24px;border-radius:10px;background:#0B6E5F;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:14px;">Reset Password</a>
      </div>
      <p style="margin:0 0 10px;font-size:12.5px;color:#526576;">Or copy this secure link into your browser:</p>
      <p style="margin:0 0 14px;font-size:12px;word-break:break-all;color:#0D2538;">${safeUrl}</p>
      <p style="margin:0;color:#526576;font-size:13px;">This link expires in <strong>${expiresMinutes} minutes</strong> and can only be used once. Your existing password was not changed and is never sent by email.</p>`,
    text: `Reset Your BM Car Rental Password\n\nOpen this secure link to set a new password:\n${resetUrl}\n\nThis link expires in ${expiresMinutes} minutes and can only be used once.`,
  };
}

export function buildSecurityNoticeEmail(title: string, message: string) {
  return {
    title,
    bodyHtml: `<p style="margin:0 0 12px;">${escapeHtml(message)}</p>
      <p style="margin:0;color:#526576;font-size:13px;">If you did not perform this action, change your password and log out of all devices immediately.</p>`,
    text: `${title}\n\n${message}\n\nIf you did not perform this action, change your password and log out of all devices immediately.`,
  };
}
