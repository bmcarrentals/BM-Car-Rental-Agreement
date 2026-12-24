import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  FileWarning,
  Globe,
  Loader2,
  Lock,
  LogOut,
  Maximize2,
  Phone,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { BmLogo } from './BmLogo';
import { ContractDocument } from './ContractDocument';
import { IdPhotoUploader } from './IdPhotoUploader';
import { PdfPreviewModal } from './PdfPreviewModal';
import { ProtectedImage } from './ProtectedImage';
import { ScaledContractPreview } from './ScaledContractPreview';
import { SignaturePad } from './SignaturePad';
import { VehicleDamageDiagram } from './VehicleDamageDiagram';
import { ARABIC_TERMS, COMPANY_INFO, ENGLISH_TERMS } from '../data/contractTerms';
import {
  computeAgreementTotals,
  formatDisplayDate,
  formatOmr,
  type Language,
  type LeftDocOption,
  type RentalAgreement,
  type UploadedDocImage,
} from '../types/agreement';
import {
  ApiError,
  checkCustomerLinkStatus,
  fetchCustomerAgreement,
  logoutCustomer,
  submitCustomerSignature,
  verifyCustomerAccessCode,
  type CompanyBranding,
  type CustomerLinkStatus,
} from '../utils/storage';
import { exportContractPagesToPdf, waitForAgreementRender } from '../utils/pdfExport';
import { clearProtectedImageCache } from '../utils/protectedImage';

interface RemoteSignViewProps {
  token: string;
}

