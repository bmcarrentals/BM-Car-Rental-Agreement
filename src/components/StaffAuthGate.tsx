import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Globe,
  Loader2,
  Lock,
  Mail,
} from 'lucide-react';
import { BmLogo } from './BmLogo';
import { COMPANY_INFO } from '../data/contractTerms';
import { t } from '../i18n/translations';
import type { Language } from '../types/agreement';
import {
  loginStaff,
  requestPasswordReset,
  type CompanyBranding,
  type StaffUser,
} from '../utils/storage';

interface StaffAuthGateProps {
  lang: Language;
  onToggleLang: () => void;
  onAuthenticated: (user: StaffUser) => void;
  passwordNotConfigured?: boolean;
  emailConfigured?: boolean;
  company?: CompanyBranding;
  initialError?: string;
  initialNotice?: string;
}

export function StaffAuthGate({
  lang,
  onToggleLang,
  onAuthenticated,
  passwordNotConfigured = false,
  emailConfigured = true,
  company,
  initialError = '',
  initialNotice = '',
}: StaffAuthGateProps) {
  const isAr = lang === 'ar';
  const copy = t(lang);

  const [mode, setMode] = useState<'login' | 'forgot'>('login');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(initialError);
  const [info, setInfo] = useState(initialNotice);

  useEffect(() => {
    setError(initialError);
  }, [initialError]);

  useEffect(() => {
    setInfo(initialNotice);
  }, [initialNotice]);

  const brandName = isAr
    ? company?.nameAr || COMPANY_INFO.nameAr
    : company?.name || copy.appName;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');

    if (!password) {
      setError(
        isAr ? 'يرجى إدخال كلمة المرور.' : 'Please enter the staff password.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const user = await loginStaff({ password });
      onAuthenticated(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : copy.signInFailed);
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');

    const trimmed = recoveryEmail.trim();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setError(
        isAr
          ? 'يرجى إدخال بريد إلكتروني صحيح.'
          : 'Please enter a valid recovery email address.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const message = await requestPasswordReset(trimmed);
      setInfo(message || copy.resetLinkSent);
    } catch (err) {
      setError(err instanceof Error ? err.message : copy.emailNotConfiguredMsg);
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
            <span className="font-bold text-sm truncate">{brandName}</span>
          </div>
          <button
            type="button"
            onClick={onToggleLang}
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 sm:px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{isAr ? 'EN' : 'العربية'}</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 safe-bottom-lg">
        <div className="w-full max-w-md bg-white rounded-2xl border border-bm-border shadow-sm p-5 sm:p-8 space-y-6">
          <div className="text-center space-y-3">
            <div className="inline-flex items-center justify-center px-4 py-2.5 rounded-2xl bg-bm-field border border-bm-border/70">
              <BmLogo variant="brand" className="h-9 w-auto" />
            </div>
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-bm-teal">
                {mode === 'login' ? (
                  <Lock className="w-3.5 h-3.5" />
                ) : (
                  <Mail className="w-3.5 h-3.5" />
                )}
                <span>{copy.staffSignInTitle}</span>
              </div>
              <h1 className="text-xl sm:text-2xl font-bold text-bm-navy tracking-tight">
                {mode === 'login' ? copy.welcomeBack : copy.forgotPasswordTitle}
              </h1>
              <p className="text-sm text-bm-muted leading-relaxed">
                {mode === 'login' ? copy.loginSubtitle : copy.forgotPasswordDesc}
              </p>
            </div>
          </div>

          {passwordNotConfigured && (
            <div
              role="alert"
              className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-3 text-xs sm:text-sm text-amber-900 flex items-start gap-2.5"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
              <span>{copy.passwordNotConfiguredMsg}</span>
            </div>
          )}

          {mode === 'login' ? (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label
                  htmlFor="bm-staff-password"
                  className="block text-sm font-semibold text-bm-navy mb-1.5"
                >
                  {copy.staffPassword}
                </label>
                <div className="relative">
                  <input
                    id="bm-staff-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (error) setError('');
                    }}
                    placeholder="••••••••••••"
                    dir="ltr"
                    className="w-full h-12 ps-4 pe-12 rounded-xl border border-bm-border bg-white text-base sm:text-sm text-bm-navy focus:outline-none focus:ring-2 focus:ring-bm-teal/30 focus:border-bm-teal"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? copy.hidePassword : copy.showPassword}
                    title={showPassword ? copy.hidePassword : copy.showPassword}
                    className="absolute top-1/2 -translate-y-1/2 end-2 w-9 h-9 rounded-lg flex items-center justify-center text-bm-muted hover:text-bm-navy hover:bg-bm-field transition-colors cursor-pointer"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              {info && !error && (
                <div
                  role="status"
                  className="rounded-xl bg-bm-teal-tint border border-bm-teal-border px-3.5 py-2.5 text-sm text-bm-navy flex items-start gap-2"
                >
                  <CheckCircle2 className="w-4 h-4 text-bm-teal shrink-0 mt-0.5" />
                  <span>{info}</span>
                </div>
              )}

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
                disabled={submitting || passwordNotConfigured}
                className="w-full h-12 rounded-xl bg-bm-teal hover:bg-bm-teal-hover text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{copy.loginButton}</span>
              </button>

              <div className="text-center pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode('forgot');
                    setError('');
                    setInfo('');
                  }}
                  className="text-sm font-semibold text-bm-teal hover:underline cursor-pointer"
                >
                  {copy.forgotPassword}
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleForgotSubmit} className="space-y-4">
              {!emailConfigured && (
                <div
                  role="alert"
                  className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-3 text-xs text-amber-900 flex items-start gap-2.5"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                  <span>{copy.emailNotConfiguredMsg}</span>
                </div>
              )}

              <div>
                <label
                  htmlFor="bm-recovery-email"
                  className="block text-sm font-semibold text-bm-navy mb-1.5"
                >
                  {copy.recoveryEmail}
                </label>
                <input
                  id="bm-recovery-email"
                  type="email"
                  autoComplete="email"
                  value={recoveryEmail}
                  onChange={(e) => {
                    setRecoveryEmail(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder="owner@bmrental.om"
                  dir="ltr"
                  className="w-full h-12 px-4 rounded-xl border border-bm-border bg-white text-base sm:text-sm text-bm-navy focus:outline-none focus:ring-2 focus:ring-bm-teal/30 focus:border-bm-teal"
                  required
                />
              </div>

              {error && (
                <div
                  role="alert"
                  className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-sm text-red-800"
                >
                  {error}
                </div>
              )}

              {info && (
                <div
                  role="status"
                  className="rounded-xl bg-bm-teal-tint border border-bm-teal-border px-3.5 py-2.5 text-sm text-bm-navy"
                >
                  {info}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || !emailConfigured}
                className="w-full h-12 rounded-xl bg-bm-teal hover:bg-bm-teal-hover text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{copy.sendResetLink}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                  setInfo('');
                }}
                className="w-full h-10 rounded-xl text-sm font-semibold text-bm-muted hover:text-bm-navy inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
                <span>{copy.backToLogin}</span>
              </button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
