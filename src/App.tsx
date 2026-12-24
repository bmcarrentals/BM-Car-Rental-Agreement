import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardCopy,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FilePlus2,
  FileText,
  Link2,
  Loader2,
  LogOut,
  Maximize2,
  MessageCircle,
  Minus,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  Settings,
  ShieldOff,
  Trash2,
  Undo2,
} from 'lucide-react';
import { BmLogo } from './components/BmLogo';
import { ContractDocument } from './components/ContractDocument';
import { ScaledContractPreview } from './components/ScaledContractPreview';
import { PdfPreviewModal } from './components/PdfPreviewModal';
import { VehicleDamageDiagram } from './components/VehicleDamageDiagram';
import { SignaturePad } from './components/SignaturePad';
import { AgreementsHistory } from './components/AgreementsHistory';
import { StaffAuthGate } from './components/StaffAuthGate';
import { SettingsModal } from './components/SettingsModal';
import { ShareAccessModal, type ActiveShareData } from './components/ShareAccessModal';
import { SelectWithOther } from './components/SelectWithOther';
import { IdPhotoUploader } from './components/IdPhotoUploader';
import { FleetManagerModal } from './components/FleetManagerModal';
import { COMPANY_INFO } from './data/contractTerms';
import {
  COUNTRIES,
  OMAN_LOCATIONS,
  OMAN_PLATE_CODES,
  TIME_HOURS,
  TIME_MINUTES,
  VEHICLE_COLOURS,
} from './data/options';
import { t } from './i18n/translations';
import {
  addDaysIso,
  calcDaysBetween,
  computeAgreementTotals,
  createEmptyAgreement,
  formatDisplayDate,
  formatOmr,
  type FleetVehicle,
  type Language,
  type LeftDocOption,
  type RatePlan,
  type RentalAgreement,
} from './types/agreement';
import {
  ApiError,
  clearAllClientAuthState,
  clearDraftLocally,
  createSigningLink,
  deleteAgreementRecord,
  fetchAgreementById,
  fetchAgreements,
  fetchAuthStatus,
  fetchFleetVehicles,
  getNextAgreementNumber,
  loadDraftLocally,
  logoutAllDevices,
  logoutStaff,
  revokeSigningLink,
  saveAgreementRecord,
  saveDraftLocally,
  type AppSettings,
  type CompanyBranding,
  type StaffUser,
} from './utils/storage';
import { exportContractPagesToPdf, waitForAgreementRender } from './utils/pdfExport';
import { clearProtectedImageCache } from './utils/protectedImage';

type AppView = 'wizard' | 'history';

function InputLabel({
  children,
  required,
}: {
  children: React.ReactNode;
  required?: boolean;
}) {
  return (
    <label className="block text-sm font-semibold text-bm-navy mb-1.5">
      {children}
      {required && <span className="text-red-600 ms-1">*</span>}
    </label>
  );
}

const inputCls =
  'w-full min-w-0 max-w-full h-11 px-3.5 rounded-xl border border-bm-border bg-white text-base sm:text-sm text-bm-navy placeholder:text-bm-muted/65 focus:outline-none focus:ring-2 focus:ring-bm-teal/30 focus:border-bm-teal transition-colors';

const monoInputCls = `${inputCls} font-mono tabular-nums`;

export default function App() {
  const { signToken, resetToken } = useMemo(() => {
    if (typeof window === 'undefined') return { signToken: '', resetToken: '' };
    const params = new URLSearchParams(window.location.search);
    return {
      signToken: params.get('sign') || '',
      resetToken: params.get('reset') || '',
    };
  }, []);

  if (resetToken) {
    return (
      <Suspense fallback={<RouteFallback />}>
        <LazyPasswordResetView token={resetToken} />
      </Suspense>
    );
  }

  if (signToken) {
    return (
      <Suspense fallback={<RouteFallback />}>
        <LazyRemoteSignView token={signToken} />
      </Suspense>
    );
  }

  return <AuthenticatedPortal />;
}

const LazyRemoteSignView = lazy(() =>
  import('./components/RemoteSignView').then((m) => ({ default: m.RemoteSignView }))
);
const LazyPasswordResetView = lazy(() =>
  import('./components/PasswordResetView').then((m) => ({ default: m.PasswordResetView }))
);

function RouteFallback() {
  return (
    <div className="min-h-dvh flex items-center justify-center bg-bm-canvas">
      <Loader2 className="w-7 h-7 animate-spin text-bm-teal" />
    </div>
  );
}

function AuthenticatedPortal() {
  const [lang, setLang] = useState<Language>('en');
  const [authLoading, setAuthLoading] = useState(true);
  const [staffUser, setStaffUser] = useState<StaffUser | null>(null);
  const [passwordNotConfigured, setPasswordNotConfigured] = useState(false);
  const [emailConfigured, setEmailConfigured] = useState(true);
  const [company, setCompany] = useState<CompanyBranding | undefined>(undefined);
  const [authError, setAuthError] = useState('');
  const [authNotice, setAuthNotice] = useState('');
  const [logoutAction, setLogoutAction] = useState<'single' | 'all' | null>(null);
  const [logoutError, setLogoutError] = useState('');
  const logoutInFlightRef = useRef(false);
  const loggingOut = logoutAction !== null;

  useEffect(() => {
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.lang = lang === 'ar' ? 'ar' : 'en';
  }, [lang]);

  useEffect(() => {
    let active = true;
    const checkSession = () => {
      fetchAuthStatus()
        .then((status) => {
          if (!active) return;
          setStaffUser(status.user);
          setPasswordNotConfigured(Boolean(status.passwordNotConfigured));
          setEmailConfigured(status.emailConfigured !== false);
          if (status.company) {
            setCompany(status.company);
            if (status.company.defaultLanguage === 'ar' || status.company.defaultLanguage === 'en') {
              setLang(status.company.defaultLanguage);
            }
          }
        })
        .catch((err) => {
          if (!active) return;
          setAuthError(err instanceof Error ? err.message : 'Unable to reach server.');
        })
        .finally(() => {
          if (active) setAuthLoading(false);
        });
    };

    checkSession();

    // Prevent bfcache (iOS Safari / Android Chrome Back button) from restoring an old signed-in screen.
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        setAuthLoading(true);
        checkSession();
      }
    };
    window.addEventListener('pageshow', handlePageShow);

    return () => {
      active = false;
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, []);

  const completeClientLogout = ({ error = '', notice = '' }: { error?: string; notice?: string } = {}) => {
    logoutInFlightRef.current = true;
    clearAllClientAuthState();
    setStaffUser(null);
    setLogoutAction(null);
    setLogoutError('');
    setAuthError(error);
    setAuthNotice(notice);
    if (typeof window !== 'undefined') {
      try {
        window.history.replaceState(null, '', window.location.pathname);
      } catch {
        // ignore
      }
    }
  };

  const runLogout = async (mode: 'single' | 'all'): Promise<boolean> => {
    if (logoutInFlightRef.current) return false;
    logoutInFlightRef.current = true;
    setLogoutAction(mode);
    setLogoutError('');
    const copy = t(lang);
    try {
      if (mode === 'all') {
        await logoutAllDevices();
        completeClientLogout({ notice: copy.logoutAllSuccess });
      } else {
        await logoutStaff();
        completeClientLogout({ notice: copy.loggedOutSuccess });
      }
      return true;
    } catch (err) {
      logoutInFlightRef.current = false;
      const baseNetworkMsg =
        mode === 'all' ? copy.logoutAllNetworkError : copy.logoutNetworkError;
      const msg =
        err instanceof ApiError && err.status === 0
          ? err.detail
            ? `${baseNetworkMsg} (${err.detail})`
            : baseNetworkMsg
          : err instanceof Error && err.message
            ? err.message
            : mode === 'all'
              ? copy.logoutAllFailed
              : copy.logoutFailed;
      setLogoutError(msg);
      return false;
    } finally {
      setLogoutAction(null);
    }
  };

  const handleSignOut = (): Promise<boolean> => runLogout('single');
  const handleSignOutAll = (): Promise<boolean> => runLogout('all');

  const handleForceLogin = (message: string, tone: 'notice' | 'error' = 'notice') => {
    completeClientLogout(tone === 'error' ? { error: message } : { notice: message });
  };

  if (authLoading) {
    return (
      <div className="min-h-dvh bg-bm-canvas flex items-center justify-center p-6">
        <div className="inline-flex items-center gap-2.5 text-sm font-semibold text-bm-navy">
          <Loader2 className="w-5 h-5 animate-spin text-bm-teal" />
          <span>{lang === 'ar' ? 'جارٍ التحقق...' : 'Loading BM Car Rental...'}</span>
        </div>
      </div>
    );
  }

  if (!staffUser) {
    return (
      <StaffAuthGate
        lang={lang}
        onToggleLang={() => setLang((prev) => (prev === 'en' ? 'ar' : 'en'))}
        onAuthenticated={(user) => {
          logoutInFlightRef.current = false;
          setStaffUser(user);
          setPasswordNotConfigured(false);
          setAuthError('');
          setAuthNotice('');
          setLogoutError('');
          setLogoutAction(null);
        }}
        passwordNotConfigured={passwordNotConfigured}
        emailConfigured={emailConfigured}
        company={company}
        initialError={authError}
        initialNotice={authNotice}
      />
    );
  }

  return (
    <MainAgreementApp
      lang={lang}
      setLang={setLang}
      staffUser={staffUser}
      loggingOut={loggingOut}
      logoutAction={logoutAction}
      logoutError={logoutError}
      onClearLogoutError={() => setLogoutError('')}
      onSignOut={handleSignOut}
      onSignOutAll={handleSignOutAll}
      onForceLogin={handleForceLogin}
      logoutInFlightRef={logoutInFlightRef}
      onCompanyUpdated={(settings: AppSettings) => {
        setCompany({
          name: settings.companyName,
          nameAr: settings.companyNameAr,
          phone: settings.companyPhone,
          email: settings.companyEmail,
          defaultLanguage: settings.defaultLanguage,
        });
      }}
      onSessionExpired={() => {
        completeClientLogout({ error: t(lang).sessionExpired });
      }}
    />
  );
}

// Main authenticated portal workspace