export function RemoteSignView({ token }: RemoteSignViewProps) {
  const [lang, setLang] = useState<Language>('en');
  const [stage, setStage] = useState<'checking' | 'code_gate' | 'verified' | 'unavailable'>(
    'checking'
  );
  const [linkStatus, setLinkStatus] = useState<CustomerLinkStatus | null>(null);
  const [company, setCompany] = useState<CompanyBranding | undefined>(undefined);

  // 4-digit access code boxes
  const [digits, setDigits] = useState<[string, string, string, string]>(['', '', '', '']);
  const digitRefs = useRef<Array<HTMLInputElement | null>>([]);
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState('');
  const [remainingAttempts, setRemainingAttempts] = useState<number | undefined>(undefined);

  // Verified agreement state (NEVER loaded before code verification succeeds)
  const [agreement, setAgreement] = useState<RentalAgreement | null>(null);
  const [canSign, setCanSign] = useState(false);
  const [hirerName, setHirerName] = useState('');
  const [signature, setSignature] = useState('');
  const [docImages, setDocImages] = useState<UploadedDocImage[]>([]);
  const [leftDoc, setLeftDoc] = useState<LeftDocOption>('none');
  const [agreedTerms, setAgreedTerms] = useState(false);
  const [showTerms, setShowTerms] = useState(false);
  const [showContractPreview, setShowContractPreview] = useState(false);
  const [fullScreenPreview, setFullScreenPreview] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [exportingPdf, setExportingPdf] = useState(false);
  const [pdfError, setPdfError] = useState('');
  const captureRefs = useRef<Array<HTMLDivElement | null>>([]);

  const isAr = lang === 'ar';

  useEffect(() => {
    document.documentElement.dir = isAr ? 'rtl' : 'ltr';
    document.documentElement.lang = isAr ? 'ar' : 'en';
  }, [isAr]);

  useEffect(() => {
    let active = true;
    setStage('checking');
    setVerifyError('');

    checkCustomerLinkStatus(token).then(async (status) => {
      if (!active) return;
      setLinkStatus(status);
      if (status.company) {
        setCompany(status.company);
      }
      if (typeof status.remainingAttempts === 'number') {
        setRemainingAttempts(status.remainingAttempts);
      }

      if (!status.valid) {
        setStage('unavailable');
        return;
      }

      // If browser already has a valid scoped customer session cookie for this link, try loading it
      try {
        const res = await fetchCustomerAgreement();
        if (!active) return;
        setAgreement(res.agreement);
        setCanSign(res.canSign);
        setHirerName(res.agreement.hirerName || res.agreement.renterName || '');
        setLeftDoc(res.agreement.leftDocumentOption || 'none');
        setStage('verified');
      } catch {
        if (!active) return;
        setStage('code_gate');
        window.setTimeout(() => digitRefs.current[0]?.focus(), 100);
      }
    });

    return () => {
      active = false;
    };
  }, [token]);

  const setDigitAt = (index: number, raw: string) => {
    const cleaned = raw.replace(/\D/g, '');
    if (cleaned.length > 1) {
      // Handle paste / autocomplete across all 4 boxes
      const chars = cleaned.slice(0, 4).split('');
      const next: [string, string, string, string] = ['', '', '', ''];
      chars.forEach((ch, idx) => {
        next[idx] = ch;
      });
      setDigits(next);
      setVerifyError('');
      const focusIdx = Math.min(chars.length, 3);
      digitRefs.current[focusIdx]?.focus();
      return;
    }

    const next: [string, string, string, string] = [...digits] as [string, string, string, string];
    next[index] = cleaned;
    setDigits(next);
    setVerifyError('');

    if (cleaned && index < 3) {
      digitRefs.current[index + 1]?.focus();
    }
  };

  const handleDigitKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      digitRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      digitRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 3) {
      digitRefs.current[index + 1]?.focus();
    }
  };

  const handleVerifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = digits.join('');
    if (code.length !== 4) {
      setVerifyError(
        isAr ? 'يرجى إدخال رمز الدخول المكون من ٤ أرقام.' : 'Please enter the 4-digit access code.'
      );
      return;
    }

    setVerifying(true);
    setVerifyError('');
    try {
      await verifyCustomerAccessCode(token, code);
      const data = await fetchCustomerAgreement();
      setAgreement(data.agreement);
      setCanSign(data.canSign);
      setHirerName(data.agreement.hirerName || data.agreement.renterName || '');
      setLeftDoc(data.agreement.leftDocumentOption || 'none');
      setDigits(['', '', '', '']);
      setStage('verified');
    } catch (err) {
      if (err instanceof ApiError) {
        setVerifyError(err.message);
        if (typeof err.remainingAttempts === 'number') {
          setRemainingAttempts(err.remainingAttempts);
        }
        if (err.status === 423 || err.status === 410 || err.status === 403) {
          setLinkStatus((prev) =>
            prev
              ? {
                  ...prev,
                  valid: false,
                  status:
                    err.status === 423
                      ? 'locked'
                      : err.status === 410
                        ? 'expired'
                        : 'revoked',
                  error: err.message,
                }
              : prev
          );
          setStage('unavailable');
        }
      } else {
        setVerifyError(
          isAr ? 'تعذر التحقق من الرمز. يرجى المحاولة مرة أخرى.' : 'Verification failed. Please try again.'
        );
      }
      setDigits(['', '', '', '']);
      digitRefs.current[0]?.focus();
    } finally {
      setVerifying(false);
    }
  };

  const handleSignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError('');
    if (!signature) {
      setSubmitError(isAr ? 'يرجى التوقيع في المربع أدناه.' : 'Please sign in the box below.');
      return;
    }
    if (!agreedTerms) {
      setSubmitError(
        isAr ? 'يرجى الموافقة على شروط العقد.' : 'Please confirm you agree to the rental terms.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const updated = await submitCustomerSignature({
        hirerSignature: signature,
        hirerName: hirerName.trim(),
        leftDocumentOption: leftDoc,
        agreedTerms: true,
        ...(docImages.length > 0 ? { docImages } : {}),
      });
      if (updated.hirerSignature) {
        clearProtectedImageCache(updated.hirerSignature);
      }
      setDocImages([]);
      setAgreement(updated);
      setCanSign(false);
      setPdfError('');
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : isAr
            ? 'تعذر حفظ التوقيع.'
            : 'Could not submit your signature.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!agreement) return;
    setExportingPdf(true);
    setPdfError('');
    try {
      await waitForAgreementRender(agreement.id);
      const pages = captureRefs.current.filter((el): el is HTMLDivElement => Boolean(el));
      const requiredSignatureUrls = [
        agreement.hirerSignature,
        agreement.inChargeHandoverSignature,
        agreement.inChargeReceiptSignature,
      ].filter((u): u is string => Boolean(u));
      const filename = `BM-Car-Rental-Agreement-${agreement.agreementNumber || '0000'}.pdf`;
      await exportContractPagesToPdf(pages, filename, {
        requiredSignatureUrls,
        signatureErrorMessage: isAr
          ? 'تعذر تحميل صورة التوقيع لإدراجها في ملف PDF. يرجى الانتظار لحظة ثم الضغط على إعادة المحاولة.'
          : 'Could not load the signature image for the PDF. Please wait a moment and click Retry.',
      });
    } catch (err) {
      setPdfError(
        err instanceof Error
          ? err.message
          : isAr
            ? 'تعذر إنشاء ملف PDF. يرجى المحاولة مرة أخرى.'
            : 'Could not generate PDF. Please try again.'
      );
    } finally {
      setExportingPdf(false);
    }
  };

  const handleSignOut = async () => {
    await logoutCustomer();
    setAgreement(null);
    setCanSign(false);
    setSignature('');
    setDocImages([]);
    setStage('code_gate');
  };

  const contactPhone = (company?.phone || COMPANY_INFO.phones[0] || '').replace(/\s+/g, '');
  const contactDigits = contactPhone.replace(/\D/g, '');
  const brandName = isAr
    ? company?.nameAr || COMPANY_INFO.nameAr
    : company?.name || COMPANY_INFO.shortEn;

  const unavailableHeading = (() => {
    switch (linkStatus?.status) {
      case 'locked':
        return isAr ? 'تم قفل رابط الدخول مؤقتاً' : 'Access Temporarily Locked';
      case 'expired':
        return isAr ? 'انتهت صلاحية رابط الدخول' : 'Access Link Expired';
      case 'revoked':
        return isAr ? 'تم إلغاء رابط الدخول' : 'Access Link Revoked';
      case 'signed':
        return isAr ? 'تم توقيع العقد مسبقاً' : 'Agreement Already Signed';
      default:
        return isAr ? 'الرابط غير صالح' : 'Access Link Unavailable';
    }
  })();

  const totals = agreement ? computeAgreementTotals(agreement) : null;

  return (
    <div className="min-h-dvh bg-bm-canvas pb-12 safe-bottom-lg">
      <header className="no-print bg-bm-navy text-white px-3 sm:px-4 safe-top sticky top-0 z-20 shadow-sm">
        <div className="max-w-2xl mx-auto h-14 flex items-center justify-between gap-2 sm:gap-3 min-w-0">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1">
            <BmLogo variant="onDark" className="h-6 sm:h-7 w-auto shrink-0" />
            <span className="font-bold text-[13px] sm:text-sm truncate">{brandName}</span>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setLang(isAr ? 'en' : 'ar')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 sm:px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{isAr ? 'EN' : 'العربية'}</span>
            </button>
            {stage === 'verified' && (
              <button
                type="button"
                onClick={handleSignOut}
                title={isAr ? 'تسجيل الخروج' : 'Sign Out'}
                aria-label={isAr ? 'تسجيل الخروج' : 'Sign Out'}
                className="w-9 h-9 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer shrink-0"
              >
                <LogOut className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="no-print max-w-2xl mx-auto px-3 sm:px-4 pt-5 sm:pt-8">
        {stage === 'checking' && (
          <div className="bg-white rounded-2xl border border-bm-border p-10 text-center space-y-3">
            <Loader2 className="w-7 h-7 animate-spin text-bm-teal mx-auto" />
            <p className="text-sm text-bm-muted">
              {isAr ? 'جارٍ التحقق من الرابط...' : 'Checking secure access link...'}
            </p>
          </div>
        )}

        {stage === 'unavailable' && (
          <div className="max-w-md mx-auto bg-white rounded-2xl border border-bm-border p-7 sm:p-8 text-center space-y-4">
            {linkStatus?.status === 'signed' ? (
              <CheckCircle2 className="w-12 h-12 text-bm-teal mx-auto" />
            ) : (
              <FileWarning className="w-11 h-11 text-amber-600 mx-auto" />
            )}
            <h1 className="text-xl font-bold text-bm-navy">{unavailableHeading}</h1>
            <p className="text-sm text-bm-muted leading-relaxed">
              {linkStatus?.error ||
                (isAr
                  ? 'يرجى التواصل مع شركة بن محمد لتأجير السيارات للحصول على رابط دخول جديد.'
                  : 'Please contact BM Car Rental if you need a new secure access link.')}
            </p>
            {contactDigits && (
              <a
                href={`tel:+${contactDigits}`}
                className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-xl bg-bm-teal hover:bg-bm-teal-hover text-white text-sm font-semibold transition-colors"
              >
                <Phone className="w-4 h-4" />
                <span>{isAr ? 'التواصل مع الشركة' : 'Contact Company'}</span>
              </a>
            )}
          </div>
        )}

        {stage === 'code_gate' && (
          <div className="max-w-md mx-auto bg-white rounded-2xl border border-bm-border shadow-sm p-5 sm:p-8 space-y-6">
            <div className="text-center space-y-3">
              <div className="inline-flex items-center justify-center px-4 py-2.5 rounded-2xl bg-bm-field border border-bm-border/70">
                <BmLogo variant="brand" className="h-9 w-auto" />
              </div>
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-bm-teal">
                  <Lock className="w-3.5 h-3.5" />
                  <span>{isAr ? 'تحقق آمن' : 'Two-Factor Verification'}</span>
                </div>
                <h1 className="text-xl sm:text-2xl font-bold text-bm-navy">
                  {isAr ? 'وصول آمن إلى العقد' : 'Secure Agreement Access'}
                </h1>
                <p className="text-sm text-bm-muted leading-relaxed">
                  {isAr
                    ? 'أدخل رمز الدخول المكون من ٤ أرقام الذي وصلك في رسالة منفصلة لعرض عقدك.'
                    : 'Enter the 4-digit access code sent to you in a separate message to view your rental agreement.'}
                </p>
              </div>
            </div>

            <form onSubmit={handleVerifySubmit} className="space-y-5">
              <div className="flex items-center justify-center gap-2 min-[360px]:gap-3" dir="ltr">
                {digits.map((digit, index) => (
                  <input
                    key={index}
                    ref={(el) => {
                      digitRefs.current[index] = el;
                    }}
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    autoComplete={index === 0 ? 'one-time-code' : 'off'}
                    maxLength={4}
                    value={digit}
                    onChange={(e) => setDigitAt(index, e.target.value)}
                    onKeyDown={(e) => handleDigitKeyDown(index, e)}
                    aria-label={isAr ? `الرقم ${index + 1}` : `Digit ${index + 1} of 4`}
                    className="w-12 h-14 min-[360px]:w-14 min-[360px]:h-16 sm:w-16 sm:h-18 rounded-2xl border-2 border-bm-border bg-bm-canvas text-center font-mono text-2xl sm:text-3xl font-bold text-bm-navy focus:outline-none focus:border-bm-teal focus:bg-white focus:ring-4 focus:ring-bm-teal/15 transition-all"
                  />
                ))}
              </div>

              {verifyError && (
                <div
                  role="alert"
                  className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-sm text-red-800 text-center"
                >
                  {verifyError}
                </div>
              )}

              {typeof remainingAttempts === 'number' && remainingAttempts > 0 && verifyError && (
                <p className="text-xs text-amber-800 text-center font-medium">
                  {isAr
                    ? `المحاولات المتبقية قبل القفل: ${remainingAttempts}`
                    : `Remaining attempts before temporary lock: ${remainingAttempts}`}
                </p>
              )}

              <button
                type="submit"
                disabled={verifying || digits.join('').length !== 4}
                className="w-full h-12 rounded-xl bg-bm-teal hover:bg-bm-teal-hover text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
              >
                {verifying ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ShieldCheck className="w-4 h-4" />
                )}
                <span>{isAr ? 'تحقق ومتابعة' : 'Verify & Continue'}</span>
              </button>
            </form>

            {contactDigits && (
              <div className="pt-3 border-t border-bm-border/70 text-center">
                <a
                  href={`tel:+${contactDigits}`}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-bm-muted hover:text-bm-teal transition-colors"
                >
                  <Phone className="w-3.5 h-3.5" />
                  <span>{isAr ? 'هل تحتاج مساعدة؟ تواصل مع الشركة' : 'Need help? Contact Company'}</span>
                </a>
              </div>
            )}
          </div>
        )}

        {stage === 'verified' && agreement && (
          <div className="space-y-4">
            {!canSign && (
              <div className="bg-bm-teal-tint border border-bm-teal-border rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="w-7 h-7 text-bm-teal shrink-0 mt-0.5" />
                  <div>
                    <h1 className="text-base sm:text-lg font-bold text-bm-navy">
                      {isAr ? 'تم توقيع هذا العقد' : 'Agreement Signed'}
                    </h1>
                    <p className="text-xs sm:text-sm text-bm-muted mt-0.5">
                      {isAr
                        ? `تم اعتماد توقيعك للعقد رقم #${agreement.agreementNumber}. يمكنك تحميل نسخة PDF أدناه.`
                        : `Your signature for Agreement #${agreement.agreementNumber} is recorded. You can download your PDF copy below.`}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  disabled={exportingPdf}
                  className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-xl bg-bm-teal hover:bg-bm-teal-hover text-white text-sm font-semibold whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
                >
                  {exportingPdf ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  <span>{isAr ? 'تحميل PDF' : 'Download PDF'}</span>
                </button>
              </div>
            )}

            {pdfError && (
              <div
                role="alert"
                className="rounded-2xl bg-red-50 border border-red-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm text-red-800"
              >
                <span>{pdfError}</span>
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  disabled={exportingPdf}
                  className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-lg bg-white border border-red-300 text-xs font-semibold text-red-800 hover:bg-red-100 shrink-0 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{isAr ? 'إعادة المحاولة' : 'Retry'}</span>
                </button>
              </div>
            )}

            <div className="bg-white rounded-2xl border border-bm-border p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-bm-navy">
                    {canSign
                      ? isAr
                        ? 'مراجعة وتوقيع العقد'
                        : 'Review & Sign Agreement'
                      : isAr
                        ? 'ملخص عقد التأجير'
                        : 'Rental Agreement Summary'}
                  </h2>
                  <p className="text-xs text-bm-muted mt-0.5 font-mono tabular-nums">
                    #{agreement.agreementNumber} · {formatDisplayDate(agreement.agreementDate)}
                  </p>
                </div>
                {canSign && (
                  <button
                    type="button"
                    onClick={handleDownloadPdf}
                    disabled={exportingPdf}
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-bm-border text-xs font-semibold text-bm-navy hover:border-bm-teal hover:text-bm-teal cursor-pointer shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>PDF</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-3 pt-3 border-t border-bm-border/70 text-sm">
                <div className="min-w-0">
                  <div className="text-xs text-bm-muted">{isAr ? 'المستأجر' : 'Customer'}</div>
                  <div className="font-semibold text-bm-navy break-words">{agreement.renterName || '—'}</div>
                </div>
                <div className="min-w-0">
                  <div className="text-xs text-bm-muted">{isAr ? 'السيارة' : 'Vehicle'}</div>
                  <div className="font-semibold text-bm-navy break-words">
                    {agreement.typeOfVehicle || '—'} ({agreement.plateNumber || '—'})
                  </div>
                </div>
                <div className="min-w-0">
                  <div className="text-xs text-bm-muted">{isAr ? 'فترة التأجير' : 'Rental Period'}</div>
                  <div className="font-mono text-xs font-medium text-bm-navy tabular-nums break-words">
                    {formatDisplayDate(agreement.fromDate)} → {formatDisplayDate(agreement.toDate)}
                  </div>
                </div>
                <div className="min-w-0">
                  <div className="text-xs text-bm-muted">{isAr ? 'الإجمالي' : 'Total Amount'}</div>
                  <div className="font-mono font-bold text-bm-teal tabular-nums">
                    {totals ? `${formatOmr(totals.grandTotalOmr)} OMR` : '—'}
                  </div>
                </div>
              </div>
            </div>

            {agreement.damageMarkers.length > 0 && (
              <div className="bg-white rounded-2xl border border-bm-border p-4 sm:p-5 space-y-2 overflow-hidden">
                <h3 className="text-sm font-bold text-bm-navy">
                  {isAr ? 'حالة المركبة الموثقة' : 'Recorded Vehicle Inspection'}
                </h3>
                <VehicleDamageDiagram markers={agreement.damageMarkers} compact />
              </div>
            )}

            {/* Collapsible Responsive 4-Page Contract Preview */}
            <div className="bg-white rounded-2xl border border-bm-border p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowContractPreview((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-bm-teal hover:underline cursor-pointer"
                >
                  <Eye className="w-4 h-4 shrink-0" />
                  <span>
                    {showContractPreview
                      ? isAr
                        ? 'إخفاء معاينة العقد الكامل'
                        : 'Hide Full Contract Preview'
                      : isAr
                        ? 'معاينة العقد الكامل (٤ صفحات)'
                        : 'Preview Full Contract (4 Pages)'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setFullScreenPreview(true)}
                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-bm-border bg-bm-canvas text-xs font-semibold text-bm-navy hover:border-bm-teal hover:text-bm-teal cursor-pointer shrink-0"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>{isAr ? 'ملء الشاشة' : 'Full Screen'}</span>
                </button>
              </div>
              {showContractPreview && (
                <div className="pt-2 border-t border-bm-border/70">
                  <ScaledContractPreview agreement={agreement} />
                </div>
              )}
            </div>

            <div className="bg-white rounded-2xl border border-bm-border p-4 sm:p-5 space-y-4">
              <div>
                <button
                  type="button"
                  onClick={() => setShowTerms((v) => !v)}
                  className="text-sm font-semibold text-bm-teal hover:underline cursor-pointer"
                >
                  {showTerms
                    ? isAr
                      ? 'إخفاء الشروط والأحكام'
                      : 'Hide Terms & Conditions'
                    : isAr
                      ? 'قراءة الشروط والأحكام الكاملة'
                      : 'Read Full Terms & Conditions'}
                </button>
                {showTerms && (
                  <div className="mt-3 max-h-60 overflow-y-auto rounded-xl bg-bm-field p-3 text-xs leading-relaxed text-bm-navy space-y-1.5 border border-bm-border">
                    {(isAr ? ARABIC_TERMS : ENGLISH_TERMS).map((line, i) => (
                      <p key={i}>{line}</p>
                    ))}
                  </div>
                )}
              </div>

              {canSign ? (
                <form onSubmit={handleSignSubmit} className="space-y-4 pt-2 border-t border-bm-border/70">
                  <div>
                    <label className="text-sm font-semibold text-bm-navy block mb-1.5">
                      {isAr ? 'الاسم الكامل للمستأجر' : 'Full Name'}
                    </label>
                    <input
                      type="text"
                      value={hirerName}
                      onChange={(e) => setHirerName(e.target.value)}
                      className="w-full min-w-0 h-11 px-3.5 rounded-xl border border-bm-border bg-white text-base sm:text-sm text-bm-navy focus:outline-none focus:ring-2 focus:ring-bm-teal/30 focus:border-bm-teal"
                      required
                    />
                  </div>

                  <div className="pt-2 border-t border-bm-border/60">
                    <IdPhotoUploader
                      lang={lang}
                      mode="customer"
                      value={docImages}
                      onChange={setDocImages}
                      agreementNumber={agreement.agreementNumber}
                      alreadyUploadedSides={agreement.uploadedIdSides}
                    />
                  </div>

                  <div className="pt-2 border-t border-bm-border/60">
                    <SignaturePad
                      label={isAr ? 'توقيع المستأجر' : 'Customer Signature'}
                      value={signature}
                      onChange={setSignature}
                      placeholder={isAr ? 'وقّع هنا بإصبعك' : 'Sign here with your finger or mouse'}
                      clearLabel={isAr ? 'مسح' : 'Clear'}
                      required
                    />
                  </div>

                  <label className="flex items-start gap-2.5 text-sm text-bm-navy cursor-pointer">
                    <input
                      type="checkbox"
                      checked={agreedTerms}
                      onChange={(e) => setAgreedTerms(e.target.checked)}
                      className="mt-1 w-4 h-4 accent-bm-teal shrink-0"
                    />
                    <span>
                      {isAr
                        ? 'أقر بأنني قرأت الشروط والأحكام وفحص المركبة وأوافق على جميع بنود هذا العقد.'
                        : 'I certify that I have read the rental terms and vehicle inspection above and agree to this contract.'}
                    </span>
                  </label>

                  {submitError && (
                    <div
                      role="alert"
                      className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-sm text-red-800"
                    >
                      {submitError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full h-12 rounded-xl bg-bm-teal hover:bg-bm-teal-hover text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>
                      {isAr ? 'اعتماد التوقيع وإرسال العقد' : 'Submit Signed Agreement'}
                    </span>
                  </button>
                </form>
              ) : (
                <div className="pt-2 border-t border-bm-border/70 space-y-4">
                  {agreement.hirerSignature && (
                    <div className="space-y-2">
                      <div className="text-xs font-semibold text-bm-muted">
                        {isAr ? 'التوقيع المسجل' : 'Submitted Signature'}
                      </div>
                      <div className="max-w-xs h-24 p-3 border border-bm-border rounded-xl bg-bm-canvas/60 flex items-center justify-center">
                        <ProtectedImage
                          src={agreement.hirerSignature}
                          alt={isAr ? 'توقيع المستأجر' : 'Customer signature'}
                          dataSigKind="hirer_signature"
                          className="max-h-full max-w-full object-contain"
                          retryLabel={isAr ? 'إعادة المحاولة' : 'Retry'}
                        />
                      </div>
                    </div>
                  )}

                  {Array.isArray(agreement.uploadedIdSides) && agreement.uploadedIdSides.length > 0 && (
                    <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3.5 space-y-2">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-900">
                        <Lock className="w-3.5 h-3.5 shrink-0" />
                        <span>{isAr ? 'تم استلام صور البطاقة الشخصية' : 'Civil ID Received'}</span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {agreement.uploadedIdSides.includes('id_front') && (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 bg-white border border-emerald-200 rounded-lg px-2.5 py-1">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>{isAr ? 'الوجه الأمامي' : 'Civil ID – Front'}</span>
                          </span>
                        )}
                        {agreement.uploadedIdSides.includes('id_back') && (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 bg-white border border-emerald-200 rounded-lg px-2.5 py-1">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>{isAr ? 'الوجه الخلفي' : 'Civil ID – Back'}</span>
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-emerald-800/90 leading-snug">
                        {isAr
                          ? 'تم حفظ الصور بخصوصية لدى موظفي شركة بن محمد فقط ولا تظهر في ملف PDF.'
                          : 'Stored privately for BM Car Rental staff only and excluded from the agreement PDF.'}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Offscreen A4 capture sandbox for verified customer PDF download (isolated from layout width) */}
      {stage === 'verified' && agreement && (
        <>
          <div aria-hidden="true" className="pdf-capture-sandbox">
            <div className="pdf-capture-canvas">
              <ContractDocument agreement={agreement} pageRefs={captureRefs} captureMode />
            </div>
          </div>
          <div className="print-only-root hidden">
            <ContractDocument agreement={agreement} captureMode />
          </div>
          {fullScreenPreview && (
            <PdfPreviewModal
              agreement={agreement}
              lang={lang}
              onClose={() => setFullScreenPreview(false)}
              onDownloadPdf={handleDownloadPdf}
              exportingPdf={exportingPdf}
            />
          )}
        </>
      )}
    </div>
  );
}
