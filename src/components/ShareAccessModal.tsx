import React, { useState } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  Loader2,
  Mail,
  MessageCircle,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
  X,
} from 'lucide-react';
import { COMPANY_INFO } from '../data/contractTerms';
import { t } from '../i18n/translations';
import type { Language, RentalAgreement } from '../types/agreement';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';

export interface ActiveShareData {
  agreement: RentalAgreement;
  url: string;
  accessCode: string;
  expiresAt: string;
  revisionNo: number;
  accessStatus: RentalAgreement['accessStatus'];
}

interface ShareAccessModalProps {
  data: ActiveShareData;
  lang: Language;
  busy?: boolean;
  onClose: () => void;
  onRegenerate: () => Promise<void>;
  onRevoke: () => Promise<void>;
}

export function ShareAccessModal({
  data,
  lang,
  busy = false,
  onClose,
  onRegenerate,
  onRevoke,
}: ShareAccessModalProps) {
  const isAr = lang === 'ar';
  const copy = t(lang);
  useBodyScrollLock(true, onClose);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const { agreement, url, accessCode, expiresAt, accessStatus, revisionNo } = data;
  const phoneDigits = `${agreement.countryCode || '+968'}${agreement.telephone || ''}`.replace(
    /\D/g,
    ''
  );
  const emailTo = (agreement.email || '').trim();
  const formattedExpiry = expiresAt
    ? new Date(expiresAt).toLocaleString(isAr ? 'ar-OM' : 'en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';

  // Exact separate message templates — link and 4-digit access code NEVER combined in one message.
  const linkMessage = isAr
    ? `مرحباً ${agreement.renterName || ''}،\n\nيرجى مراجعة وتوقيع عقد تأجير السيارة رقم #${agreement.agreementNumber} من ${COMPANY_INFO.nameAr} ورفع صورة البطاقة الشخصية (الوجه الأمامي والخلفي) عبر الرابط الآمن التالي:\n${url}\n\nينتهي الرابط في: ${formattedExpiry}\nملاحظة: سيتم إرسال رمز الدخول المكون من ٤ أرقام في رسالة منفصلة.`
    : `Hello ${agreement.renterName || ''},\n\nPlease review and sign your ${COMPANY_INFO.nameEn} rental agreement #${agreement.agreementNumber} and upload your Civil ID (front & back) using this secure link:\n${url}\n\nLink expires: ${formattedExpiry}\nNote: Your 4-digit access code will be sent in a separate message.`;

  const codeMessage = isAr
    ? `بن محمد لتأجير السيارات — رمز الدخول الخاص بك لعقد رقم #${agreement.agreementNumber} هو: ${accessCode}\n\nلا تشارك هذا الرمز مع أي شخص.`
    : `${COMPANY_INFO.nameEn} — Your access code for rental agreement #${agreement.agreementNumber} is: ${accessCode}\n\nPlease do not share this code with anyone.`;

  const buildWhatsAppUrl = (text: string) => {
    const encoded = encodeURIComponent(text);
    return phoneDigits
      ? `https://wa.me/${phoneDigits}?text=${encoded}`
      : `https://wa.me/?text=${encoded}`;
  };

  const buildMailtoUrl = (subject: string, body: string) => {
    return `mailto:${encodeURIComponent(emailTo)}?subject=${encodeURIComponent(
      subject
    )}&body=${encodeURIComponent(body)}`;
  };

  const handleCopy = async (text: string, type: 'link' | 'code') => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Fallback ignored on restricted iframe clipboards
    }
    if (type === 'link') {
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } else {
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    }
  };

  const statusText = (() => {
    if (accessStatus === 'revoked') return copy.accessRevoked;
    if (accessStatus === 'expired') return copy.accessExpired;
    if (accessStatus === 'locked') return copy.accessLocked;
    if (accessStatus === 'signed') return copy.accessSigned;
    return copy.accessAwaiting;
  })();

  const statusColor =
    accessStatus === 'revoked' || accessStatus === 'expired' || accessStatus === 'locked'
      ? 'text-red-700 bg-red-50 border-red-200'
      : accessStatus === 'signed'
        ? 'text-bm-teal bg-bm-teal-tint border-bm-teal-border'
        : 'text-amber-800 bg-amber-50 border-amber-200';

  const isActive = accessStatus === 'active' || accessStatus === 'locked';

  return (
    <div
      className="fixed inset-0 z-50 bg-bm-navy/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-access-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-lg bg-white rounded-t-2xl sm:rounded-2xl border-t sm:border border-bm-border shadow-xl max-h-[92dvh] flex flex-col overflow-hidden">
        <div className="sm:hidden flex justify-center pt-2 pb-0.5 shrink-0" aria-hidden="true">
          <span className="w-10 h-1 rounded-full bg-slate-300" />
        </div>
        <div className="shrink-0 bg-white border-b border-bm-border px-4 sm:px-5 py-3 sm:py-4 flex items-center justify-between gap-3 z-10">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="w-5 h-5 text-bm-teal shrink-0" />
            <h2 id="share-access-title" className="text-base font-bold text-bm-navy truncate">
              {copy.shareAccessTitle}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={copy.close}
            className="w-9 h-9 rounded-lg flex items-center justify-center text-bm-muted hover:text-bm-navy hover:bg-bm-field cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-5 safe-bottom-lg">
          {/* Meta summary */}
          <div className="rounded-xl bg-bm-field border border-bm-border p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="space-y-0.5 min-w-0">
              <div className="font-bold text-bm-navy text-sm truncate">
                #{agreement.agreementNumber} · {agreement.renterName || '—'}
                {revisionNo > 1 && (
                  <span className="ms-2 text-[11px] font-mono text-bm-muted">
                    {copy.revisionLabel} {revisionNo}
                  </span>
                )}
              </div>
              <div className="text-bm-muted font-mono tabular-nums">
                {copy.expiresAtLabel}: {formattedExpiry}
              </div>
            </div>
            <span
              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border whitespace-nowrap ${statusColor}`}
            >
              {statusText}
            </span>
          </div>

          <p className="text-xs text-bm-muted leading-relaxed">{copy.separateSendNotice}</p>

          {/* Secure Link */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-bm-navy uppercase tracking-wide block">
              {copy.secureLinkLabel}
            </label>
            <div className="flex flex-col min-[380px]:flex-row items-stretch min-[380px]:items-center gap-2">
              <input
                type="text"
                readOnly
                value={url}
                dir="ltr"
                className="flex-1 min-w-0 h-11 px-3 rounded-xl border border-bm-border bg-bm-canvas text-base sm:text-xs font-mono text-bm-navy focus:outline-none"
              />
              <button
                type="button"
                onClick={() => handleCopy(url, 'link')}
                className="h-11 px-3.5 rounded-xl bg-bm-navy hover:bg-bm-navy-soft text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedLink ? copy.linkCopied : copy.copyAgreementLink}</span>
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <a
                href={buildWhatsAppUrl(linkMessage)}
                target="_blank"
                rel="noopener noreferrer"
                className="h-10 px-3 rounded-xl border border-bm-teal bg-bm-teal-tint/60 hover:bg-bm-teal-tint text-bm-teal text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{copy.shareLinkWhatsApp}</span>
              </a>
              <a
                href={buildMailtoUrl(
                  `${COMPANY_INFO.nameEn} — Rental Agreement #${agreement.agreementNumber}`,
                  linkMessage
                )}
                className="h-10 px-3 rounded-xl border border-bm-border bg-white hover:border-bm-navy text-bm-navy text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Mail className="w-3.5 h-3.5 shrink-0" />
                <span>{copy.shareLinkEmail}</span>
              </a>
            </div>
          </div>

          {/* 4-Digit Access Code */}
          <div className="space-y-2 pt-3 border-t border-bm-border/70">
            <label className="text-xs font-semibold text-bm-navy uppercase tracking-wide flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5 text-bm-teal" />
              <span>{copy.accessCodeLabel}</span>
            </label>
            <div className="flex flex-col min-[360px]:flex-row items-stretch min-[360px]:items-center gap-2">
              <div
                dir="ltr"
                className="flex-1 min-w-0 h-14 rounded-xl border-2 border-bm-teal/40 bg-bm-teal-tint/40 flex items-center justify-center font-mono tabular-nums text-2xl sm:text-3xl font-bold tracking-[0.25em] sm:tracking-[0.4em] text-bm-navy select-all"
              >
                {accessCode || '••••'}
              </div>
              <button
                type="button"
                disabled={!accessCode}
                onClick={() => handleCopy(accessCode, 'code')}
                className="h-12 min-[360px]:h-14 px-3.5 rounded-xl bg-bm-teal hover:bg-bm-teal-hover text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
              >
                {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedCode ? copy.accessCodeCopied : copy.copyAccessCode}</span>
              </button>
            </div>
            {!accessCode && <p className="text-xs text-bm-muted">{copy.noCodeHint}</p>}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <a
                href={accessCode ? buildWhatsAppUrl(codeMessage) : undefined}
                target="_blank"
                rel="noopener noreferrer"
                aria-disabled={!accessCode}
                className={`h-10 px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                  accessCode
                    ? 'border-bm-teal bg-bm-teal-tint/60 hover:bg-bm-teal-tint text-bm-teal'
                    : 'border-bm-border bg-slate-50 text-bm-muted pointer-events-none'
                }`}
              >
                <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{copy.shareCodeWhatsApp}</span>
              </a>
              <a
                href={
                  accessCode
                    ? buildMailtoUrl(
                        `${COMPANY_INFO.nameEn} — Access Code for Agreement #${agreement.agreementNumber}`,
                        codeMessage
                      )
                    : undefined
                }
                aria-disabled={!accessCode}
                className={`h-10 px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                  accessCode
                    ? 'border-bm-border bg-white hover:border-bm-navy text-bm-navy'
                    : 'border-bm-border bg-slate-50 text-bm-muted pointer-events-none'
                }`}
              >
                <Mail className="w-3.5 h-3.5 shrink-0" />
                <span>{copy.shareCodeEmail}</span>
              </a>
            </div>
          </div>

          {/* Management actions */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-3 border-t border-bm-border/70">
            <button
              type="button"
              disabled={busy}
              onClick={onRegenerate}
              className="h-11 px-4 rounded-xl border border-bm-border bg-white hover:border-bm-navy text-bm-navy text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {busy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>{copy.generateNewCode}</span>
            </button>
            <button
              type="button"
              disabled={busy || !isActive}
              onClick={onRevoke}
              className="h-11 px-4 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              <ShieldOff className="w-3.5 h-3.5" />
              <span>{copy.revokeAccess}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
