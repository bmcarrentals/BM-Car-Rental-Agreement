import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Check,
  CheckCircle2,
  History,
  KeyRound,
  Loader2,
  LogOut,
  RefreshCw,
  Shield,
  Smartphone,
  X,
} from 'lucide-react';
import { t } from '../i18n/translations';
import type { Language } from '../types/agreement';
import {
  ApiError,
  confirmPasswordChange,
  fetchAuditLogs,
  fetchSettings,
  logoutAllDevices,
  recoveryEmailAction,
  requestPasswordChangeCode,
  updateSettings,
  type AppSettings,
  type AuditLogEntry,
} from '../utils/storage';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';

type SettingsTab = 'account' | 'customer' | 'company' | 'audit';

interface SettingsModalProps {
  lang: Language;
  onClose: () => void;
  onSettingsChanged?: (settings: AppSettings) => void;
  onSignOut: () => Promise<boolean>;
  onForceLogin: (message: string, tone?: 'notice' | 'error') => void;
  onShowToast: (text: string, tone?: 'ok' | 'err') => void;
  loggingOut?: boolean;
  logoutError?: string;
  onClearLogoutError?: () => void;
}

export function SettingsModal({
  lang,
  onClose,
  onSettingsChanged,
  onSignOut,
  onForceLogin,
  onShowToast,
  loggingOut = false,
  logoutError = '',
  onClearLogoutError,
}: SettingsModalProps) {
  const isAr = lang === 'ar';
  const copy = t(lang);

  const [logoutAllBusy, setLogoutAllBusy] = useState(false);
  const [localLogoutError, setLocalLogoutError] = useState('');
  const anyLogoutBusy = loggingOut || logoutAllBusy;
  const visibleLogoutError = localLogoutError || logoutError;

  const safeClose = () => {
    if (anyLogoutBusy) return;
    onClose();
  };

  useBodyScrollLock(true, safeClose);

  const [tab, setTab] = useState<SettingsTab>('account');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [error, setError] = useState('');

  // Editable form state
  const [sessionTimeoutHours, setSessionTimeoutHours] = useState(24);
  const [defaultSignLinkHours, setDefaultSignLinkHours] = useState(24);
  const [customerCodeExpiryHours, setCustomerCodeExpiryHours] = useState(24);
  const [maxCodeAttempts, setMaxCodeAttempts] = useState(5);
  const [companyName, setCompanyName] = useState('');
  const [companyNameAr, setCompanyNameAr] = useState('');
  const [companyEmail, setCompanyEmail] = useState('');
  const [companyPhone, setCompanyPhone] = useState('');
  const [defaultLanguage, setDefaultLanguage] = useState<'en' | 'ar'>('en');

  // Password change OTP state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [pwVerificationId, setPwVerificationId] = useState('');
  const [pwMaskedEmail, setPwMaskedEmail] = useState('');
  const [pwCode, setPwCode] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [pwError, setPwError] = useState('');
  const [pwInfo, setPwInfo] = useState('');

  // Recovery email dual-verification state
  const [recStep, setRecStep] = useState<'idle' | 'verify_old' | 'verify_new'>('idle');
  const [newRecEmail, setNewRecEmail] = useState('');
  const [recVerificationId, setRecVerificationId] = useState('');
  const [recMaskedEmail, setRecMaskedEmail] = useState('');
  const [recCode, setRecCode] = useState('');
  const [recBusy, setRecBusy] = useState(false);
  const [recError, setRecError] = useState('');
  const [recInfo, setRecInfo] = useState('');

  // Audit log
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logsError, setLogsError] = useState('');

  const hydrateForm = (s: AppSettings) => {
    setSettings(s);
    setSessionTimeoutHours(s.sessionTimeoutHours);
    setDefaultSignLinkHours(s.defaultSignLinkHours);
    setCustomerCodeExpiryHours(s.customerCodeExpiryHours);
    setMaxCodeAttempts(s.maxCodeAttempts);
    setCompanyName(s.companyName);
    setCompanyNameAr(s.companyNameAr);
    setCompanyEmail(s.companyEmail);
    setCompanyPhone(s.companyPhone);
    setDefaultLanguage(s.defaultLanguage);
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchSettings()
      .then((s) => {
        if (!active) return;
        hydrateForm(s);
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) {
          onForceLogin(copy.sessionExpired, 'error');
          return;
        }
        setError(err instanceof Error ? err.message : 'Could not load settings.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const loadAuditLogs = async () => {
    setLogsLoading(true);
    setLogsError('');
    try {
      const list = await fetchAuditLogs();
      setLogs(list);
    } catch (err) {
      setLogsError(err instanceof Error ? err.message : copy.auditLoadError);
    } finally {
      setLogsLoading(false);
    }
  };

  useEffect(() => {
    if (tab === 'audit') {
      void loadAuditLogs();
    }
  }, [tab]);

  const handleSaveGeneral = async (patch: Partial<AppSettings>) => {
    setSaving(true);
    setError('');
    try {
      const updated = await updateSettings(patch);
      hydrateForm(updated);
      onSettingsChanged?.(updated);
      onShowToast(copy.settingsSaved);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save settings.';
      setError(msg);
      onShowToast(msg, 'err');
    } finally {
      setSaving(false);
    }
  };

  const handleRequestPwCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError('');
    setPwInfo('');
    if (newPassword !== confirmNewPassword) {
      setPwError(isAr ? 'كلمتا المرور غير متطابقتين.' : 'New passwords do not match.');
      return;
    }
    setPwBusy(true);
    try {
      const res = await requestPasswordChangeCode({
        currentPassword,
        newPassword,
        confirmPassword: confirmNewPassword,
      });
      setPwVerificationId(res.verificationId);
      setPwMaskedEmail(res.maskedEmail);
      setPwCode('');
      setPwInfo(`${copy.codeSentTo} ${res.maskedEmail}`);
    } catch (err) {
      setPwError(err instanceof Error ? err.message : 'Could not send verification code.');
    } finally {
      setPwBusy(false);
    }
  };

  const handleConfirmPwChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError('');
    setPwBusy(true);
    try {
      await confirmPasswordChange({ verificationId: pwVerificationId, code: pwCode.trim() });
      onForceLogin(copy.passwordChangedSuccess, 'notice');
    } catch (err) {
      setPwError(err instanceof Error ? err.message : 'Could not change password.');
    } finally {
      setPwBusy(false);
    }
  };

  const handleRecoveryEmailStep = async (e: React.FormEvent) => {
    e.preventDefault();
    setRecError('');
    setRecInfo('');
    setRecBusy(true);
    try {
      if (recStep === 'idle') {
        const res = await recoveryEmailAction({ action: 'request_old', newEmail: newRecEmail.trim() });
        setRecVerificationId(String(res.verificationId || ''));
        setRecMaskedEmail(String(res.maskedEmail || ''));
        setRecCode('');
        setRecStep('verify_old');
        setRecInfo(`${copy.recoveryCodeSentOld} ${String(res.maskedEmail || '')}`);
      } else if (recStep === 'verify_old') {
        const res = await recoveryEmailAction({
          action: 'verify_old',
          verificationId: recVerificationId,
          code: recCode.trim(),
        });
        setRecVerificationId(String(res.verificationId || ''));
        setRecMaskedEmail(String(res.maskedEmail || ''));
        setRecCode('');
        setRecStep('verify_new');
        setRecInfo(`${copy.recoveryCodeSentNew} ${String(res.maskedEmail || '')}`);
      } else {
        const res = await recoveryEmailAction({
          action: 'confirm_new',
          verificationId: recVerificationId,
          code: recCode.trim(),
        });
        const updatedEmail = String(res.recoveryEmail || newRecEmail.trim());
        setSettings((prev) => (prev ? { ...prev, recoveryEmail: updatedEmail } : prev));
        setRecStep('idle');
        setNewRecEmail('');
        setRecCode('');
        setRecVerificationId('');
        setRecInfo(copy.recoveryEmailUpdated);
        onShowToast(copy.recoveryEmailUpdated);
      }
    } catch (err) {
      setRecError(err instanceof Error ? err.message : 'Recovery email verification failed.');
    } finally {
      setRecBusy(false);
    }
  };

  const handleLogoutCurrent = async () => {
    if (anyLogoutBusy) return;
    setLocalLogoutError('');
    onClearLogoutError?.();
    await onSignOut();
  };

  const handleLogoutAll = async () => {
    if (anyLogoutBusy) return;
    setLogoutAllBusy(true);
    setLocalLogoutError('');
    onClearLogoutError?.();
    try {
      await logoutAllDevices();
      onForceLogin(copy.logoutAllSuccess, 'notice');
    } catch (err) {
      const msg =
        err instanceof ApiError && err.status === 0
          ? copy.logoutAllNetworkError
          : err instanceof Error && err.message
            ? err.message
            : copy.logoutAllFailed;
      setLocalLogoutError(msg);
      onShowToast(msg, 'err');
    } finally {
      setLogoutAllBusy(false);
    }
  };

  const inputCls =
    'w-full min-w-0 max-w-full h-11 px-3.5 rounded-xl border border-bm-border bg-white text-base sm:text-sm text-bm-navy focus:outline-none focus:ring-2 focus:ring-bm-teal/30 focus:border-bm-teal';

  const formatEvent = (type: string) => {
    const map: Record<string, string> = {
      login_success: isAr ? 'تسجيل دخول موظف' : 'Staff login',
      login_failed: isAr ? 'محاولة دخول فاشلة' : 'Failed login attempt',
      logout: isAr ? 'تسجيل خروج' : 'Staff logout',
      logout_all_devices: isAr ? 'تسجيل خروج من جميع الأجهزة' : 'Logged out all devices',
      password_changed: isAr ? 'تغيير كلمة المرور' : 'Password changed',
      password_reset: isAr ? 'إعادة تعيين كلمة المرور' : 'Password reset',
      recovery_email_changed: isAr ? 'تغيير بريد الاسترداد' : 'Recovery email changed',
      settings_updated: isAr ? 'تحديث الإعدادات' : 'Settings updated',
      agreement_saved: isAr ? 'حفظ عقد' : 'Agreement saved',
      agreement_deleted: isAr ? 'حذف عقد' : 'Agreement deleted',
      signing_link_created: isAr ? 'إنشاء رابط دخول للعميل' : 'Customer access link issued',
      signing_link_revoked: isAr ? 'إلغاء رابط العميل' : 'Customer access revoked',
      customer_verify_success: isAr ? 'تحقق العميل بنجاح' : 'Customer code verified',
      customer_verify_failed: isAr ? 'رمز عميل خاطئ' : 'Incorrect customer code',
      customer_link_locked: isAr ? 'قفل رابط العميل' : 'Customer link locked',
      customer_signed: isAr ? 'توقيع العميل على العقد' : 'Customer signed agreement',
    };
    return map[type] || type.replace(/_/g, ' ');
  };

  const tabs: Array<{ key: SettingsTab; label: string; icon: React.ReactNode }> = [
    { key: 'account', label: copy.tabAccount, icon: <Shield className="w-4 h-4 shrink-0" /> },
    { key: 'customer', label: copy.tabCustomerAccess, icon: <KeyRound className="w-4 h-4 shrink-0" /> },
    { key: 'company', label: copy.tabCompany, icon: <Building2 className="w-4 h-4 shrink-0" /> },
    { key: 'audit', label: copy.tabAuditLog, icon: <History className="w-4 h-4 shrink-0" /> },
  ];

  return (
    <div
      className="fixed inset-0 z-50 bg-bm-navy/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) safeClose();
      }}
    >
      <div className="w-full sm:max-w-2xl bg-white rounded-t-2xl sm:rounded-2xl border-t sm:border border-bm-border shadow-xl max-h-[92dvh] flex flex-col overflow-hidden">
        {/* Mobile bottom-sheet handle */}
        <div className="sm:hidden flex justify-center pt-2 pb-0.5 shrink-0" aria-hidden="true">
          <span className="w-10 h-1 rounded-full bg-slate-300" />
        </div>
        <div className="px-4 sm:px-5 py-3 sm:py-4 border-b border-bm-border flex items-center justify-between gap-3 shrink-0">
          <h2 id="settings-modal-title" className="text-base font-bold text-bm-navy truncate">
            {copy.settingsTitle}
          </h2>
          <button
            type="button"
            onClick={safeClose}
            disabled={anyLogoutBusy}
            aria-label={copy.close}
            className="w-9 h-9 rounded-lg flex items-center justify-center text-bm-muted hover:text-bm-navy hover:bg-bm-field disabled:opacity-40 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-3 sm:px-4 py-2 border-b border-bm-border bg-bm-field/50 flex items-center gap-1.5 overflow-x-auto touch-scroll-x shrink-0">
          {tabs.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                tab === item.key
                  ? 'bg-white text-bm-navy shadow-xs border border-bm-border/80'
                  : 'text-bm-muted hover:text-bm-navy'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-6 safe-bottom-lg">
          {loading ? (
            <div className="py-12 text-center">
              <Loader2 className="w-6 h-6 animate-spin text-bm-teal mx-auto" />
            </div>
          ) : (
            <>
              {error && (
                <div
                  role="alert"
                  className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-sm text-red-800"
                >
                  {error}
                </div>
              )}

              {tab === 'account' && (
                <div className="space-y-6">
                  {settings && !settings.emailConfigured && (
                    <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-3 text-xs text-amber-900 flex items-start gap-2.5">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                      <span>{copy.emailNotConfiguredMsg}</span>
                    </div>
                  )}

                  {/* Recovery Email */}
                  <section className="space-y-3 pb-5 border-b border-bm-border/70">
                    <div>
                      <h3 className="text-sm font-bold text-bm-navy">{copy.recoveryEmail}</h3>
                      <p className="text-xs font-mono text-bm-muted mt-0.5" dir="ltr">
                        {settings?.recoveryEmail || '—'}
                      </p>
                    </div>

                    <form onSubmit={handleRecoveryEmailStep} className="space-y-3">
                      {recStep === 'idle' ? (
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="email"
                            value={newRecEmail}
                            onChange={(e) => setNewRecEmail(e.target.value)}
                            placeholder={copy.newRecoveryEmail}
                            dir="ltr"
                            className={`${inputCls} flex-1`}
                            required
                          />
                          <button
                            type="submit"
                            disabled={recBusy || !settings?.emailConfigured}
                            className="h-11 px-4 rounded-xl bg-bm-navy hover:bg-bm-navy-soft text-white text-xs font-semibold whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
                          >
                            {recBusy ? '...' : copy.changeRecoveryEmail}
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-2.5 rounded-xl bg-bm-field p-3.5 border border-bm-border">
                          <p className="text-xs text-bm-navy font-medium">
                            {recStep === 'verify_old'
                              ? copy.recoveryCodeSentOld
                              : copy.recoveryCodeSentNew}{' '}
                            <span className="font-mono" dir="ltr">
                              {recMaskedEmail}
                            </span>
                          </p>
                          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                            <input
                              type="text"
                              inputMode="numeric"
                              maxLength={6}
                              value={recCode}
                              onChange={(e) => setRecCode(e.target.value.replace(/\D/g, ''))}
                              placeholder="000000"
                              dir="ltr"
                              className={`${inputCls} font-mono tracking-widest text-center sm:max-w-[160px]`}
                              required
                            />
                            <div className="flex items-center gap-2">
                              <button
                                type="submit"
                                disabled={recBusy || recCode.length < 6}
                                className="flex-1 sm:flex-none h-11 px-4 rounded-xl bg-bm-teal hover:bg-bm-teal-hover text-white text-xs font-semibold whitespace-nowrap disabled:opacity-50 cursor-pointer"
                              >
                                {recBusy
                                  ? '...'
                                  : recStep === 'verify_old'
                                    ? copy.sendNewEmailCode
                                    : copy.confirmNewRecovery}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setRecStep('idle');
                                  setRecCode('');
                                  setRecError('');
                                }}
                                className="h-11 px-3 rounded-xl text-xs font-semibold text-bm-muted hover:text-bm-navy hover:bg-white/70 cursor-pointer shrink-0"
                              >
                                {copy.cancel}
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                      {recError && <p className="text-xs text-red-700">{recError}</p>}
                      {recInfo && (
                        <p className="text-xs text-bm-teal font-medium flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>{recInfo}</span>
                        </p>
                      )}
                    </form>
                  </section>

                  {/* Change Password */}
                  <section className="space-y-3 pb-5 border-b border-bm-border/70">
                    <h3 className="text-sm font-bold text-bm-navy">{copy.changePassword}</h3>
                    {!pwVerificationId ? (
                      <form onSubmit={handleRequestPwCode} className="space-y-3">
                        <input
                          type="password"
                          value={currentPassword}
                          onChange={(e) => setCurrentPassword(e.target.value)}
                          placeholder={copy.currentPassword}
                          autoComplete="current-password"
                          dir="ltr"
                          className={inputCls}
                          required
                        />
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <input
                            type="password"
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            placeholder={copy.newPassword}
                            autoComplete="new-password"
                            dir="ltr"
                            className={inputCls}
                            required
                          />
                          <input
                            type="password"
                            value={confirmNewPassword}
                            onChange={(e) => setConfirmNewPassword(e.target.value)}
                            placeholder={copy.confirmPassword}
                            autoComplete="new-password"
                            dir="ltr"
                            className={inputCls}
                            required
                          />
                        </div>
                        <p className="text-[11px] text-bm-muted">
                          {copy.pwRuleLength} · {copy.pwRuleUpper} · {copy.pwRuleLower} ·{' '}
                          {copy.pwRuleDigit}
                        </p>
                        {pwError && <p className="text-xs text-red-700">{pwError}</p>}
                        <button
                          type="submit"
                          disabled={pwBusy || !settings?.emailConfigured}
                          className="w-full sm:w-auto h-11 px-4 rounded-xl bg-bm-teal hover:bg-bm-teal-hover text-white text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                        >
                          {pwBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>{copy.sendVerificationCode}</span>
                        </button>
                      </form>
                    ) : (
                      <form onSubmit={handleConfirmPwChange} className="space-y-3 rounded-xl bg-bm-field p-4 border border-bm-border">
                        <p className="text-xs text-bm-navy font-medium">
                          {pwInfo || `${copy.codeSentTo} ${pwMaskedEmail}`}
                        </p>
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={6}
                            value={pwCode}
                            onChange={(e) => setPwCode(e.target.value.replace(/\D/g, ''))}
                            placeholder={copy.verificationCode}
                            dir="ltr"
                            className={`${inputCls} font-mono tracking-widest text-center sm:max-w-[180px]`}
                            required
                          />
                          <div className="flex items-center gap-2">
                            <button
                              type="submit"
                              disabled={pwBusy || pwCode.length < 6}
                              className="flex-1 sm:flex-none h-11 px-4 rounded-xl bg-bm-teal hover:bg-bm-teal-hover text-white text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                            >
                              {pwBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                              <span>{copy.confirmChangePassword}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setPwVerificationId('');
                                setPwCode('');
                                setPwError('');
                              }}
                              className="h-11 px-3 rounded-xl text-xs font-semibold text-bm-muted hover:text-bm-navy hover:bg-white/70 cursor-pointer shrink-0"
                            >
                              {copy.cancel}
                            </button>
                          </div>
                        </div>
                        {pwError && <p className="text-xs text-red-700">{pwError}</p>}
                      </form>
                    )}
                  </section>

                  {/* Session Timeout & Logout Controls */}
                  <section className="space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-end gap-2.5">
                      <div className="flex-1">
                        <label className="block text-xs font-semibold text-bm-navy mb-1.5">
                          {copy.sessionTimeoutHours}
                        </label>
                        <select
                          value={sessionTimeoutHours}
                          onChange={(e) => setSessionTimeoutHours(Number(e.target.value))}
                          className={inputCls}
                        >
                          {[4, 8, 12, 24, 72, 168].map((h) => (
                            <option key={h} value={h}>
                              {h} {isAr ? 'ساعة' : 'hours'}
                            </option>
                          ))}
                        </select>
                      </div>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleSaveGeneral({ sessionTimeoutHours })}
                        className="h-11 px-4 rounded-xl bg-bm-navy hover:bg-bm-navy-soft text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-50 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{copy.saveSettings}</span>
                      </button>
                    </div>

                    {visibleLogoutError && (
                      <div
                        role="alert"
                        className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs sm:text-sm text-red-800 flex items-start gap-2"
                      >
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span className="break-words">{visibleLogoutError}</span>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
                      <button
                        type="button"
                        disabled={anyLogoutBusy}
                        aria-busy={loggingOut}
                        onClick={() => void handleLogoutCurrent()}
                        className="h-11 px-4 rounded-xl border border-bm-border bg-white hover:border-bm-navy text-bm-navy text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                      >
                        {loggingOut ? (
                          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                        ) : (
                          <LogOut className="w-4 h-4 shrink-0" />
                        )}
                        <span>{loggingOut ? copy.loggingOut : copy.logoutThisDevice}</span>
                      </button>
                      <button
                        type="button"
                        disabled={anyLogoutBusy}
                        aria-busy={logoutAllBusy}
                        onClick={() => void handleLogoutAll()}
                        className="h-11 px-4 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                      >
                        {logoutAllBusy ? (
                          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                        ) : (
                          <Smartphone className="w-4 h-4 shrink-0" />
                        )}
                        <span>{logoutAllBusy ? copy.loggingOutAll : copy.logoutAllDevices}</span>
                      </button>
                    </div>
                  </section>
                </div>
              )}

              {tab === 'customer' && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleSaveGeneral({
                      defaultSignLinkHours,
                      customerCodeExpiryHours,
                      maxCodeAttempts,
                    });
                  }}
                  className="space-y-4"
                >
                  <div>
                    <label className="block text-sm font-semibold text-bm-navy mb-1.5">
                      {copy.defaultSignLinkHours}
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={168}
                      value={defaultSignLinkHours}
                      onChange={(e) => setDefaultSignLinkHours(Number(e.target.value) || 24)}
                      className={`${inputCls} font-mono tabular-nums`}
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-bm-navy mb-1.5">
                      {copy.customerCodeExpiryHours}
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={168}
                      value={customerCodeExpiryHours}
                      onChange={(e) => setCustomerCodeExpiryHours(Number(e.target.value) || 24)}
                      className={`${inputCls} font-mono tabular-nums`}
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-bm-navy mb-1.5">
                      {copy.maxCodeAttempts}
                    </label>
                    <input
                      type="number"
                      min={3}
                      max={10}
                      value={maxCodeAttempts}
                      onChange={(e) => setMaxCodeAttempts(Number(e.target.value) || 5)}
                      className={`${inputCls} font-mono tabular-nums`}
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={saving}
                    className="w-full sm:w-auto h-11 px-5 rounded-xl bg-bm-teal hover:bg-bm-teal-hover text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                  >
                    {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{copy.saveSettings}</span>
                  </button>
                </form>
              )}

              {tab === 'company' && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleSaveGeneral({
                      companyName,
                      companyNameAr,
                      companyEmail,
                      companyPhone,
                      defaultLanguage,
                    });
                  }}
                  className="space-y-4"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-sm font-semibold text-bm-navy mb-1.5">
                        {copy.companyNameEn}
                      </label>
                      <input
                        type="text"
                        value={companyName}
                        onChange={(e) => setCompanyName(e.target.value)}
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-semibold text-bm-navy mb-1.5">
                        {copy.companyNameAr}
                      </label>
                      <input
                        type="text"
                        value={companyNameAr}
                        onChange={(e) => setCompanyNameAr(e.target.value)}
                        dir="rtl"
                        className={inputCls}
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-sm font-semibold text-bm-navy mb-1.5">
                        {copy.companyEmail}
                      </label>
                      <input
                        type="email"
                        value={companyEmail}
                        onChange={(e) => setCompanyEmail(e.target.value)}
                        dir="ltr"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-semibold text-bm-navy mb-1.5">
                        {copy.companyPhone}
                      </label>
                      <input
                        type="tel"
                        value={companyPhone}
                        onChange={(e) => setCompanyPhone(e.target.value)}
                        dir="ltr"
                        className={`${inputCls} font-mono tabular-nums`}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-bm-navy mb-1.5">
                      {copy.defaultLanguage}
                    </label>
                    <select
                      value={defaultLanguage}
                      onChange={(e) => setDefaultLanguage(e.target.value as 'en' | 'ar')}
                      className={inputCls}
                    >
                      <option value="en">English</option>
                      <option value="ar">العربية</option>
                    </select>
                  </div>
                  <button
                    type="submit"
                    disabled={saving}
                    className="w-full sm:w-auto h-11 px-5 rounded-xl bg-bm-teal hover:bg-bm-teal-hover text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                  >
                    {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{copy.saveSettings}</span>
                  </button>
                </form>
              )}

              {tab === 'audit' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-bm-navy">{copy.tabAuditLog}</h3>
                    <button
                      type="button"
                      onClick={loadAuditLogs}
                      disabled={logsLoading}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-bm-teal hover:underline cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${logsLoading ? 'animate-spin' : ''}`} />
                      <span>{copy.refresh}</span>
                    </button>
                  </div>

                  {logsError && (
                    <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-800">
                      {logsError}
                    </div>
                  )}

                  {logsLoading ? (
                    <div className="py-8 text-center">
                      <Loader2 className="w-5 h-5 animate-spin text-bm-teal mx-auto" />
                    </div>
                  ) : logs.length === 0 ? (
                    <p className="text-sm text-bm-muted text-center py-8">{copy.noAuditLogs}</p>
                  ) : (
                    <div className="border border-bm-border rounded-xl divide-y divide-bm-border/70 overflow-hidden">
                      {logs.map((entry) => (
                        <div
                          key={entry.id}
                          className="px-3.5 py-2.5 flex flex-col min-[420px]:flex-row min-[420px]:items-center justify-between gap-1 min-[420px]:gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-bm-navy break-words">
                              {formatEvent(entry.eventType)}
                              {typeof entry.details?.agreementNumber === 'string' && (
                                <span className="ms-1.5 font-mono text-bm-teal">
                                  #{entry.details.agreementNumber}
                                </span>
                              )}
                            </div>
                            <div className="text-bm-muted text-[11px] flex flex-wrap items-center gap-2 mt-0.5">
                              <span>{entry.actorType}</span>
                              {entry.ipHint && (
                                <span className="font-mono">{entry.ipHint}</span>
                              )}
                            </div>
                          </div>
                          <span className="font-mono text-[11px] text-bm-muted whitespace-nowrap shrink-0 tabular-nums">
                            {new Date(entry.createdAt).toLocaleString(isAr ? 'ar-OM' : 'en-GB', {
                              day: '2-digit',
                              month: 'short',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