function MainAgreementApp({
  lang,
  setLang,
  staffUser,
  loggingOut,
  logoutAction,
  logoutError,
  onClearLogoutError,
  onSignOut,
  onSignOutAll,
  onForceLogin,
  logoutInFlightRef,
  onCompanyUpdated,
  onSessionExpired,
}: {
  lang: Language;
  setLang: React.Dispatch<React.SetStateAction<Language>>;
  staffUser: StaffUser;
  loggingOut: boolean;
  logoutAction: 'single' | 'all' | null;
  logoutError: string;
  onClearLogoutError: () => void;
  onSignOut: () => Promise<boolean>;
  onSignOutAll: () => Promise<boolean>;
  onForceLogin: (message: string, tone?: 'notice' | 'error') => void;
  logoutInFlightRef: React.MutableRefObject<boolean>;
  onCompanyUpdated: (settings: AppSettings) => void;
  onSessionExpired: () => void;
}) {
  const [view, setView] = useState<AppView>('wizard');
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [previewPage, setPreviewPage] = useState<number>(1);
  const [mobilePreviewOpen, setMobilePreviewOpen] = useState(false);
  const [fullScreenPreview, setFullScreenPreview] = useState(false);
  const [agreements, setAgreements] = useState<RentalAgreement[]>([]);
  const [agreement, setAgreement] = useState<RentalAgreement>(() => {
    const savedDraft = loadDraftLocally();
    if (savedDraft) return savedDraft;
    return createEmptyAgreement('0219');
  });

  const [saving, setSaving] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [pdfError, setPdfError] = useState('');
  const pdfRetryRef = useRef<(() => void) | null>(null);
  const [toast, setToast] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null);
  const [formError, setFormError] = useState('');
  const [serverError, setServerError] = useState('');
  const [hasUnsavedDraft, setHasUnsavedDraft] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [durationDraft, setDurationDraft] = useState<string | null>(null);
  const [creatingLink, setCreatingLink] = useState(false);
  const [revokingLink, setRevokingLink] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showFleetManager, setShowFleetManager] = useState(false);
  const [fleetVehicles, setFleetVehicles] = useState<FleetVehicle[]>([]);
  const [fleetLoading, setFleetLoading] = useState(false);
  const [fleetError, setFleetError] = useState('');
  const [shareModalData, setShareModalData] = useState<ActiveShareData | null>(null);

  const captureRefs = useRef<Array<HTMLDivElement | null>>([]);
  const copy = t(lang);
  const isAr = lang === 'ar';
  const totals = useMemo(() => computeAgreementTotals(agreement), [agreement]);

  const activeFleetVehicles = useMemo(
    () => fleetVehicles.filter((v) => v.isActive && !v.archivedAt),
    [fleetVehicles]
  );

  const loadFleet = async () => {
    setFleetLoading(true);
    setFleetError('');
    try {
      const list = await fetchFleetVehicles();
      setFleetVehicles(list);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onSessionExpired();
        return;
      }
      setFleetError(err instanceof Error ? err.message : copy.fleetLoadError);
    } finally {
      setFleetLoading(false);
    }
  };

  useEffect(() => {
    let mounted = true;
    fetchAgreements()
      .then((list) => {
        if (!mounted) return;
        setServerError('');
        setAgreements(list);
        const hasDraft = Boolean(loadDraftLocally());
        if (!hasDraft && list.length > 0) {
          setAgreement((prev) => ({
            ...prev,
            agreementNumber: getNextAgreementNumber(list),
          }));
        }
      })
      .catch((err) => {
        if (!mounted) return;
        if (err instanceof ApiError && err.status === 401) {
          onSessionExpired();
          return;
        }
        setServerError(err instanceof Error ? err.message : copy.serverLoadFailed);
      });

    setFleetLoading(true);
    fetchFleetVehicles()
      .then((list) => {
        if (!mounted) return;
        setFleetError('');
        setFleetVehicles(list);
      })
      .catch((err) => {
        if (!mounted) return;
        if (err instanceof ApiError && err.status === 401) {
          onSessionExpired();
          return;
        }
        setFleetError(err instanceof Error ? err.message : copy.fleetLoadError);
      })
      .finally(() => {
        if (mounted) setFleetLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (loggingOut || logoutInFlightRef.current) return;
    const timer = window.setTimeout(() => {
      if (!loggingOut && !logoutInFlightRef.current) {
        saveDraftLocally(agreement);
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [agreement, loggingOut, logoutInFlightRef]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const showToast = (text: string, tone: 'ok' | 'err' = 'ok') => {
    setToast({ text, tone });
  };

  const update = <K extends keyof RentalAgreement>(key: K, value: RentalAgreement[K]) => {
    setFormError('');
    setAgreement((prev) => {
      const next = { ...prev, [key]: value };
      if (key === 'renterName') {
        if (!prev.hirerName || prev.hirerName === prev.renterName) {
          next.hirerName = String(value);
        }
      }
      return next;
    });
  };

  const getUnitDays = (plan: RatePlan): number =>
    plan === 'weekly' ? 7 : plan === 'monthly' ? 30 : 1;

  const getMaxUnits = (plan: RatePlan): number =>
    plan === 'weekly' ? 52 : plan === 'monthly' ? 24 : 365;

  const bookingUnitDays = getUnitDays(agreement.ratePlan);
  const bookingUnitCount = Math.max(
    1,
    Math.ceil(Math.max(1, agreement.totalDays || bookingUnitDays) / bookingUnitDays)
  );

  const handleRatePlanChange = (plan: RatePlan) => {
    setDurationDraft(null);
    setHasUnsavedDraft(true);
    setAgreement((prev) => {
      const unitDays = getUnitDays(plan);
      const nextCount = Math.max(1, Math.ceil(Math.max(1, prev.totalDays || 1) / unitDays));
      const nextTotalDays = nextCount * unitDays;
      const toDate = prev.fromDate ? addDaysIso(prev.fromDate, nextTotalDays) : prev.toDate;
      return {
        ...prev,
        ratePlan: plan,
        totalDays: nextTotalDays,
        toDate,
        dateOfReturn: toDate,
      };
    });
  };

  const applyBookingDuration = (rawCount: number, plan: RatePlan = agreement.ratePlan) => {
    const safeCount = Math.min(getMaxUnits(plan), Math.max(1, Math.floor(rawCount)));
    const nextTotalDays = safeCount * getUnitDays(plan);
    setHasUnsavedDraft(true);
    setAgreement((prev) => {
      const toDate = prev.fromDate ? addDaysIso(prev.fromDate, nextTotalDays) : prev.toDate;
      return {
        ...prev,
        totalDays: nextTotalDays,
        toDate,
        dateOfReturn: toDate,
      };
    });
  };

  const handleDurationInputChange = (raw: string) => {
    const cleaned = raw.replace(/\D/g, '');
    setDurationDraft(cleaned);
    if (!cleaned) return;
    const parsed = parseInt(cleaned, 10);
    if (Number.isFinite(parsed) && parsed >= 1) {
      applyBookingDuration(parsed);
    }
  };

  const handleDurationStep = (delta: number) => {
    setDurationDraft(null);
    applyBookingDuration(bookingUnitCount + delta);
  };

  const handleFromDateChange = (fromDate: string) => {
    setDurationDraft(null);
    setHasUnsavedDraft(true);
    setAgreement((prev) => {
      const days = Math.max(1, prev.totalDays || 1);
      const toDate = fromDate ? addDaysIso(fromDate, days) : prev.toDate;
      return {
        ...prev,
        fromDate,
        toDate,
        dateOut: fromDate,
        dateOfReturn: toDate,
        totalDays: days,
      };
    });
  };

  const handleDatesChange = (fromDate: string, toDate: string) => {
    setDurationDraft(null);
    const days = calcDaysBetween(fromDate, toDate);
    setHasUnsavedDraft(true);
    setAgreement((prev) => ({
      ...prev,
      fromDate,
      toDate,
      dateOut: fromDate,
      dateOfReturn: toDate,
      totalDays: days || prev.totalDays,
    }));
  };

  const handleDaysChange = (rawDays: string) => {
    setDurationDraft(null);
    const parsed = Math.min(365, Math.max(1, parseInt(rawDays, 10) || 1));
    setHasUnsavedDraft(true);
    setAgreement((prev) => {
      const toDate = prev.fromDate ? addDaysIso(prev.fromDate, parsed) : prev.toDate;
      return {
        ...prev,
        totalDays: parsed,
        toDate,
        dateOfReturn: toDate,
      };
    });
  };

  const handleSelectVehiclePreset = (vehicleId: string) => {
    const vehicle = activeFleetVehicles.find((v) => v.id === vehicleId);
    if (!vehicle) return;
    setAgreement((prev) => ({
      ...prev,
      typeOfVehicle: vehicle.name,
      plateNumber: vehicle.fullPlate,
      colour: vehicle.colour,
      vehicleClass: vehicle.vehicleClass,
      perDayOmr: vehicle.dailyRateOmr,
      perWeekOmr: vehicle.weeklyRateOmr,
      perMonthOmr: vehicle.monthlyRateOmr,
    }));
  };

  const handleAddDamageMarker = (x: number, y: number) => {
    setAgreement((prev) => ({
      ...prev,
      damageMarkers: [
        ...prev.damageMarkers,
        {
          id: `dm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          x,
          y,
          type: 'scratch',
        },
      ],
    }));
  };

  const handleRemoveDamageMarker = (id: string) => {
    setAgreement((prev) => ({
      ...prev,
      damageMarkers: prev.damageMarkers.filter((m) => m.id !== id),
    }));
  };

  const handleUndoMarker = () => {
    setAgreement((prev) => ({
      ...prev,
      damageMarkers: prev.damageMarkers.slice(0, -1),
    }));
  };

  const handleApiError = (err: unknown, fallbackMessage: string) => {
    if (err instanceof ApiError && err.status === 401) {
      onSessionExpired();
      return;
    }
    const msg = err instanceof Error && err.message ? err.message : fallbackMessage;
    setServerError(msg);
    showToast(msg, 'err');
  };

  const persistAgreement = async (
    statusOverride?: RentalAgreement['status']
  ): Promise<RentalAgreement | null> => {
    setSaving(true);
    setServerError('');
    const derivedStatus: RentalAgreement['status'] =
      statusOverride ||
      (agreement.status === 'returned'
        ? 'returned'
        : agreement.hirerSignature
          ? 'signed'
          : 'draft');
    try {
      const saved = await saveAgreementRecord({
        ...agreement,
        sameAsRenter: false,
        hirerName: agreement.hirerName || agreement.renterName,
        status: derivedStatus,
      });
      setAgreement(saved);
      setAgreements((prev) => {
        const rest = prev.filter((item) => item.id !== saved.id);
        return [saved, ...rest];
      });
      setHasUnsavedDraft(false);
      return saved;
    } catch (err) {
      setHasUnsavedDraft(true);
      handleApiError(err, copy.serverSaveFailed);
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleSaveDraft = async () => {
    const saved = await persistAgreement();
    if (saved) {
      showToast(`${copy.saved} · #${saved.agreementNumber}`);
    }
  };

  const handleGoStep = async (target: 1 | 2 | 3 | 4) => {
    if (target > step) {
      if (step === 1 && !agreement.renterName.trim()) {
        setFormError(copy.requiredName);
        return;
      }
      if (step === 2 && !agreement.typeOfVehicle.trim()) {
        setFormError(copy.requiredVehicle);
        return;
      }
    }
    setFormError('');
    setStep(target);
    if (target === 4) {
      await persistAgreement();
    } else if (target >= 1 && target <= 3) {
      setPreviewPage(target);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleStartNew = () => {
    const nextNum = getNextAgreementNumber(agreements);
    const fresh = createEmptyAgreement(nextNum);
    clearDraftLocally();
    setAgreement({ ...fresh, sameAsRenter: false });
    setStep(1);
    setPreviewPage(1);
    setView('wizard');
    setFormError('');
  };

  const handleOpenAgreement = async (item: RentalAgreement) => {
    setAgreement({ ...item, sameAsRenter: false });
    setPdfError('');
    setView('wizard');
    setStep(item.hirerSignature ? 4 : 1);
    setPreviewPage(1);
    window.scrollTo({ top: 0, behavior: 'smooth' });

    if (item.id) {
      try {
        const fresh = await fetchAgreementById(item.id);
        setAgreements((prev) => prev.map((a) => (a.id === fresh.id ? fresh : a)));
        setAgreement((prev) =>
          prev.id === fresh.id ? { ...fresh, sameAsRenter: false } : prev
        );
        if (fresh.hirerSignature && !item.hirerSignature) {
          clearProtectedImageCache(fresh.hirerSignature);
          setStep(4);
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          onSessionExpired();
        }
      }
    }
  };

  const handleCheckIn = (item: RentalAgreement) => {
    const todayIso = new Date().toISOString().slice(0, 10);
    setAgreement({
      ...item,
      sameAsRenter: false,
      dateOfReturn: item.dateOfReturn || todayIso,
      inChargeReceiptDate: item.inChargeReceiptDate || todayIso,
    });
    setView('wizard');
    setStep(2);
    setPreviewPage(2);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDuplicate = async (item: RentalAgreement) => {
    const nextNum = getNextAgreementNumber(agreements);
    const now = new Date().toISOString();
    const copyItem: RentalAgreement = {
      ...item,
      id: `agr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      signToken: '',
      signTokenActive: false,
      signTokenExpiresAt: null,
      signTokenUsedAt: null,
      agreementNumber: nextNum,
      status: 'draft',
      sameAsRenter: false,
      hirerSignature: '',
      inChargeReceiptSignature: '',
      inChargeReceiptDate: '',
      docImages: [],
      createdAt: now,
      updatedAt: now,
      signedAt: undefined,
    };
    try {
      const saved = await saveAgreementRecord(copyItem);
      setAgreements((prev) => [saved, ...prev]);
      setAgreement(saved);
      setHasUnsavedDraft(false);
      setView('wizard');
      setStep(1);
      showToast(`#${saved.agreementNumber} created`);
    } catch (err) {
      handleApiError(err, copy.serverSaveFailed);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteAgreementRecord(id);
      setAgreements((prev) => prev.filter((item) => item.id !== id));
      if (agreement.id === id) {
        handleStartNew();
      }
      showToast(isAr ? 'تم حذف العقد' : 'Agreement deleted');
    } catch (err) {
      handleApiError(err, copy.serverDeleteFailed);
    }
  };

  const handleMarkReturned = async (item: RentalAgreement) => {
    const updated: RentalAgreement = {
      ...item,
      status: 'returned',
      inChargeReceiptDate: item.inChargeReceiptDate || new Date().toISOString().slice(0, 10),
    };
    try {
      const saved = await saveAgreementRecord(updated);
      setAgreements((prev) => prev.map((a) => (a.id === saved.id ? saved : a)));
      showToast(`#${saved.agreementNumber} · ${copy.returned}`);
    } catch (err) {
      handleApiError(err, copy.serverSaveFailed);
    }
  };

  const getExpiryWarning = (dateStr: string): string => {
    if (!dateStr) return '';
    const today = new Date().toISOString().slice(0, 10);
    if (dateStr < today) return copy.alreadyExpired;
    if (agreement.toDate && dateStr < agreement.toDate) return copy.expiresWarning;
    return '';
  };

  const countryOptions = useMemo(
    () =>
      COUNTRIES.map((c) => ({
        value: c.nameEn,
        label: `${c.flag} ${isAr ? c.nameAr : c.nameEn}`,
      })),
    [isAr]
  );

  const nationalityOptions = useMemo(
    () =>
      COUNTRIES.map((c) => ({
        value: c.nationalityEn,
        label: `${c.flag} ${isAr ? c.nationalityAr : c.nationalityEn}`,
      })),
    [isAr]
  );

  const locationOptions = useMemo(
    () =>
      OMAN_LOCATIONS.map((loc) => ({
        value: loc.value,
        label: isAr ? loc.labelAr : loc.labelEn,
      })),
    [isAr]
  );

  const colourOptions = useMemo(
    () =>
      VEHICLE_COLOURS.map((col) => ({
        value: col.value,
        label: isAr ? col.labelAr : col.labelEn,
      })),
    [isAr]
  );

  const splitTime = (val: string) => {
    const [h, m] = (val || '10:00').split(':');
    const hour = TIME_HOURS.includes(h) ? h : '10';
    const minute = TIME_MINUTES.includes(m) ? m : '00';
    return { hour, minute };
  };

  const splitPlate = (raw: string) => {
    const parts = (raw || '').trim().split(/\s+/);
    if (parts.length >= 2 && OMAN_PLATE_CODES.includes(parts[0].toUpperCase())) {
      return { code: parts[0].toUpperCase(), digits: parts.slice(1).join(' ') };
    }
    return { code: '', digits: raw || '' };
  };

  const buildSigningUrlFromToken = (token: string) => {
    const base = window.location.origin + window.location.pathname;
    return `${base}?sign=${encodeURIComponent(token)}`;
  };

  const issueFreshSigningLink = async (
    target: RentalAgreement,
    options?: { reissueRevision?: boolean }
  ): Promise<ActiveShareData | null> => {
    setCreatingLink(true);
    try {
      const link = await createSigningLink(target.id, options);
      const updated: RentalAgreement = {
        ...target,
        status: link.status,
        signTokenActive: true,
        signTokenExpiresAt: link.expiresAt,
        linkExpiresAt: link.expiresAt,
        linkCreatedAt: new Date().toISOString(),
        accessStatus: link.accessStatus || 'active',
        revisionNo: link.revisionNo,
        signTokenUsedAt: null,
      };
      setAgreement((prev) => (prev.id === updated.id ? updated : prev));
      setAgreements((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
      return {
        agreement: updated,
        url: buildSigningUrlFromToken(link.token),
        accessCode: link.accessCode,
        expiresAt: link.expiresAt,
        revisionNo: link.revisionNo,
        accessStatus: link.accessStatus || 'active',
      };
    } catch (err) {
      handleApiError(err, isAr ? 'تعذر إنشاء رابط التوقيع.' : 'Could not generate signing link.');
      return null;
    } finally {
      setCreatingLink(false);
    }
  };

  const openShareAccessModal = async (
    target: RentalAgreement,
    options?: { reissueRevision?: boolean }
  ) => {
    const share = await issueFreshSigningLink(target, options);
    if (share) {
      setShareModalData(share);
      showToast(copy.linkGenerated);
    }
  };

  const handleCopySigningLink = async () => {
    const saved = await persistAgreement(
      agreement.hirerSignature ? 'signed' : 'awaiting_signature'
    );
    if (!saved) return;
    await openShareAccessModal(saved, saved.hirerSignature ? { reissueRevision: true } : undefined);
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleRevokeLinkFor = async (target: RentalAgreement) => {
    setRevokingLink(true);
    try {
      await revokeSigningLink(target.id);
      const patch = {
        signTokenActive: false,
        accessStatus: 'revoked' as const,
      };
      setAgreement((prev) => (prev.id === target.id ? { ...prev, ...patch } : prev));
      setAgreements((prev) =>
        prev.map((a) => (a.id === target.id ? { ...a, ...patch } : a))
      );
      setShareModalData((prev) =>
        prev && prev.agreement.id === target.id
          ? { ...prev, accessStatus: 'revoked', accessCode: '' }
          : prev
      );
      showToast(copy.linkRevoked);
    } catch (err) {
      handleApiError(err, isAr ? 'تعذر إلغاء الرابط.' : 'Could not revoke signing link.');
    } finally {
      setRevokingLink(false);
    }
  };

  const handleRevokeActiveLink = async () => {
    await handleRevokeLinkFor(agreement);
  };

  const handleCopySummary = async () => {
    const saved = await persistAgreement();
    if (!saved) return;
    const targetTotals = computeAgreementTotals(saved);
    const text = isAr
      ? `بن محمد لتأجير السيارات — عقد #${saved.agreementNumber}\nالمستأجر: ${saved.renterName || '—'}\nالهاتف: ${saved.countryCode} ${saved.telephone}\nالسيارة: ${saved.typeOfVehicle} (${saved.plateNumber || '—'})\nالفترة: ${formatDisplayDate(saved.fromDate)} → ${formatDisplayDate(saved.toDate)}\nالمجموع: ${formatOmr(targetTotals.grandTotalOmr)} ر.ع | المتبقي: ${formatOmr(targetTotals.balanceOmr)} ر.ع`
      : `${COMPANY_INFO.nameEn} — No. ${saved.agreementNumber}\nRenter: ${saved.renterName || '—'}\nTel: ${saved.countryCode} ${saved.telephone}\nVehicle: ${saved.typeOfVehicle} (${saved.plateNumber || '—'})\nPeriod: ${formatDisplayDate(saved.fromDate)} – ${formatDisplayDate(saved.toDate)}\nTotal: ${formatOmr(targetTotals.grandTotalOmr)} OMR | Balance: ${formatOmr(targetTotals.balanceOmr)} OMR`;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // ignore clipboard errors
    }
    showToast(copy.summaryCopied);
  };

  const handleShareWhatsAppCurrent = async () => {
    const saved = await persistAgreement(
      agreement.hirerSignature ? 'signed' : 'awaiting_signature'
    );
    if (!saved) return;
    await openShareAccessModal(saved, saved.hirerSignature ? { reissueRevision: true } : undefined);
  };

  const getRequiredSignatures = (target: RentalAgreement): string[] =>
    [
      target.hirerSignature,
      target.inChargeHandoverSignature,
      target.inChargeReceiptSignature,
    ].filter((u): u is string => Boolean(u));

  const runPdfExport = async (target: RentalAgreement) => {
    await waitForAgreementRender(target.id);
    const pages = captureRefs.current.filter((el): el is HTMLDivElement => Boolean(el));
    const filename = `BM-Car-Rental-Agreement-${target.agreementNumber || '0000'}.pdf`;
    await exportContractPagesToPdf(pages, filename, {
      requiredSignatureUrls: getRequiredSignatures(target),
      signatureErrorMessage: isAr
        ? 'تعذر تحميل صورة التوقيع لإدراجها في ملف PDF. يرجى الانتظار لحظة ثم الضغط على إعادة المحاولة.'
        : 'Could not load the signature image for the PDF. Please wait a moment and click Retry.',
    });
    showToast(`${filename} downloaded`);
  };

  const handleDownloadPdf = async () => {
    setExportingPdf(true);
    setPdfError('');
    pdfRetryRef.current = () => {
      void handleDownloadPdf();
    };
    try {
      // Guard against overwriting a customer's remote signature from a stale open draft
      let baseAgreement = agreement;
      if (
        agreement.id &&
        !agreement.hirerSignature &&
        (agreement.status === 'awaiting_signature' ||
          agreement.status === 'signed' ||
          agreement.accessStatus === 'active' ||
          agreement.accessStatus === 'signed')
      ) {
        try {
          const fresh = await fetchAgreementById(agreement.id);
          if (fresh.hirerSignature) {
            const hasLocalCivilIdUpload = (agreement.docImages || []).some((d) =>
              d.dataUrl.startsWith('data:image/')
            );
            baseAgreement = {
              ...agreement,
              ...fresh,
              docImages: hasLocalCivilIdUpload
                ? agreement.docImages
                : (fresh.docImages || agreement.docImages || []),
              sameAsRenter: false,
            };
            setAgreement(baseAgreement);
            setAgreements((prev) => prev.map((a) => (a.id === fresh.id ? fresh : a)));
          }
        } catch {
          // Proceed carefully; backend also preserves signed remote signatures
        }
      }

      const saved =
        baseAgreement === agreement
          ? await persistAgreement()
          : await (async () => {
              setSaving(true);
              setServerError('');
              try {
                const s = await saveAgreementRecord({
                  ...baseAgreement,
                  sameAsRenter: false,
                  hirerName: baseAgreement.hirerName || baseAgreement.renterName,
                  status: baseAgreement.hirerSignature ? 'signed' : baseAgreement.status,
                });
                setAgreement(s);
                setAgreements((prev) => [s, ...prev.filter((i) => i.id !== s.id)]);
                setHasUnsavedDraft(false);
                return s;
              } catch (err) {
                setHasUnsavedDraft(true);
                handleApiError(err, copy.serverSaveFailed);
                return null;
              } finally {
                setSaving(false);
              }
            })();

      if (!saved) {
        return;
      }
      await runPdfExport(saved);
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : isAr
            ? 'تعذر إنشاء ملف PDF. يرجى المحاولة مرة أخرى.'
            : 'Could not generate PDF. Please retry.';
      setPdfError(msg);
      showToast(msg, 'err');
    } finally {
      setExportingPdf(false);
    }
  };

  const handleDownloadPdfFromHistory = async (item: RentalAgreement) => {
    setExportingPdf(true);
    setPdfError('');
    pdfRetryRef.current = () => {
      void handleDownloadPdfFromHistory(item);
    };
    try {
      let target = item;
      if (item.id) {
        try {
          const fresh = await fetchAgreementById(item.id);
          target = fresh;
          setAgreements((prev) => prev.map((a) => (a.id === fresh.id ? fresh : a)));
        } catch (err) {
          if (err instanceof ApiError && err.status === 401) {
            onSessionExpired();
            return;
          }
        }
      }
      setAgreement({ ...target, sameAsRenter: false });
      await runPdfExport(target);
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : isAr
            ? 'تعذر إنشاء ملف PDF. يرجى المحاولة مرة أخرى.'
            : 'Could not generate PDF. Please retry.';
      setPdfError(msg);
      showToast(msg, 'err');
    } finally {
      setExportingPdf(false);
    }
  };

  const handlePrintPdf = async () => {
    const saved = await persistAgreement();
    if (!saved) return;
    window.print();
  };

  const handleShareFromHistory = async (
    item: RentalAgreement,
    options?: { reissueRevision?: boolean }
  ) => {
    await openShareAccessModal(item, options);
  };

  return (
    <div className="min-h-dvh bg-bm-canvas text-bm-navy flex flex-col">
      {/* Compact Top Bar (fits 320px+ with zero overflow) */}
      <header className="no-print sticky top-0 z-30 bg-bm-navy text-white border-b border-white/10 safe-top">
        <div className="max-w-7xl mx-auto h-14 px-2.5 sm:px-6 flex items-center justify-between gap-1.5 sm:gap-3 md:gap-8 min-w-0">
          <button
            type="button"
            onClick={() => setView('wizard')}
            className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 flex-1 md:flex-initial cursor-pointer"
          >
            <BmLogo variant="onDark" className="h-5 sm:h-7 w-auto shrink-0" />
            <span className="text-[13px] sm:text-base font-bold tracking-tight text-white truncate">
              {copy.appName}
            </span>
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            <button
              type="button"
              onClick={() => setView('wizard')}
              className={`whitespace-nowrap shrink-0 py-1 transition-colors cursor-pointer ${
                view === 'wizard'
                  ? 'text-white border-b-2 border-amber-300'
                  : 'text-slate-300 hover:text-white border-b-2 border-transparent'
              }`}
            >
              {copy.newAgreement}
            </button>
            <button
              type="button"
              onClick={() => setView('history')}
              className={`whitespace-nowrap shrink-0 py-1 transition-colors cursor-pointer ${
                view === 'history'
                  ? 'text-white border-b-2 border-amber-300'
                  : 'text-slate-300 hover:text-white border-b-2 border-transparent'
              }`}
            >
              {copy.agreements}
            </button>
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={exportingPdf}
              className="inline-flex items-center gap-1 sm:gap-1.5 h-9 px-2.5 sm:px-4 rounded-lg bg-bm-teal hover:bg-bm-teal-hover text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
            >
              {exportingPdf ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">{copy.downloadPdf}</span>
              <span className="sm:hidden">PDF</span>
            </button>
            <button
              type="button"
              onClick={() => setShowSettings(true)}
              title={copy.settingsTitle}
              aria-label={copy.settingsTitle}
              className="inline-flex items-center justify-center h-9 w-9 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors shrink-0 cursor-pointer"
            >
              <Settings className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => void onSignOut()}
              disabled={loggingOut}
              aria-busy={loggingOut}
              title={loggingOut ? copy.loggingOut : `${copy.signOut} (${staffUser.email})`}
              aria-label={loggingOut ? copy.loggingOut : copy.signOut}
              className="inline-flex items-center justify-center h-9 w-9 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors shrink-0 disabled:opacity-60 cursor-pointer"
            >
              {loggingOut ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <LogOut className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Logout Error Banner */}
      {logoutError && !showSettings && (
        <div role="alert" className="no-print bg-red-50 border-b border-red-200 px-3 sm:px-6 py-2.5">
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-red-800">
            <span className="inline-flex items-center gap-2 font-medium min-w-0">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span className="break-words">{logoutError}</span>
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={loggingOut}
                onClick={() => void onSignOut()}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-white border border-red-300 text-xs font-semibold text-red-800 hover:bg-red-100 disabled:opacity-60 cursor-pointer"
              >
                {loggingOut && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{loggingOut ? copy.loggingOut : isAr ? 'إعادة المحاولة' : 'Retry'}</span>
              </button>
              <button
                type="button"
                onClick={onClearLogoutError}
                className="text-xs font-semibold underline cursor-pointer"
              >
                {isAr ? 'إخفاء' : 'Dismiss'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Temporary Password Reminder Banner */}
      {staffUser.isTemporaryPassword && (
        <div className="no-print bg-amber-50 border-b border-amber-200 px-4 py-2">
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span>{copy.tempPasswordBanner}</span>
            </span>
            <button
              type="button"
              onClick={() => setShowSettings(true)}
              className="font-semibold text-amber-900 underline hover:text-bm-navy cursor-pointer shrink-0"
            >
              {copy.openSettings}
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="no-print flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-6 pb-[calc(5.25rem+env(safe-area-inset-bottom))] md:pb-10">
        {pdfError && (
          <div
            role="alert"
            className="mb-4 rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm font-medium text-red-800 flex flex-wrap items-center justify-between gap-3"
          >
            <span className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{pdfError}</span>
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => pdfRetryRef.current?.()}
                disabled={exportingPdf}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-white border border-red-300 text-xs font-semibold text-red-800 hover:bg-red-100 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{isAr ? 'إعادة المحاولة' : 'Retry'}</span>
              </button>
              <button
                type="button"
                onClick={() => setPdfError('')}
                className="text-xs font-semibold underline cursor-pointer"
              >
                {isAr ? 'إخفاء' : 'Dismiss'}
              </button>
            </div>
          </div>
        )}
        {view === 'history' ? (
          <AgreementsHistory
            agreements={agreements}
            lang={lang}
            onOpen={handleOpenAgreement}
            onCheckIn={handleCheckIn}
            onDuplicate={handleDuplicate}
            onDelete={handleDelete}
            onMarkReturned={handleMarkReturned}
            onCreateNew={handleStartNew}
            onManageAccess={handleShareFromHistory}
            onRevokeAccess={handleRevokeLinkFor}
            onDownloadPdf={handleDownloadPdfFromHistory}
          />
        ) : (
          <div className="space-y-5">
            {/* Workspace Header + EN / العربية toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
              <div className="min-w-0">
                <h1 className="text-lg sm:text-2xl font-bold text-bm-navy tracking-tight break-words">
                  {step === 1
                    ? copy.newAgreement
                    : step === 2
                      ? copy.vehicleAndRental
                      : step === 3
                        ? copy.vehicleInspection
                        : copy.agreementReady}
                </h1>
                <p className="text-xs sm:text-sm text-bm-muted mt-0.5 tabular-nums">
                  {copy.stepOf(step, 4)} · No. {agreement.agreementNumber}
                </p>
              </div>

              <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                <div
                  className="inline-flex items-center p-0.5 rounded-full border border-bm-teal bg-white shrink-0"
                  role="group"
                  aria-label="Language switch"
                >
                  <button
                    type="button"
                    onClick={() => setLang('en')}
                    className={`px-3 sm:px-3.5 py-1.5 rounded-full text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      lang === 'en' ? 'bg-bm-teal text-white' : 'text-bm-navy hover:text-bm-teal'
                    }`}
                  >
                    EN
                  </button>
                  <button
                    type="button"
                    onClick={() => setLang('ar')}
                    className={`px-3 sm:px-3.5 py-1.5 rounded-full text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      lang === 'ar' ? 'bg-bm-teal text-white' : 'text-bm-navy hover:text-bm-teal'
                    }`}
                  >
                    العربية
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleSaveDraft}
                  disabled={saving}
                  className="hidden sm:inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-bm-border bg-white text-xs font-semibold text-bm-navy hover:border-bm-teal hover:text-bm-teal transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{saving ? '...' : copy.saveDraft}</span>
                </button>
              </div>
            </div>

            {/* 4-Step Progress Stepper */}
            <nav
              aria-label="Agreement steps"
              className="bg-white rounded-2xl border border-bm-border px-1.5 py-2.5 sm:px-6 sm:py-3"
            >
              <ol className="grid grid-cols-4 items-start relative">
                {[1, 2, 3, 4].map((num, idx) => {
                  const s = num as 1 | 2 | 3 | 4;
                  const isActive = step === s;
                  const isDone = step > s || (s === 4 && Boolean(agreement.hirerSignature));
                  return (
                    <li key={num} className="relative flex flex-col items-center min-w-0">
                      {idx < 3 && (
                        <span
                          aria-hidden="true"
                          className={`absolute top-3.5 sm:top-4 start-1/2 w-full h-[2px] ${
                            step > num ? 'bg-bm-teal' : 'bg-slate-200'
                          }`}
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => handleGoStep(s)}
                        className="relative z-10 flex flex-col items-center gap-1 sm:gap-1.5 cursor-pointer group w-full px-0.5"
                      >
                        <span
                          className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center text-xs font-bold tabular-nums transition-colors shrink-0 ${
                            isActive
                              ? 'bg-bm-teal text-white ring-4 ring-bm-teal/15'
                              : isDone
                                ? 'bg-bm-teal text-white'
                                : 'bg-slate-200 text-bm-navy group-hover:bg-slate-300'
                          }`}
                        >
                          {isDone && !isActive ? <Check className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> : num}
                        </span>
                        <span
                          className={`text-[10px] sm:text-xs font-semibold leading-tight text-center break-words ${
                            isActive ? 'text-bm-teal' : 'text-bm-navy'
                          }`}
                        >
                          {copy.steps[idx]}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </nav>

            {serverError && (
              <div
                role="alert"
                className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-3 text-sm font-medium text-red-800 flex flex-wrap items-center justify-between gap-2.5"
              >
                <span className="flex items-start gap-2 min-w-0 flex-1">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="break-words">{serverError}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setServerError('')}
                  className="text-xs font-semibold underline shrink-0 cursor-pointer"
                >
                  {isAr ? 'إخفاء' : 'Dismiss'}
                </button>
              </div>
            )}

            {hasUnsavedDraft && !serverError && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-2 text-xs font-semibold text-amber-800 flex items-center gap-2">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>{copy.unsavedDraft}</span>
              </div>
            )}

            {formError && (
              <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm font-medium text-red-800">
                {formError}
              </div>
            )}

            {step < 4 ? (
              <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)] gap-6 items-start">
                {/* FORM COLUMN — ONLY exact fields from the customer's attached contract scan */}
                <div className="bg-white rounded-2xl border border-bm-border p-4 sm:p-6 space-y-6 animate-soft-reveal">
                  {step === 1 && (
                    <>
                      {/* Renter & Driver */}
                      <section className="space-y-4">
                        <div className="flex items-center justify-between border-b border-bm-border/70 pb-2">
                          <h2 className="text-base font-bold text-bm-navy">
                            {isAr ? 'بيانات المستأجر والسائق' : 'Renter & Driver'}
                          </h2>
                          <span className="text-xs text-bm-muted font-mono tabular-nums">
                            No. {agreement.agreementNumber}
                          </span>
                        </div>

                        <div className="w-full sm:max-w-[200px]">
                          <InputLabel>{isAr ? 'رقم العقد' : 'No.'}</InputLabel>
                          <input
                            type="text"
                            value={agreement.agreementNumber}
                            onChange={(e) => update('agreementNumber', e.target.value)}
                            className={monoInputCls}
                            placeholder="0219"
                          />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <InputLabel required>{isAr ? 'اسم المستأجر' : 'Rented Name'}</InputLabel>
                            <input
                              type="text"
                              value={agreement.renterName}
                              onChange={(e) => update('renterName', e.target.value)}
                              className={inputCls}
                              placeholder={isAr ? 'أحمد الراشدي' : 'Ahmed Al Rashdi'}
                            />
                          </div>
                          <div>
                            <InputLabel>{isAr ? 'اسم السائق' : 'Driver Name'}</InputLabel>
                            <input
                              type="text"
                              value={agreement.driverName}
                              onChange={(e) => update('driverName', e.target.value)}
                              className={inputCls}
                              placeholder={isAr ? 'اسم السائق' : 'Driver name'}
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <InputLabel>{isAr ? 'العنوان' : 'Address'}</InputLabel>
                            <SelectWithOther
                              value={agreement.address}
                              onChange={(val) => update('address', val)}
                              options={locationOptions}
                              placeholder={copy.selectCity}
                              otherLabel={copy.otherCustom}
                              ariaLabel={copy.address}
                            />
                          </div>

                          <div>
                            <InputLabel required>{isAr ? 'هاتف' : 'Tel'}</InputLabel>
                            <div className="flex items-center gap-2" dir="ltr">
                              <select
                                value={agreement.countryCode}
                                onChange={(e) => update('countryCode', e.target.value)}
                                aria-label="Country code"
                                className="h-11 px-1.5 sm:px-2 rounded-xl border border-bm-border bg-white text-base sm:text-sm font-semibold text-bm-navy focus:outline-none focus:ring-2 focus:ring-bm-teal/30 focus:border-bm-teal shrink-0 w-[104px] sm:w-[130px]"
                              >
                                {COUNTRIES.map((c) => (
                                  <option key={c.iso} value={c.dialCode}>
                                    {c.flag} {c.dialCode} ({c.iso})
                                  </option>
                                ))}
                              </select>
                              <input
                                type="tel"
                                value={agreement.telephone}
                                onChange={(e) => update('telephone', e.target.value)}
                                className={`${monoInputCls} min-w-0 flex-1`}
                                placeholder="9123 4567"
                              />
                            </div>
                            {agreement.countryCode === '+968' &&
                              agreement.telephone.trim() !== '' &&
                              agreement.telephone.replace(/\D/g, '').length !== 8 && (
                                <p className="text-xs text-amber-700 mt-1 flex items-center gap-1">
                                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                  <span>{copy.omanPhoneHint}</span>
                                </p>
                              )}
                          </div>
                        </div>

                        <div>
                          <InputLabel>{isAr ? 'عنوان العمل' : 'Job / Address'}</InputLabel>
                          <input
                            type="text"
                            value={agreement.jobWorkAddress}
                            onChange={(e) => update('jobWorkAddress', e.target.value)}
                            className={inputCls}
                          />
                        </div>
                      </section>

                      {/* Driving Licence */}
                      <section className="space-y-4">
                        <h2 className="text-base font-bold text-bm-navy border-b border-bm-border/70 pb-2">
                          {isAr ? 'رخصة قيادة' : 'Driving Licence'}
                        </h2>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <InputLabel>{isAr ? 'رخصة قيادة رقم' : 'Licence No'}</InputLabel>
                            <input
                              type="text"
                              value={agreement.licenceNo}
                              onChange={(e) => update('licenceNo', e.target.value)}
                              className={monoInputCls}
                              placeholder="DL1234567"
                            />
                          </div>
                          <div>
                            <InputLabel>{isAr ? 'مكان الإصدار' : 'Place of Issue'}</InputLabel>
                            <SelectWithOther
                              value={agreement.licencePlaceOfIssue}
                              onChange={(val) => update('licencePlaceOfIssue', val)}
                              options={countryOptions}
                              placeholder={copy.selectCountry}
                              otherLabel={copy.otherCustom}
                              ariaLabel="Licence Place of Issue"
                            />
                          </div>
                          <div>
                            <InputLabel>{isAr ? 'تاريخ الإصدار' : 'Date of Issue'}</InputLabel>
                            <input
                              type="date"
                              value={agreement.licenceDateOfIssue}
                              onChange={(e) => update('licenceDateOfIssue', e.target.value)}
                              className={monoInputCls}
                            />
                          </div>
                          <div>
                            <InputLabel>{isAr ? 'تاريخ الإنتهاء' : 'Exp. Date'}</InputLabel>
                            <input
                              type="date"
                              value={agreement.licenceExpiryDate}
                              onChange={(e) => update('licenceExpiryDate', e.target.value)}
                              className={monoInputCls}
                            />
                            {getExpiryWarning(agreement.licenceExpiryDate) && (
                              <p className="text-xs text-red-700 mt-1 flex items-center gap-1 font-medium">
                                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                <span>{getExpiryWarning(agreement.licenceExpiryDate)}</span>
                              </p>
                            )}
                          </div>
                        </div>
                      </section>

                      {/* Passport & ID Details */}
                      <section className="space-y-4">
                        <h2 className="text-base font-bold text-bm-navy border-b border-bm-border/70 pb-2">
                          {isAr ? 'بيانات جواز السفر والبطاقة الشخصية' : 'Passport & ID Details'}
                        </h2>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <InputLabel>{isAr ? 'الجنسية' : 'Nationality'}</InputLabel>
                            <SelectWithOther
                              value={agreement.nationality}
                              onChange={(val) => {
                                update('nationality', val);
                                const matched = COUNTRIES.find((c) => c.nationalityEn === val);
                                if (matched && !agreement.telephone.trim()) {
                                  update('countryCode', matched.dialCode);
                                }
                              }}
                              options={nationalityOptions}
                              placeholder={copy.selectNationality}
                              otherLabel={copy.otherCustom}
                              ariaLabel="Nationality"
                            />
                          </div>
                          <div>
                            <InputLabel>{isAr ? 'رقم البطاقة الشخصية' : 'ID / Civil Card No'}</InputLabel>
                            <input
                              type="text"
                              value={agreement.idCivilCardNo}
                              onChange={(e) => update('idCivilCardNo', e.target.value)}
                              className={monoInputCls}
                            />
                          </div>
                          <div>
                            <InputLabel>{isAr ? 'رقم الجواز' : 'Passport No'}</InputLabel>
                            <input
                              type="text"
                              value={agreement.passportNo}
                              onChange={(e) => update('passportNo', e.target.value)}
                              className={monoInputCls}
                            />
                          </div>
                          <div>
                            <InputLabel>{isAr ? 'مكان الإصدار' : 'Place of Issue'}</InputLabel>
                            <SelectWithOther
                              value={agreement.passportPlaceOfIssue}
                              onChange={(val) => update('passportPlaceOfIssue', val)}
                              options={countryOptions}
                              placeholder={copy.selectCountry}
                              otherLabel={copy.otherCustom}
                              ariaLabel="Passport Place of Issue"
                            />
                          </div>
                          <div>
                            <InputLabel>{isAr ? 'تاريخ الإنتهاء (الجواز)' : 'Date of Expiry (Passport)'}</InputLabel>
                            <input
                              type="date"
                              value={agreement.passportExpiryDate}
                              onChange={(e) => update('passportExpiryDate', e.target.value)}
                              className={monoInputCls}
                            />
                            {getExpiryWarning(agreement.passportExpiryDate) && (
                              <p className="text-xs text-red-700 mt-1 flex items-center gap-1 font-medium">
                                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                <span>{getExpiryWarning(agreement.passportExpiryDate)}</span>
                              </p>
                            )}
                          </div>
                          <div>
                            <InputLabel>{isAr ? 'رقم التأشيرة' : 'Visa No'}</InputLabel>
                            <input
                              type="text"
                              value={agreement.visaNo}
                              onChange={(e) => update('visaNo', e.target.value)}
                              className={monoInputCls}
                            />
                          </div>
                          <div>
                            <InputLabel>{isAr ? 'تاريخ إنتهاء التأشيرة' : 'Date of Expiry (Visa)'}</InputLabel>
                            <input
                              type="date"
                              value={agreement.visaExpiryDate}
                              onChange={(e) => update('visaExpiryDate', e.target.value)}
                              className={monoInputCls}
                            />
                            {getExpiryWarning(agreement.visaExpiryDate) && (
                              <p className="text-xs text-red-700 mt-1 flex items-center gap-1 font-medium">
                                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                <span>{getExpiryWarning(agreement.visaExpiryDate)}</span>
                              </p>
                            )}
                          </div>
                          <div>
                            <InputLabel>{isAr ? 'تاريخ الميلاد' : 'Date of Birth'}</InputLabel>
                            <input
                              type="date"
                              value={agreement.dateOfBirth}
                              onChange={(e) => update('dateOfBirth', e.target.value)}
                              className={monoInputCls}
                            />
                          </div>
                        </div>
                      </section>
                    </>
                  )}

                  {step === 2 && (
                    <>
                      {/* Car Details */}
                      <section className="space-y-4">
                        <h2 className="text-base font-bold text-bm-navy border-b border-bm-border/70 pb-2">
                          {isAr ? 'بيانات السيارة' : 'Car Details'}
                        </h2>

                        <div>
                          <InputLabel>{copy.quickSelectVehicle}</InputLabel>
                          <div className="flex items-center gap-2">
                            <select
                              value=""
                              onChange={(e) => {
                                if (e.target.value) handleSelectVehiclePreset(e.target.value);
                              }}
                              className={`${inputCls} min-w-0 flex-1`}
                            >
                              <option value="">{copy.quickSelectVehicle}</option>
                              {activeFleetVehicles.map((v) => (
                                <option key={v.id} value={v.id}>
                                  {v.name} | {v.fullPlate} | {v.dailyRateOmr} OMR
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() => {
                                setShowFleetManager(true);
                                if (fleetError) void loadFleet();
                              }}
                              aria-label={copy.manageFleet}
                              title={copy.manageFleet}
                              className="h-11 w-11 shrink-0 rounded-xl border border-bm-border bg-white text-bm-navy hover:bg-slate-50 hover:border-bm-teal hover:text-bm-teal inline-flex items-center justify-center transition-colors cursor-pointer"
                            >
                              <Settings className="w-4 h-4" />
                            </button>
                          </div>
                          {!fleetLoading && activeFleetVehicles.length === 0 && (
                            <p className="text-[11px] text-bm-muted mt-1 leading-snug">
                              {copy.noActiveFleetHint}
                            </p>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div className="sm:col-span-2">
                            <InputLabel required>{isAr ? 'نوع السيارة' : 'Type of vehicle'}</InputLabel>
                            <input
                              type="text"
                              value={agreement.typeOfVehicle}
                              onChange={(e) => update('typeOfVehicle', e.target.value)}
                              className={inputCls}
                              placeholder="Toyota Camry"
                            />
                          </div>
                          <div>
                            <InputLabel>{isAr ? 'لون السيارة' : 'Colour of vehicle'}</InputLabel>
                            <SelectWithOther
                              value={agreement.colour}
                              onChange={(val) => update('colour', val)}
                              options={colourOptions}
                              placeholder={copy.selectColour}
                              otherLabel={copy.otherCustom}
                              ariaLabel="Colour of vehicle"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <InputLabel>{isAr ? 'رقم اللوحة' : 'Plate number'}</InputLabel>
                            <div className="flex gap-2" dir="ltr">
                              <select
                                aria-label={copy.plateCode}
                                value={splitPlate(agreement.plateNumber).code}
                                onChange={(e) => {
                                  const { digits } = splitPlate(agreement.plateNumber);
                                  const nextCode = e.target.value;
                                  update('plateNumber', nextCode ? `${nextCode} ${digits}`.trim() : digits);
                                }}
                                className="h-11 px-2 rounded-xl border border-bm-border bg-white text-base sm:text-sm font-mono font-bold text-bm-navy focus:outline-none focus:ring-2 focus:ring-bm-teal/30 shrink-0 max-w-[108px]"
                              >
                                <option value="">{copy.plateCode}</option>
                                {OMAN_PLATE_CODES.map((code) => (
                                  <option key={code} value={code}>
                                    {code}
                                  </option>
                                ))}
                              </select>
                              <input
                                type="text"
                                inputMode="numeric"
                                value={splitPlate(agreement.plateNumber).digits}
                                onChange={(e) => {
                                  const { code } = splitPlate(agreement.plateNumber);
                                  const nextDigits = e.target.value;
                                  update('plateNumber', code ? `${code} ${nextDigits}`.trim() : nextDigits);
                                }}
                                className={`${monoInputCls} min-w-0 flex-1`}
                                placeholder="45678"
                              />
                            </div>
                          </div>

                          <div>
                            <InputLabel>{copy.vehicleClass}</InputLabel>
                            <select
                              value={agreement.vehicleClass}
                              onChange={(e) =>
                                update('vehicleClass', e.target.value as 'salon' | '4wd')
                              }
                              className={inputCls}
                            >
                              <option value="salon">{copy.salonRate}</option>
                              <option value="4wd">{copy.fourWdRate}</option>
                            </select>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                          <div className="space-y-2">
                            <span className="text-xs font-semibold text-bm-muted block">
                              {isAr ? 'التأمين' : 'Insurance'}
                            </span>
                            <div className="flex flex-wrap gap-3">
                              {(
                                [
                                  ['insuranceFullCover', isAr ? 'التغطية الشاملة' : 'Full Cover'],
                                  ['insuranceThirdParty', isAr ? 'طرف ثالث' : '3rd Party'],
                                  ['insuranceFull', isAr ? 'تأمين شامل' : 'Full insurance'],
                                ] as const
                              ).map(([field, label]) => (
                                <label
                                  key={field}
                                  className="inline-flex items-center gap-2 text-sm text-bm-navy cursor-pointer min-h-[36px]"
                                >
                                  <input
                                    type="checkbox"
                                    checked={agreement[field]}
                                    onChange={(e) => update(field, e.target.checked)}
                                    className="w-4 h-4 accent-bm-teal"
                                  />
                                  <span>{label}</span>
                                </label>
                              ))}
                            </div>
                          </div>

                          <div className="space-y-2">
                            <span className="text-xs font-semibold text-bm-muted block">
                              {copy.areaAllowed}
                            </span>
                            <div className="flex flex-wrap gap-4">
                              <label className="inline-flex items-center gap-2 text-sm text-bm-navy cursor-pointer min-h-[36px]">
                                <input
                                  type="checkbox"
                                  checked={agreement.zoneOman}
                                  onChange={(e) => update('zoneOman', e.target.checked)}
                                  className="w-4 h-4 accent-bm-teal"
                                />
                                <span>{copy.oman}</span>
                              </label>
                              <label className="inline-flex items-center gap-2 text-sm text-bm-navy cursor-pointer min-h-[36px]">
                                <input
                                  type="checkbox"
                                  checked={agreement.zoneUAE}
                                  onChange={(e) => update('zoneUAE', e.target.checked)}
                                  className="w-4 h-4 accent-bm-teal"
                                />
                                <span>{copy.uae}</span>
                              </label>
                            </div>
                          </div>
                        </div>
                      </section>

                      {/* Rate Applicable */}
                      <section className="space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-bm-border/70 pb-2">
                          <h2 className="text-base font-bold text-bm-navy">
                            {isAr ? 'سعر الإيجار' : 'Rate Applicable'}
                          </h2>
                          <div className="inline-flex p-0.5 rounded-lg bg-slate-200/70">
                            {(['daily', 'weekly', 'monthly'] as RatePlan[]).map((plan) => (
                              <button
                                key={plan}
                                type="button"
                                onClick={() => handleRatePlanChange(plan)}
                                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                                  agreement.ratePlan === plan
                                    ? 'bg-white text-bm-navy shadow-sm'
                                    : 'text-bm-muted hover:text-bm-navy'
                                }`}
                              >
                                {copy[plan]}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div>
                            <InputLabel>{isAr ? 'السعر اليومي' : 'Per Day (O.R.)'}</InputLabel>
                            <input
                              type="number"
                              step="0.001"
                              min="0"
                              value={agreement.perDayOmr}
                              onChange={(e) => update('perDayOmr', e.target.value)}
                              className={monoInputCls}
                              placeholder="30.000"
                            />
                          </div>
                          <div>
                            <InputLabel>{isAr ? 'السعر الأسبوعي' : 'Per Week (O.R.)'}</InputLabel>
                            <input
                              type="number"
                              step="0.001"
                              min="0"
                              value={agreement.perWeekOmr}
                              onChange={(e) => update('perWeekOmr', e.target.value)}
                              className={monoInputCls}
                              placeholder="180.000"
                            />
                          </div>
                          <div>
                            <InputLabel>{isAr ? 'السعر الشهري' : 'Per Month (O.R.)'}</InputLabel>
                            <input
                              type="number"
                              step="0.001"
                              min="0"
                              value={agreement.perMonthOmr}
                              onChange={(e) => update('perMonthOmr', e.target.value)}
                              className={monoInputCls}
                              placeholder="600.000"
                            />
                          </div>
                        </div>
                        <p className="text-[11px] text-bm-muted leading-snug">
                          {copy.fleetPriceNote}
                        </p>
                      </section>

                      {/* Rent Period */}
                      <section className="space-y-4">
                        <h2 className="text-base font-bold text-bm-navy border-b border-bm-border/70 pb-2">
                          {isAr ? 'مدة التأجير' : 'Rent Period'}
                        </h2>

                        {/* Quick Booking Duration (Days / Weeks / Months) */}
                        <div className="rounded-xl bg-bm-teal-tint/60 border border-bm-teal-border p-3.5 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <label
                              htmlFor="booking-duration-input"
                              className="text-xs font-bold text-bm-navy"
                            >
                              {agreement.ratePlan === 'weekly'
                                ? isAr
                                  ? 'كم أسبوعاً؟ (عدد أسابيع الحجز)'
                                  : 'Weeks of Booking'
                                : agreement.ratePlan === 'monthly'
                                  ? isAr
                                    ? 'كم شهراً؟ (عدد أشهر الحجز)'
                                    : 'Months of Booking'
                                  : isAr
                                    ? 'كم يوماً؟ (عدد أيام الحجز)'
                                    : 'Days of Booking'}
                            </label>
                            <div className="inline-flex p-0.5 rounded-lg bg-white border border-bm-teal-border/80">
                              {(['daily', 'weekly', 'monthly'] as RatePlan[]).map((plan) => (
                                <button
                                  key={plan}
                                  type="button"
                                  onClick={() => handleRatePlanChange(plan)}
                                  className={`px-2 py-0.5 text-[11px] font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                                    agreement.ratePlan === plan
                                      ? 'bg-bm-teal text-white'
                                      : 'text-bm-muted hover:text-bm-navy'
                                  }`}
                                >
                                  {plan === 'weekly'
                                    ? isAr
                                      ? 'أسابيع'
                                      : 'Weeks'
                                    : plan === 'monthly'
                                      ? isAr
                                        ? 'أشهر'
                                        : 'Months'
                                      : isAr
                                        ? 'أيام'
                                        : 'Days'}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2.5">
                            <div className="inline-flex items-center rounded-xl border border-bm-teal-border bg-white overflow-hidden" dir="ltr">
                              <button
                                type="button"
                                onClick={() => handleDurationStep(-1)}
                                disabled={bookingUnitCount <= 1}
                                aria-label={isAr ? 'إنقاص' : 'Decrease'}
                                className="w-10 h-11 flex items-center justify-center text-bm-navy hover:bg-bm-field disabled:opacity-35 cursor-pointer transition-colors"
                              >
                                <Minus className="w-4 h-4" />
                              </button>
                              <input
                                id="booking-duration-input"
                                type="text"
                                inputMode="numeric"
                                pattern="[0-9]*"
                                value={durationDraft !== null ? durationDraft : String(bookingUnitCount)}
                                onChange={(e) => handleDurationInputChange(e.target.value)}
                                onBlur={() => setDurationDraft(null)}
                                aria-label={
                                  agreement.ratePlan === 'weekly'
                                    ? 'Weeks of booking'
                                    : agreement.ratePlan === 'monthly'
                                      ? 'Months of booking'
                                      : 'Days of booking'
                                }
                                className="w-16 h-11 text-center text-base font-mono font-bold text-bm-navy border-x border-bm-border focus:outline-none focus:bg-bm-teal-tint/30 tabular-nums"
                              />
                              <button
                                type="button"
                                onClick={() => handleDurationStep(1)}
                                disabled={bookingUnitCount >= getMaxUnits(agreement.ratePlan)}
                                aria-label={isAr ? 'زيادة' : 'Increase'}
                                className="w-10 h-11 flex items-center justify-center text-bm-navy hover:bg-bm-field disabled:opacity-35 cursor-pointer transition-colors"
                              >
                                <Plus className="w-4 h-4" />
                              </button>
                            </div>

                            <div className="flex flex-col min-w-0">
                              <span className="text-sm font-semibold text-bm-navy">
                                {agreement.ratePlan === 'weekly'
                                  ? isAr
                                    ? bookingUnitCount === 1
                                      ? 'أسبوع'
                                      : 'أسابيع'
                                    : bookingUnitCount === 1
                                      ? 'Week'
                                      : 'Weeks'
                                  : agreement.ratePlan === 'monthly'
                                    ? isAr
                                      ? bookingUnitCount === 1
                                        ? 'شهر'
                                        : 'أشهر'
                                      : bookingUnitCount === 1
                                        ? 'Month'
                                        : 'Months'
                                    : isAr
                                      ? bookingUnitCount === 1
                                        ? 'يوم'
                                        : 'أيام'
                                      : bookingUnitCount === 1
                                        ? 'Day'
                                        : 'Days'}
                                {agreement.ratePlan !== 'daily' && (
                                  <span className="ms-1.5 text-xs font-mono font-semibold text-bm-teal tabular-nums">
                                    ({agreement.totalDays} {isAr ? 'يوم' : agreement.totalDays === 1 ? 'day' : 'days'})
                                  </span>
                                )}
                              </span>
                              <span className="text-[11px] text-bm-muted leading-snug">
                                {isAr
                                  ? 'تُعدَّل تواريخ البداية والنهاية تلقائياً'
                                  : 'Reservation dates adjust automatically'}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div>
                            <InputLabel>{isAr ? 'من' : 'From'}</InputLabel>
                            <input
                              type="date"
                              value={agreement.fromDate}
                              onChange={(e) => handleFromDateChange(e.target.value)}
                              className={monoInputCls}
                            />
                          </div>
                          <div>
                            <InputLabel>{isAr ? 'إلى' : 'To'}</InputLabel>
                            <input
                              type="date"
                              value={agreement.toDate}
                              onChange={(e) => handleDatesChange(agreement.fromDate, e.target.value)}
                              className={monoInputCls}
                            />
                          </div>
                          <div>
                            <InputLabel>{isAr ? 'عدد الأيام' : 'Total Days'}</InputLabel>
                            <input
                              type="number"
                              min="1"
                              value={agreement.totalDays}
                              onChange={(e) => handleDaysChange(e.target.value)}
                              className={monoInputCls}
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <InputLabel>{isAr ? 'تاريخ المغادرة' : 'Date Out'}</InputLabel>
                            <input
                              type="date"
                              value={agreement.dateOut}
                              onChange={(e) => update('dateOut', e.target.value)}
                              className={monoInputCls}
                            />
                          </div>
                          <div>
                            <InputLabel>{isAr ? 'وقت المغادرة' : 'Time Out'}</InputLabel>
                            <div className="grid grid-cols-3 gap-1.5" dir="ltr">
                              <select
                                value={splitTime(agreement.timeOut).hour}
                                onChange={(e) => {
                                  const { minute } = splitTime(agreement.timeOut);
                                  update('timeOut', `${e.target.value}:${minute}`);
                                }}
                                aria-label="Hour out"
                                className="h-11 min-w-0 px-1.5 sm:px-2 rounded-xl border border-bm-border bg-white text-base sm:text-sm font-mono font-semibold text-bm-navy"
                              >
                                {TIME_HOURS.map((h) => (
                                  <option key={h} value={h}>{h}</option>
                                ))}
                              </select>
                              <select
                                value={splitTime(agreement.timeOut).minute}
                                onChange={(e) => {
                                  const { hour } = splitTime(agreement.timeOut);
                                  update('timeOut', `${hour}:${e.target.value}`);
                                }}
                                aria-label="Minute out"
                                className="h-11 min-w-0 px-1.5 sm:px-2 rounded-xl border border-bm-border bg-white text-base sm:text-sm font-mono font-semibold text-bm-navy"
                              >
                                {TIME_MINUTES.map((m) => (
                                  <option key={m} value={m}>:{m}</option>
                                ))}
                              </select>
                              <select
                                value={agreement.timeOutMeridiem}
                                onChange={(e) =>
                                  update('timeOutMeridiem', e.target.value as 'AM' | 'PM')
                                }
                                aria-label="AM/PM out"
                                className="h-11 min-w-0 px-1.5 sm:px-2 rounded-xl border border-bm-border bg-white text-base sm:text-xs font-bold text-bm-navy"
                              >
                                <option value="AM">AM</option>
                                <option value="PM">PM</option>
                              </select>
                            </div>
                          </div>

                          <div>
                            <InputLabel>{isAr ? 'تاريخ العودة' : 'Date Of Return'}</InputLabel>
                            <input
                              type="date"
                              value={agreement.dateOfReturn}
                              onChange={(e) => update('dateOfReturn', e.target.value)}
                              className={monoInputCls}
                            />
                          </div>
                          <div>
                            <InputLabel>{isAr ? 'وقت العودة' : 'Time Of Return'}</InputLabel>
                            <div className="grid grid-cols-3 gap-1.5" dir="ltr">
                              <select
                                value={splitTime(agreement.timeOfReturn).hour}
                                onChange={(e) => {
                                  const { minute } = splitTime(agreement.timeOfReturn);
                                  update('timeOfReturn', `${e.target.value}:${minute}`);
                                }}
                                aria-label="Hour return"
                                className="h-11 min-w-0 px-1.5 sm:px-2 rounded-xl border border-bm-border bg-white text-base sm:text-sm font-mono font-semibold text-bm-navy"
                              >
                                {TIME_HOURS.map((h) => (
                                  <option key={h} value={h}>{h}</option>
                                ))}
                              </select>
                              <select
                                value={splitTime(agreement.timeOfReturn).minute}
                                onChange={(e) => {
                                  const { hour } = splitTime(agreement.timeOfReturn);
                                  update('timeOfReturn', `${hour}:${e.target.value}`);
                                }}
                                aria-label="Minute return"
                                className="h-11 min-w-0 px-1.5 sm:px-2 rounded-xl border border-bm-border bg-white text-base sm:text-sm font-mono font-semibold text-bm-navy"
                              >
                                {TIME_MINUTES.map((m) => (
                                  <option key={m} value={m}>:{m}</option>
                                ))}
                              </select>
                              <select
                                value={agreement.timeReturnMeridiem}
                                onChange={(e) =>
                                  update('timeReturnMeridiem', e.target.value as 'AM' | 'PM')
                                }
                                aria-label="AM/PM return"
                                className="h-11 min-w-0 px-1.5 sm:px-2 rounded-xl border border-bm-border bg-white text-base sm:text-xs font-bold text-bm-navy"
                              >
                                <option value="AM">AM</option>
                                <option value="PM">PM</option>
                              </select>
                            </div>
                          </div>

                          <div>
                            <InputLabel>{isAr ? 'كيلو متر عند المغادرة' : 'Milage Out'}</InputLabel>
                            <input
                              type="number"
                              min="0"
                              value={agreement.mileageOut}
                              onChange={(e) => update('mileageOut', e.target.value)}
                              className={monoInputCls}
                              placeholder="24560"
                            />
                          </div>
                          <div>
                            <InputLabel>{isAr ? 'كيلو متر عند العودة' : 'Milage Of Return'}</InputLabel>
                            <input
                              type="number"
                              min="0"
                              value={agreement.mileageReturn}
                              onChange={(e) => update('mileageReturn', e.target.value)}
                              className={monoInputCls}
                              placeholder="—"
                            />
                          </div>
                        </div>

                        <div className="space-y-1.5 pt-1">
                          <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-bm-muted px-0.5">
                            <span className="font-medium">
                              {isAr ? 'ملخص الكيلومترات (اختياري)' : 'KM Summary (Optional)'}
                            </span>
                            <span>
                              {isAr
                                ? 'لا يُضاف مبلغ الزيادة تلقائياً — أدخل المبلغ يدوياً بالأسفل'
                                : 'No automatic charge — enter Excess km manually below'}
                            </span>
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                            <div className="rounded-xl bg-bm-field px-2 py-2">
                              <div className="text-[10px] text-bm-muted truncate">
                                {isAr ? 'إجمالي كم' : 'Total KM'}
                              </div>
                              <div className="font-mono tabular-nums text-sm font-bold text-bm-navy mt-0.5">
                                {agreement.mileageReturn.trim() !== '' ? totals.totalKm : '—'}
                              </div>
                            </div>
                            <div className="rounded-xl bg-bm-field px-2 py-1.5">
                              <label
                                htmlFor="free-km-override"
                                className="text-[10px] text-bm-muted truncate block"
                              >
                                {isAr ? 'مجانية (قابل للتعديل)' : 'Free KM (edit)'}
                              </label>
                              <input
                                id="free-km-override"
                                type="number"
                                min="0"
                                value={agreement.freeKmOverride}
                                onChange={(e) => update('freeKmOverride', e.target.value)}
                                placeholder={String(totals.freeKm)}
                                className="w-full text-center font-mono tabular-nums text-sm font-bold text-bm-navy bg-transparent border-b border-transparent focus:border-bm-teal focus:outline-none mt-0.5"
                              />
                            </div>
                            <div className="rounded-xl bg-bm-field px-2 py-2">
                              <div className="text-[10px] text-bm-muted truncate">
                                {isAr ? 'زائدة' : 'Excess KM'}
                              </div>
                              <div className="font-mono tabular-nums text-sm font-bold text-bm-navy mt-0.5">
                                {agreement.mileageReturn.trim() !== '' ? totals.excessKm : '—'}
                              </div>
                            </div>
                            <div className="rounded-xl bg-bm-field px-2 py-2">
                              <div className="text-[10px] text-bm-muted truncate">
                                {isAr ? 'مستحقة' : 'Chargeable'}
                              </div>
                              <div className="font-mono tabular-nums text-sm font-bold text-bm-navy mt-0.5">
                                {totals.excessChargeOmr > 0 ? totals.billableKm : '0'}
                              </div>
                            </div>
                          </div>
                        </div>
                      </section>

                      {/* Rate Table (R.O. / Bzs) */}
                      <section className="space-y-4">
                        <h2 className="text-base font-bold text-bm-navy border-b border-bm-border/70 pb-2">
                          {isAr ? 'قيمة (ريال / بيسة)' : 'Rate (R.O. / Bzs)'}
                        </h2>
                        <div className="grid grid-cols-1 min-[380px]:grid-cols-2 sm:grid-cols-3 gap-3 min-w-0">
                          <div className="min-w-0">
                            <InputLabel>{isAr ? 'المبلغ المستلم' : 'Net Rcvd'}</InputLabel>
                            <input
                              type="number"
                              step="0.001"
                              min="0"
                              value={agreement.netReceived}
                              onChange={(e) => update('netReceived', e.target.value)}
                              className={`${monoInputCls} min-w-0`}
                              placeholder="0.000"
                            />
                          </div>
                          <div className="min-w-0">
                            <InputLabel>{isAr ? 'زيادة الكيلو (يدوي)' : 'Excess km (manual)'}</InputLabel>
                            <input
                              type="number"
                              step="0.001"
                              min="0"
                              value={agreement.excessKmChargesOverride}
                              onChange={(e) => update('excessKmChargesOverride', e.target.value)}
                              className={`${monoInputCls} min-w-0`}
                              placeholder="0.000"
                            />
                            {totals.excessKm > 0 && (
                              <div className="mt-1 flex items-center justify-between gap-1 text-[10px] text-bm-muted">
                                <span className="font-mono tabular-nums truncate">
                                  {isAr ? 'المقترح:' : 'Ref:'} {formatOmr(totals.computedExcessCharge)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    update(
                                      'excessKmChargesOverride',
                                      formatOmr(totals.computedExcessCharge)
                                    )
                                  }
                                  className="text-bm-teal font-semibold hover:underline cursor-pointer shrink-0"
                                >
                                  {isAr ? 'تطبيق' : 'Use'}
                                </button>
                              </div>
                            )}
                          </div>
                          <div className="min-w-0">
                            <InputLabel>{isAr ? 'بترول' : 'Petrol'}</InputLabel>
                            <input
                              type="number"
                              step="0.001"
                              min="0"
                              value={agreement.petrol}
                              onChange={(e) => update('petrol', e.target.value)}
                              className={`${monoInputCls} min-w-0`}
                              placeholder="0.000"
                            />
                          </div>
                          <div className="min-w-0">
                            <InputLabel>{isAr ? 'غسيل' : 'Washing'}</InputLabel>
                            <input
                              type="number"
                              step="0.001"
                              min="0"
                              value={agreement.washing}
                              onChange={(e) => update('washing', e.target.value)}
                              className={`${monoInputCls} min-w-0`}
                              placeholder="0.000"
                            />
                          </div>
                          <div className="min-w-0">
                            <InputLabel>{isAr ? 'التأمين' : 'Insurance'}</InputLabel>
                            <input
                              type="number"
                              step="0.001"
                              min="0"
                              value={agreement.insuranceFee}
                              onChange={(e) => update('insuranceFee', e.target.value)}
                              className={`${monoInputCls} min-w-0`}
                              placeholder="0.000"
                            />
                          </div>
                          <div className="min-w-0">
                            <InputLabel>{isAr ? 'غرامة' : 'Penalty'}</InputLabel>
                            <input
                              type="number"
                              step="0.001"
                              min="0"
                              value={agreement.penalty}
                              onChange={(e) => update('penalty', e.target.value)}
                              className={`${monoInputCls} min-w-0`}
                              placeholder="0.000"
                            />
                          </div>
                        </div>

                        <div className="w-full min-w-0 max-w-full rounded-xl bg-bm-teal-tint border border-bm-teal-border px-3.5 sm:px-4 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-4 overflow-hidden">
                          <div className="min-w-0 space-y-0.5">
                            <div className="text-sm sm:text-base font-bold text-bm-navy leading-tight">
                              {isAr ? 'إجمالي السعر' : 'Total Price'}
                            </div>
                            <div className="text-xs text-bm-muted flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                              <span>{isAr ? 'المتبقي:' : 'Balance:'}</span>
                              <span
                                dir="ltr"
                                className="inline-block font-mono tabular-nums font-semibold text-bm-navy whitespace-nowrap"
                              >
                                {formatOmr(totals.balanceOmr)} OMR
                              </span>
                            </div>
                          </div>
                          <div
                            dir="ltr"
                            className="font-mono tabular-nums text-xl sm:text-2xl font-bold text-bm-teal whitespace-nowrap self-start sm:self-auto"
                          >
                            {formatOmr(totals.grandTotalOmr)} OMR
                          </div>
                        </div>
                      </section>
                    </>
                  )}

                  {step === 3 && (
                    <>
                      {/* Condition Before & After */}
                      <section className="space-y-4">
                        <h2 className="text-base font-bold text-bm-navy border-b border-bm-border/70 pb-2">
                          {isAr ? 'حالة المركبة قبل وبعد' : 'Condition Before & After'}
                        </h2>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div className="space-y-2">
                            <span className="text-sm font-semibold text-bm-navy block">
                              {isAr ? 'حالة المركبة قبل' : 'Before'}
                            </span>
                            <div className="grid grid-cols-2 gap-2">
                              {(['clean', 'not_clean'] as const).map((choice) => (
                                <button
                                  key={choice}
                                  type="button"
                                  onClick={() => update('conditionBefore', choice)}
                                  className={`h-11 rounded-xl border text-sm font-semibold transition-colors cursor-pointer ${
                                    agreement.conditionBefore === choice
                                      ? choice === 'clean'
                                        ? 'bg-bm-teal-tint border-bm-teal text-bm-teal'
                                        : 'bg-amber-50 border-amber-500 text-amber-800'
                                      : 'bg-white border-bm-border text-bm-navy hover:bg-bm-field'
                                  }`}
                                >
                                  {choice === 'clean' ? copy.clean : copy.notClean}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="space-y-2">
                            <span className="text-sm font-semibold text-bm-navy block">
                              {isAr ? 'حالة المركبة بعد' : 'After'}
                            </span>
                            <div className="grid grid-cols-2 gap-2">
                              {(['clean', 'not_clean'] as const).map((choice) => (
                                <button
                                  key={choice}
                                  type="button"
                                  onClick={() => update('conditionAfter', choice)}
                                  className={`h-11 rounded-xl border text-sm font-semibold transition-colors cursor-pointer ${
                                    agreement.conditionAfter === choice
                                      ? choice === 'clean'
                                        ? 'bg-bm-teal-tint border-bm-teal text-bm-teal'
                                        : 'bg-amber-50 border-amber-500 text-amber-800'
                                      : 'bg-white border-bm-border text-bm-navy hover:bg-bm-field'
                                  }`}
                                >
                                  {choice === 'clean' ? copy.clean : copy.notClean}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      </section>

                      {/* Vehicle Damage Diagram (simple tap-to-mark matching scan) */}
                      <section className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h2 className="text-base font-bold text-bm-navy">
                              {copy.damageDiagram}
                            </h2>
                            <p className="text-xs text-bm-muted">{copy.diagramHelp}</p>
                          </div>
                          {agreement.damageMarkers.length > 0 && (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={handleUndoMarker}
                                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-bm-border text-xs font-medium text-bm-navy hover:bg-bm-field cursor-pointer"
                              >
                                <Undo2 className="w-3.5 h-3.5" />
                                {copy.undo}
                              </button>
                              <button
                                type="button"
                                onClick={() => update('damageMarkers', [])}
                                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-bm-border text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                {copy.clearMarks}
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="rounded-xl border border-bm-border bg-white p-2 min-w-0 max-w-full overflow-hidden">
                          <VehicleDamageDiagram
                            markers={agreement.damageMarkers}
                            interactive
                            activeDamageType="scratch"
                            onAddMarker={handleAddDamageMarker}
                            onRemoveMarker={handleRemoveDamageMarker}
                          />
                        </div>
                      </section>

                      {/* Acknowledgement & Signatures */}
                      <section className="space-y-4">
                        <h2 className="text-base font-bold text-bm-navy border-b border-bm-border/70 pb-2">
                          {isAr ? 'الإقرار والتوقيعات' : 'Acknowledgement & Signatures'}
                        </h2>

                        <div className="space-y-2">
                          <span className="text-xs font-semibold text-bm-muted block">
                            {isAr
                              ? 'تركت بإرادتي:'
                              : 'I had left my (identity card / passport) on my own option:'}
                          </span>
                          <div className="grid grid-cols-1 min-[360px]:grid-cols-3 gap-2">
                            {(
                              [
                                ['id_card', copy.idCard],
                                ['passport', copy.passport],
                                ['none', copy.none],
                              ] as Array<[LeftDocOption, string]>
                            ).map(([val, lbl]) => (
                              <button
                                key={val}
                                type="button"
                                onClick={() => update('leftDocumentOption', val)}
                                className={`min-h-[42px] h-auto py-2 px-2 rounded-xl border text-xs font-semibold leading-tight transition-colors cursor-pointer ${
                                  agreement.leftDocumentOption === val
                                    ? 'bg-bm-navy text-white border-bm-navy'
                                    : 'bg-white text-bm-navy border-bm-border hover:bg-bm-field'
                                }`}
                              >
                                {lbl}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div>
                          <InputLabel>{isAr ? 'الأسم' : 'Name'}</InputLabel>
                          <input
                            type="text"
                            value={agreement.hirerName || agreement.renterName}
                            onChange={(e) => update('hirerName', e.target.value)}
                            className={inputCls}
                          />
                        </div>

                        <SignaturePad
                          label={isAr ? 'توقيع المستأجر' : 'Signature of Hirer'}
                          value={agreement.hirerSignature}
                          onChange={(url) => update('hirerSignature', url)}
                          placeholder={copy.signHere}
                          clearLabel={copy.clearSig}
                          required
                        />

                        {/* Customer-uploaded Civil ID (view/download only for authorized staff; upload UI lives strictly on the customer signing link right below Signature of Hirer) */}
                        <IdPhotoUploader
                          lang={lang}
                          mode="staff_readonly"
                          value={agreement.docImages || []}
                          onChange={(next) => {
                            setHasUnsavedDraft(true);
                            update('docImages', next);
                          }}
                          agreementNumber={agreement.agreementNumber}
                          onShowToast={showToast}
                        />

                        <div className="rounded-xl bg-bm-field border border-bm-border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <p className="text-xs text-bm-muted leading-snug">{copy.remoteSignNote}</p>
                          <button
                            type="button"
                            onClick={handleCopySigningLink}
                            className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-lg bg-white border border-bm-teal text-bm-teal text-xs font-semibold hover:bg-bm-teal-tint transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Link2 className="w-3.5 h-3.5" />
                            <span>{copiedLink ? copy.linkCopied : copy.copyLink}</span>
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                          <div className="space-y-2">
                            <SignaturePad
                              label={
                                isAr
                                  ? 'توقيع المسؤول عند التسليم'
                                  : 'Rent Incharge Signature (Handover)'
                              }
                              value={agreement.inChargeHandoverSignature}
                              onChange={(url) => update('inChargeHandoverSignature', url)}
                              placeholder={copy.signHere}
                              clearLabel={copy.clearSig}
                              height={104}
                            />
                            <input
                              type="date"
                              value={agreement.inChargeHandoverDate}
                              onChange={(e) => update('inChargeHandoverDate', e.target.value)}
                              className={monoInputCls}
                              aria-label={isAr ? 'التاريخ' : 'Date'}
                            />
                          </div>

                          <div className="space-y-2">
                            <SignaturePad
                              label={
                                isAr
                                  ? 'توقيع المسؤول عند الاستلام'
                                  : 'Rent Signature (Upon Receipt)'
                              }
                              value={agreement.inChargeReceiptSignature}
                              onChange={(url) => update('inChargeReceiptSignature', url)}
                              placeholder={copy.signHere}
                              clearLabel={copy.clearSig}
                              height={104}
                            />
                            <input
                              type="date"
                              value={agreement.inChargeReceiptDate}
                              onChange={(e) => update('inChargeReceiptDate', e.target.value)}
                              className={monoInputCls}
                              aria-label={isAr ? 'التاريخ' : 'Date'}
                            />
                          </div>
                        </div>
                      </section>
                    </>
                  )}

                  {/* Step Navigation Buttons */}
                  <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 pt-4 border-t border-bm-border/70">
                    {step > 1 ? (
                      <button
                        type="button"
                        onClick={() => handleGoStep((step - 1) as 1 | 2 | 3 | 4)}
                        className="inline-flex items-center justify-center gap-1.5 h-12 px-4 sm:px-5 rounded-xl border border-bm-border bg-white text-bm-navy text-sm font-semibold hover:bg-bm-field transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4 rtl:rotate-180" />
                        <span>{copy.back}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleStartNew}
                        className="inline-flex items-center justify-center gap-1.5 h-12 px-3 sm:px-4 rounded-xl text-bm-muted hover:text-bm-navy text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <RotateCcw className="w-4 h-4" />
                        <span>{isAr ? 'مسح النموذج' : 'Reset'}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleGoStep((step + 1) as 1 | 2 | 3 | 4)}
                      className="flex-1 min-w-0 sm:flex-none sm:min-w-[200px] inline-flex items-center justify-center gap-2 h-12 px-4 sm:px-6 rounded-xl bg-bm-teal hover:bg-bm-teal-hover text-white text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <span className="truncate">{step === 3 ? copy.generatePdf : copy.continue}</span>
                      <ChevronRight className="w-4 h-4 rtl:rotate-180 shrink-0" />
                    </button>
                  </div>
                </div>

                {/* Mobile Collapsible Bilingual Preview (< lg) */}
                <section className="lg:hidden bg-white rounded-2xl border border-bm-border overflow-hidden">
                  <div className="flex items-center justify-between gap-2 px-3.5 py-3">
                    <button
                      type="button"
                      onClick={() => setMobilePreviewOpen((prev) => !prev)}
                      className="flex items-center gap-2 text-sm font-bold text-bm-navy min-w-0 cursor-pointer"
                    >
                      <Eye className="w-4 h-4 text-bm-teal shrink-0" />
                      <span className="truncate">
                        {mobilePreviewOpen
                          ? isAr
                            ? 'إخفاء معاينة PDF'
                            : 'Hide PDF Preview'
                          : isAr
                            ? 'معاينة PDF (٤ صفحات)'
                            : 'Preview PDF (4 Pages)'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setFullScreenPreview(true)}
                      className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-bm-border bg-bm-field text-xs font-semibold text-bm-navy hover:border-bm-teal hover:text-bm-teal shrink-0 whitespace-nowrap cursor-pointer"
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                      <span>{isAr ? 'ملء الشاشة' : 'Full Screen'}</span>
                    </button>
                  </div>

                  {mobilePreviewOpen && (
                    <div className="border-t border-bm-border/70 p-3 space-y-3 bg-slate-100/70">
                      <div className="flex items-center justify-center gap-1.5 overflow-x-auto touch-scroll-x">
                        {[1, 2, 3, 4].map((p) => (
                          <button
                            key={p}
                            type="button"
                            onClick={() => setPreviewPage(p)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-mono font-semibold shrink-0 cursor-pointer transition-colors ${
                              previewPage === p
                                ? 'bg-bm-teal text-white'
                                : 'bg-white border border-bm-border text-bm-navy'
                            }`}
                          >
                            {isAr ? `ص ${p}` : `P${p}`}
                          </button>
                        ))}
                      </div>
                      <ScaledContractPreview agreement={agreement} visiblePage={previewPage} />
                    </div>
                  )}
                </section>

                {/* Live Bilingual Preview (Desktop lg+) */}
                <aside className="hidden lg:block sticky top-20 space-y-3 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-bm-muted truncate">
                      {copy.previewTitle} · {copy.pagesCount}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <div className="inline-flex items-center gap-1 p-0.5 bg-slate-200/70 rounded-lg">
                        {[1, 2, 3, 4].map((p) => (
                          <button
                            key={p}
                            type="button"
                            onClick={() => setPreviewPage(p)}
                            className={`px-2.5 py-1 text-xs font-mono font-semibold rounded-md transition-colors cursor-pointer ${
                              previewPage === p
                                ? 'bg-white text-bm-navy shadow-sm'
                                : 'text-bm-muted hover:text-bm-navy'
                            }`}
                          >
                            P{p}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => setFullScreenPreview(true)}
                        title={isAr ? 'ملء الشاشة' : 'Full Screen'}
                        aria-label={isAr ? 'ملء الشاشة' : 'Full Screen'}
                        className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-bm-border bg-white text-bm-navy hover:border-bm-teal hover:text-bm-teal cursor-pointer"
                      >
                        <Maximize2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <ScaledContractPreview agreement={agreement} visiblePage={previewPage} />
                </aside>
              </div>
            ) : (
              /* STEP 4: AGREEMENT READY */
              <div className="space-y-5 animate-soft-reveal">
                <div className="rounded-2xl bg-bm-teal-tint border border-bm-teal-border px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <span className="w-9 h-9 rounded-full bg-bm-teal text-white flex items-center justify-center shrink-0">
                      <Check className="w-5 h-5" />
                    </span>
                    <div>
                      <div className="text-base font-bold text-bm-navy font-mono tabular-nums">
                        {isAr ? `رقم العقد: ${agreement.agreementNumber}` : `No. ${agreement.agreementNumber}`}
                      </div>
                      <div className="text-xs text-bm-teal font-semibold">
                        {agreement.hirerSignature ? copy.signed : copy.readyToShare}
                        {' · '}
                        {formatOmr(totals.grandTotalOmr)} OMR
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleDownloadPdf}
                      disabled={exportingPdf}
                      className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-xl bg-bm-teal hover:bg-bm-teal-hover text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
                    >
                      {exportingPdf ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Download className="w-4 h-4" />
                      )}
                      <span>{copy.downloadPdf}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handlePrintPdf}
                      className="inline-flex items-center justify-center gap-2 h-11 px-4 rounded-xl bg-white border border-bm-border text-bm-navy text-sm font-semibold hover:border-bm-teal hover:text-bm-teal transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Printer className="w-4 h-4" />
                      <span>{copy.printPdf}</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <button
                    type="button"
                    onClick={handleShareWhatsAppCurrent}
                    disabled={creatingLink || saving}
                    className="h-12 px-4 rounded-xl bg-white border border-bm-border hover:border-bm-teal text-bm-navy text-sm font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {creatingLink ? (
                      <Loader2 className="w-4 h-4 animate-spin text-bm-teal" />
                    ) : (
                      <MessageCircle className="w-4 h-4 text-bm-teal" />
                    )}
                    <span>{copy.shareWhatsApp}</span>
                    <ExternalLink className="w-3.5 h-3.5 text-bm-muted" />
                  </button>

                  <button
                    type="button"
                    onClick={handleCopySigningLink}
                    disabled={creatingLink || saving}
                    className="h-12 px-4 rounded-xl bg-white border border-bm-border hover:border-bm-teal text-bm-navy text-sm font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {copiedLink ? (
                      <Check className="w-4 h-4 text-bm-teal" />
                    ) : (
                      <Copy className="w-4 h-4 text-bm-navy" />
                    )}
                    <span>{copiedLink ? copy.linkCopied : copy.copyLink}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleCopySummary}
                    disabled={creatingLink || saving}
                    className="h-12 px-4 rounded-xl bg-white border border-bm-border hover:border-bm-teal text-bm-navy text-sm font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    <ClipboardCopy className="w-4 h-4 text-bm-navy" />
                    <span>{copy.copySummary}</span>
                  </button>
                </div>

                {agreement.signTokenActive && agreement.signTokenExpiresAt && (
                  <div className="rounded-xl bg-white border border-bm-border px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-bm-muted">
                    <span>
                      {copy.linkExpiresLabel}:{' '}
                      <strong className="font-mono text-bm-navy tabular-nums">
                        {new Date(agreement.signTokenExpiresAt).toLocaleString(
                          isAr ? 'ar-OM' : 'en-GB',
                          { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }
                        )}
                      </strong>
                    </span>
                    <button
                      type="button"
                      onClick={handleRevokeActiveLink}
                      disabled={revokingLink}
                      className="inline-flex items-center gap-1 font-semibold text-red-700 hover:underline disabled:opacity-50 cursor-pointer"
                    >
                      <ShieldOff className="w-3.5 h-3.5" />
                      <span>{copy.revokeLink}</span>
                    </button>
                  </div>
                )}

                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-semibold text-bm-navy">
                      <FileText className="w-4 h-4 text-bm-teal shrink-0" />
                      <span>{copy.pagesCount}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                      <button
                        type="button"
                        onClick={() => setFullScreenPreview(true)}
                        className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-bm-border bg-white text-xs font-semibold text-bm-navy hover:border-bm-teal hover:text-bm-teal whitespace-nowrap cursor-pointer"
                      >
                        <Maximize2 className="w-3.5 h-3.5" />
                        <span>{isAr ? 'ملء الشاشة' : 'Full Screen'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleGoStep(3)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-bm-teal hover:underline cursor-pointer"
                      >
                        <ChevronLeft className="w-3.5 h-3.5 rtl:rotate-180" />
                        <span>{isAr ? 'تعديل التوقيع أو البيانات' : 'Edit details or signatures'}</span>
                      </button>
                    </div>
                  </div>

                  <ScaledContractPreview agreement={agreement} />
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Offscreen A4 PDF capture nodes (isolated sandbox prevents mobile viewport overflow) */}
      <div aria-hidden="true" className="pdf-capture-sandbox">
        <div className="pdf-capture-canvas">
          <ContractDocument agreement={agreement} pageRefs={captureRefs} captureMode />
        </div>
      </div>

      {/* Vector Print / Save PDF nodes */}
      <div className="print-only-root hidden">
        <ContractDocument agreement={agreement} captureMode />
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile navigation"
        className="no-print md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-bm-border safe-bottom"
      >
        <div className="grid grid-cols-3 min-h-14 py-1 items-center">
          <button
            type="button"
            onClick={() => setView('wizard')}
            className={`flex flex-col items-center justify-center gap-0.5 h-full min-h-[44px] px-1 min-w-0 transition-colors cursor-pointer ${
              view === 'wizard' ? 'text-bm-teal font-bold' : 'text-bm-muted font-medium'
            }`}
          >
            <FilePlus2 className="w-5 h-5 shrink-0" />
            <span className="text-[11px] leading-tight truncate max-w-full">
              {isAr ? 'عقد جديد' : 'New'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setView('history')}
            className={`flex flex-col items-center justify-center gap-0.5 h-full min-h-[44px] px-1 min-w-0 transition-colors cursor-pointer ${
              view === 'history' ? 'text-bm-teal font-bold' : 'text-bm-muted font-medium'
            }`}
          >
            <FileText className="w-5 h-5 shrink-0" />
            <span className="text-[11px] leading-tight truncate max-w-full tabular-nums">
              {copy.agreements}
              {agreements.length > 0 ? ` (${agreements.length})` : ''}
            </span>
          </button>

          <button
            type="button"
            onClick={handleSaveDraft}
            disabled={saving}
            className="flex flex-col items-center justify-center gap-0.5 h-full min-h-[44px] px-1 min-w-0 text-bm-muted hover:text-bm-teal font-medium transition-colors disabled:opacity-50 cursor-pointer"
          >
            <Save className="w-5 h-5 shrink-0" />
            <span className="text-[11px] leading-tight truncate max-w-full">
              {saving ? '...' : isAr ? 'حفظ' : 'Save'}
            </span>
          </button>
        </div>
      </nav>

      {/* Settings Modal */}
      {showSettings && (
        <SettingsModal
          lang={lang}
          onClose={() => setShowSettings(false)}
          onSettingsChanged={onCompanyUpdated}
          onSignOut={onSignOut}
          onSignOutAll={onSignOutAll}
          onForceLogin={onForceLogin}
          onShowToast={showToast}
          loggingOut={loggingOut}
          logoutAction={logoutAction}
          logoutError={logoutError}
          onClearLogoutError={onClearLogoutError}
        />
      )}

      {/* Manage Fleet Modal */}
      {showFleetManager && (
        <FleetManagerModal
          lang={lang}
          vehicles={fleetVehicles}
          loading={fleetLoading}
          loadError={fleetError}
          onRefresh={loadFleet}
          onVehiclesChange={setFleetVehicles}
          onClose={() => setShowFleetManager(false)}
          onSessionExpired={onSessionExpired}
          onShowToast={showToast}
        />
      )}

      {/* Secure Customer Access Sharing Modal */}
      {shareModalData && (
        <ShareAccessModal
          data={shareModalData}
          lang={lang}
          busy={creatingLink || revokingLink}
          onClose={() => setShareModalData(null)}
          onRegenerate={async () => {
            const refreshed = await issueFreshSigningLink(
              shareModalData.agreement,
              shareModalData.agreement.hirerSignature ? { reissueRevision: true } : undefined
            );
            if (refreshed) {
              setShareModalData(refreshed);
              showToast(copy.linkGenerated);
            }
          }}
          onRevoke={async () => {
            await handleRevokeLinkFor(shareModalData.agreement);
          }}
        />
      )}

      {/* Full-Screen Scaled PDF Preview Modal */}
      {fullScreenPreview && (
        <PdfPreviewModal
          agreement={agreement}
          lang={lang}
          initialPage={step < 4 ? previewPage : 'all'}
          onClose={() => setFullScreenPreview(false)}
          onDownloadPdf={handleDownloadPdf}
          exportingPdf={exportingPdf}
        />
      )}

      {/* Toast */}
      {toast && (
        <div
          role="status"
          className={`no-print fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:bottom-5 left-1/2 -translate-x-1/2 z-50 max-w-[calc(100vw-1.5rem)] break-words text-center px-4 py-2.5 rounded-xl text-sm font-semibold shadow-lg transition-transform ${
            toast.tone === 'err' ? 'bg-red-800 text-white' : 'bg-bm-navy text-white'
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}
