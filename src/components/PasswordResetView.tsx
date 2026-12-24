import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Globe,
  Loader2,
  Lock,
} from 'lucide-react';
import { BmLogo } from './BmLogo';
import { COMPANY_INFO } from '../data/contractTerms';
import { t } from '../i18n/translations';
import type { Language } from '../types/agreement';
import { completePasswordReset, verifyResetToken } from '../utils/storage';

interface PasswordResetViewProps {
  token: string;
}

export function PasswordResetView({ token }: PasswordResetViewProps) {
  const [lang, setLang] = useState<Language>('en');
  const [checking, setChecking] = useState(true);
  const [valid, setValid] = useState(false);
  const [linkError, setLinkError] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const isAr = lang === 'ar';
  const copy = t(lang);

  useEffect(() => {
    document.documentElement.dir = isAr ? 'rtl' : 'ltr';
    document.documentElement.lang = isAr ? 'ar' : 'en';
  }, [isAr]);

  useEffect(() => {
    let active = true;
    setChecking(true);
    verifyResetToken(token)
      .then((res) => {
        if (!active) return;
        setValid(res.valid);
        if (!res.valid) {
          setLinkError(
            res.error ||
              (isAr
                ? 'رابط إعادة التعيين غير صالح أو منتهي الصلاحية.'
                : 'This password reset link is invalid or has expired.')
          );
        }
      })
      .finally(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const rules = [
    { ok: newPassword.length >= 10, label: copy.pwRuleLength },
    { ok: /[A-Z]/.test(newPassword), label: copy.pwRuleUpper },
    { ok: /[a-z]/.test(newPassword), label: copy.pwRuleLower },
    { ok: /\d/.test(newPassword), label: copy.pwRuleDigit },
    { ok: /[^a-zA-Z0-9]/.test(newPassword), label: copy.pwRuleSpecial },
  ];
  const allRulesOk = rules.every((r) => r.ok);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!allRulesOk) {
      setError(
        isAr
          ? 'يرجى استيفاء جميع شروط كلمة المرور القوية.'
          : 'Please meet all strong password requirements.'
      );
      return;
    }
    if (newPassword !== confirmPassword) {
      setError(isAr ? 'كلمتا المرور غير متطابقتين.' : 'Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await completePasswordReset({ token, newPassword, confirmPassword });
      setDone(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isAr
            ? 'تعذر تحديث كلمة المرور.'
            : 'Could not reset password.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh bg-bm-canvas flex flex-col">
      <header className="min-h-14 bg-bm-navy text-white border-b border-white/10 px-3 sm:px-4 safe-top">
        <div className="max-w-md mx-auto h-14 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <BmLogo variant="onDark" className="h-6 w-auto shrink-0" />
            <span className="font-bold text-sm truncate">
              {isAr ? COMPANY_INFO.nameAr : copy.appName}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setLang(isAr ? 'en' : 'ar')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 sm:px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{isAr ? 'EN' : 'العربية'}</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 safe-bottom-lg">
        <div className="w-full max-w-md bg-white rounded-2xl border border-bm-border shadow-sm p-5 sm:p-8 space-y-5">
          {checking ? (
            <div className="py-8 text-center space-y-3">
              <Loader2 className="w-7 h-7 animate-spin text-bm-teal mx-auto" />
              <p className="text-sm font-medium text-bm-muted">{copy.validatingLink}</p>
            </div>
          ) : done ? (
            <div className="text-center space-y-4 py-2">
              <CheckCircle2 className="w-12 h-12 text-bm-teal mx-auto" />
              <h1 className="text-xl font-bold text-bm-navy">{copy.resetSuccessTitle}</h1>
              <p className="text-sm text-bm-muted">{copy.resetSuccessDesc}</p>
              <a
                href="/"
                className="w-full h-12 rounded-xl bg-bm-teal hover:bg-bm-teal-hover text-white font-semibold text-sm inline-flex items-center justify-center transition-colors"
              >
                {copy.backToLogin}
              </a>
            </div>
          ) : !valid ? (
            <div className="text-center space-y-4 py-2">
              <AlertTriangle className="w-11 h-11 text-amber-600 mx-auto" />
              <h1 className="text-xl font-bold text-bm-navy">{copy.resetInvalidTitle}</h1>
              <p className="text-sm text-bm-muted">{linkError}</p>
              <a
                href="/"
                className="w-full h-11 rounded-xl bg-bm-navy hover:bg-bm-navy-soft text-white font-semibold text-sm inline-flex items-center justify-center transition-colors"
              >
                {copy.backToLogin}
              </a>
            </div>
          ) : (
            <>
              <div className="text-center space-y-2">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-bm-teal">
                  <Lock className="w-3.5 h-3.5" />
                  <span>{copy.staffSignInTitle}</span>
                </div>
                <h1 className="text-xl font-bold text-bm-navy">{copy.resetPasswordTitle}</h1>
                <p className="text-sm text-bm-muted">{copy.resetPasswordDesc}</p>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label className="block text-sm font-semibold text-bm-navy mb-1.5">
                    {copy.newPassword}
                  </label>
                  <div className="relative">
                    <input
                      type={showNew ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      dir="ltr"
                      className="w-full h-12 ps-4 pe-12 rounded-xl border border-bm-border bg-white text-base sm:text-sm text-bm-navy focus:outline-none focus:ring-2 focus:ring-bm-teal/30 focus:border-bm-teal"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowNew((prev) => !prev)}
                      aria-label={showNew ? copy.hidePassword : copy.showPassword}
                      className="absolute top-1/2 -translate-y-1/2 end-2 w-9 h-9 rounded-lg flex items-center justify-center text-bm-muted hover:text-bm-navy hover:bg-bm-field cursor-pointer"
                    >
                      {showNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-bm-navy mb-1.5">
                    {copy.confirmPassword}
                  </label>
                  <input
                    type={showNew ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    dir="ltr"
                    className="w-full h-12 px-4 rounded-xl border border-bm-border bg-white text-base sm:text-sm text-bm-navy focus:outline-none focus:ring-2 focus:ring-bm-teal/30 focus:border-bm-teal"
                    required
                  />
                </div>

                <ul className="rounded-xl bg-bm-field border border-bm-border/70 p-3 space-y-1.5 text-xs">
                  {rules.map((rule) => (
                    <li
                      key={rule.label}
                      className={`flex items-center gap-2 ${
                        rule.ok ? 'text-bm-teal font-semibold' : 'text-bm-muted'
                      }`}
                    >
                      <Check className={`w-3.5 h-3.5 shrink-0 ${rule.ok ? 'opacity-100' : 'opacity-30'}`} />
                      <span>{rule.label}</span>
                    </li>
                  ))}
                </ul>

                {error && (
                  <div
                    role="alert"
                    className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-sm text-red-800"
                  >
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full h-12 rounded-xl bg-bm-teal hover:bg-bm-teal-hover text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{copy.updatePassword}</span>
                </button>
              </form>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
