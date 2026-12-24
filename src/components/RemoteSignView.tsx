import React, { useEffect, useState } from 'react';
import { CheckCircle2, FileWarning, Globe } from 'lucide-react';
import { BmLogo } from './BmLogo';
import { SignaturePad } from './SignaturePad';
import { VehicleDamageDiagram } from './VehicleDamageDiagram';
import { COMPANY_INFO, ENGLISH_TERMS, ARABIC_TERMS } from '../data/contractTerms';
import {
  computeAgreementTotals,
  formatDisplayDate,
  formatOmr,
  type Language,
  type LeftDocOption,
  type RentalAgreement,
} from '../types/agreement';
import { fetchBySignToken, submitRemoteSignature } from '../utils/storage';

interface RemoteSignViewProps {
  token: string;
}

export function RemoteSignView({ token }: RemoteSignViewProps) {
  const [lang, setLang] = useState<Language>('en');
  const [loading, setLoading] = useState(true);
  const [agreement, setAgreement] = useState<RentalAgreement | null>(null);
  const [error, setError] = useState('');
  const [hirerName, setHirerName] = useState('');
  const [signature, setSignature] = useState('');
  const [leftDoc, setLeftDoc] = useState<LeftDocOption>('none');
  const [agreedTerms, setAgreedTerms] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [showTerms, setShowTerms] = useState(false);

  const isAr = lang === 'ar';

  useEffect(() => {
    document.documentElement.dir = isAr ? 'rtl' : 'ltr';
    document.documentElement.lang = isAr ? 'ar' : 'en';
  }, [isAr]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchBySignToken(token).then((found) => {
      if (!active) return;
      if (!found) {
        setError(
          isAr
            ? 'رابط التوقيع غير صالح أو انتهت صلاحيته.'
            : 'This signing link is invalid or has expired.'
        );
      } else {
        setAgreement(found);
        setHirerName(found.hirerName || found.renterName || '');
        setLeftDoc(found.leftDocumentOption || 'none');
        if (found.status === 'signed' && found.hirerSignature) {
          setSignature(found.hirerSignature);
          setSubmitted(true);
        }
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!signature) {
      setError(isAr ? 'يرجى التوقيع في المربع أدناه.' : 'Please sign in the box below.');
      return;
    }
    if (!agreedTerms) {
      setError(isAr ? 'يرجى الموافقة على شروط العقد.' : 'Please confirm you agree to the rental terms.');
      return;
    }
    setError('');
    setSubmitting(true);
    const result = await submitRemoteSignature(token, {
      hirerSignature: signature,
      hirerName: hirerName.trim(),
      leftDocumentOption: leftDoc,
      agreedTerms: true,
    });
    setSubmitting(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    if (result.agreement) {
      setAgreement(result.agreement);
    }
    setSubmitted(true);
  };

  const totals = agreement ? computeAgreementTotals(agreement) : null;

  return (
    <div className="min-h-screen bg-bm-canvas pb-12">
      <header className="bg-bm-navy text-white px-4 py-3.5 sticky top-0 z-20 shadow-sm">
        <div className="max-w-2xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <BmLogo variant="onDark" className="h-8 w-auto shrink-0" />
            <span className="font-bold text-sm truncate">
              {isAr ? COMPANY_INFO.nameAr : COMPANY_INFO.shortEn}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setLang(isAr ? 'en' : 'ar')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Globe className="w-3.5 h-3.5" />
            {isAr ? 'EN' : 'العربية'}
          </button>
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 pt-6">
        {loading ? (
          <div className="bg-white rounded-2xl border border-bm-border p-8 text-center text-sm text-bm-muted">
            {isAr ? 'جارٍ تحميل العقد...' : 'Loading rental agreement...'}
          </div>
        ) : !agreement ? (
          <div className="bg-white rounded-2xl border border-bm-border p-8 text-center space-y-3">
            <FileWarning className="w-10 h-10 text-amber-600 mx-auto" />
            <h1 className="text-lg font-bold text-bm-navy">
              {isAr ? 'تعذر العثور على العقد' : 'Agreement Not Found'}
            </h1>
            <p className="text-sm text-bm-muted">{error}</p>
          </div>
        ) : submitted ? (
          <div className="bg-white rounded-2xl border border-bm-border p-8 text-center space-y-4">
            <CheckCircle2 className="w-12 h-12 text-bm-teal mx-auto" />
            <h1 className="text-xl font-bold text-bm-navy">
              {isAr ? 'تم توقيع العقد بنجاح' : 'Agreement Signed Successfully'}
            </h1>
            <p className="text-sm text-bm-muted">
              {isAr
                ? `شكراً لك ${hirerName || agreement.renterName}. تم استلام توقيعك للعقد رقم #${agreement.agreementNumber}.`
                : `Thank you ${hirerName || agreement.renterName}. Your signature for Agreement #${agreement.agreementNumber} has been saved.`}
            </p>
            {signature && (
              <div className="max-w-xs mx-auto p-3 border border-bm-border rounded-xl bg-bm-canvas/60">
                <img
                  src={signature}
                  alt="Submitted signature"
                  referrerPolicy="no-referrer"
                  className="h-20 mx-auto object-contain"
                />
              </div>
            )}
            <a
              href="/"
              className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-bm-teal text-white text-sm font-semibold hover:bg-bm-teal-hover transition-colors"
            >
              {isAr ? 'العودة للرئيسية' : 'Back to BM Car Rental'}
            </a>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="bg-white rounded-2xl border border-bm-border p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h1 className="text-xl font-bold text-bm-navy">
                    {isAr ? 'توقيع عقد تأجير سيارة' : 'Sign Car Rental Agreement'}
                  </h1>
                  <p className="text-xs text-bm-muted mt-0.5 font-mono tabular-nums">
                    {isAr ? `عقد رقم #${agreement.agreementNumber}` : `Agreement #${agreement.agreementNumber}`}
                    {' · '}
                    {formatDisplayDate(agreement.agreementDate)}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-bm-border/70 text-sm">
                <div>
                  <div className="text-xs text-bm-muted">{isAr ? 'اسم المستأجر' : 'Customer'}</div>
                  <div className="font-semibold text-bm-navy">{agreement.renterName || '—'}</div>
                </div>
                <div>
                  <div className="text-xs text-bm-muted">{isAr ? 'السيارة' : 'Vehicle'}</div>
                  <div className="font-semibold text-bm-navy">
                    {agreement.typeOfVehicle || '—'} ({agreement.plateNumber || '—'})
                  </div>
                </div>
                <div>
                  <div className="text-xs text-bm-muted">{isAr ? 'فترة التأجير' : 'Rental Period'}</div>
                  <div className="font-mono text-xs font-medium text-bm-navy tabular-nums">
                    {formatDisplayDate(agreement.fromDate)} → {formatDisplayDate(agreement.toDate)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-bm-muted">{isAr ? 'الإجمالي' : 'Total Amount'}</div>
                  <div className="font-mono font-bold text-bm-teal tabular-nums">
                    {totals ? `${formatOmr(totals.grandTotalOmr)} OMR` : '—'}
                  </div>
                </div>
              </div>
            </div>

            {agreement.damageMarkers.length > 0 && (
              <div className="bg-white rounded-2xl border border-bm-border p-5 space-y-2">
                <h2 className="text-sm font-bold text-bm-navy">
                  {isAr ? 'حالة المركبة الموثقة' : 'Recorded Vehicle Inspection'}
                </h2>
                <VehicleDamageDiagram markers={agreement.damageMarkers} compact />
              </div>
            )}

            <div className="bg-white rounded-2xl border border-bm-border p-5 space-y-4">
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
                  <div className="mt-3 max-h-56 overflow-y-auto rounded-xl bg-bm-field p-3 text-xs leading-relaxed text-bm-navy space-y-1.5 border border-bm-border">
                    {(isAr ? ARABIC_TERMS : ENGLISH_TERMS).map((line, i) => (
                      <p key={i}>{line}</p>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-semibold text-bm-navy">
                  {isAr ? 'الاسم الكامل للمستأجر' : 'Full Name'}
                </label>
                <input
                  type="text"
                  value={hirerName}
                  onChange={(e) => setHirerName(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl border border-bm-border bg-white text-sm text-bm-navy focus:outline-none focus:ring-2 focus:ring-bm-teal/30 focus:border-bm-teal"
                  required
                />
              </div>

              <SignaturePad
                label={isAr ? 'توقيع المستأجر' : 'Customer Signature'}
                value={signature}
                onChange={setSignature}
                placeholder={isAr ? 'وقّع هنا بإصبعك' : 'Sign here with your finger or mouse'}
                clearLabel={isAr ? 'مسح' : 'Clear'}
                required
              />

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

              {error && (
                <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-sm text-red-800">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-12 rounded-xl bg-bm-teal hover:bg-bm-teal-hover text-white font-semibold text-sm transition-colors disabled:opacity-60 cursor-pointer"
              >
                {submitting
                  ? isAr
                    ? 'جارٍ الإرسال...'
                    : 'Submitting...'
                  : isAr
                    ? 'اعتماد التوقيع وإرسال العقد'
                    : 'Sign & Submit Agreement'}
              </button>
            </div>
          </form>
        )}
      </main>
    </div>
  );
}
