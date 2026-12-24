import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  FileText,
  KeyRound,
  Plus,
  RotateCcw,
  Search,
  ShieldOff,
  Trash2,
} from 'lucide-react';
import {
  computeAgreementTotals,
  formatDisplayDate,
  formatOmr,
  type AgreementStatus,
  type Language,
  type RentalAgreement,
} from '../types/agreement';
import { t } from '../i18n/translations';
import { ProtectedImage } from './ProtectedImage';

interface AgreementsHistoryProps {
  agreements: RentalAgreement[];
  lang: Language;
  onOpen: (agreement: RentalAgreement) => void;
  onCheckIn: (agreement: RentalAgreement) => void;
  onDuplicate: (agreement: RentalAgreement) => void;
  onDelete: (id: string) => void;
  onMarkReturned: (agreement: RentalAgreement) => void;
  onCreateNew: () => void;
  onManageAccess: (agreement: RentalAgreement, options?: { reissueRevision?: boolean }) => void;
  onRevokeAccess: (agreement: RentalAgreement) => void;
  onDownloadPdf: (agreement: RentalAgreement) => void;
}

export function AgreementsHistory({
  agreements,
  lang,
  onOpen,
  onCheckIn,
  onDuplicate,
  onDelete,
  onMarkReturned,
  onCreateNew,
  onManageAccess,
  onRevokeAccess,
  onDownloadPdf,
}: AgreementsHistoryProps) {
  const copy = t(lang);
  const isAr = lang === 'ar';
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | AgreementStatus>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return agreements.filter((a) => {
      if (filter !== 'all' && a.status !== filter) return false;
      if (!q) return true;
      return (
        a.agreementNumber.toLowerCase().includes(q) ||
        a.renterName.toLowerCase().includes(q) ||
        a.plateNumber.toLowerCase().includes(q) ||
        a.typeOfVehicle.toLowerCase().includes(q) ||
        a.telephone.toLowerCase().includes(q)
      );
    });
  }, [agreements, filter, query]);

  const statusLabel = (status: AgreementStatus) => {
    if (status === 'signed') return copy.signed;
    if (status === 'awaiting_signature') return copy.awaitingSig;
    if (status === 'returned') return copy.returned;
    return copy.draft;
  };

  const getAccessBadge = (item: RentalAgreement) => {
    const access = item.accessStatus;
    if (access === 'locked') {
      return { text: copy.accessLocked, cls: 'bg-red-50 text-red-700 border-red-200' };
    }
    if (access === 'revoked') {
      return { text: copy.accessRevoked, cls: 'bg-red-50 text-red-700 border-red-200' };
    }
    if (access === 'expired') {
      return { text: copy.accessExpired, cls: 'bg-amber-50 text-amber-800 border-amber-200' };
    }
    if (access === 'active') {
      return { text: copy.accessAwaiting, cls: 'bg-amber-50 text-amber-800 border-amber-200' };
    }
    if (access === 'signed' || item.status === 'signed') {
      return { text: copy.accessSigned, cls: 'bg-bm-teal-tint text-bm-teal border-bm-teal-border' };
    }
    return null;
  };

  const formatShortDateTime = (iso?: string | null) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString(isAr ? 'ar-OM' : 'en-GB', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <div className="space-y-5 animate-soft-reveal">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-bm-navy tracking-tight">
            {copy.savedAgreements}
          </h1>
          <p className="text-sm text-bm-muted mt-0.5 tabular-nums">
            {agreements.length}{' '}
            {isAr ? 'عقد محفوظ' : agreements.length === 1 ? 'agreement' : 'agreements'}
          </p>
        </div>

        <button
          type="button"
          onClick={onCreateNew}
          className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-xl bg-bm-teal hover:bg-bm-teal-hover text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>{copy.newAgreement}</span>
        </button>
      </div>

      {/* Search + Interactive Filter Controls */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-bm-muted absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={copy.searchPlaceholder}
            className="w-full min-w-0 h-11 ps-10 pe-4 rounded-xl bg-white border border-bm-border text-base sm:text-sm text-bm-navy placeholder:text-bm-muted/70 focus:outline-none focus:ring-2 focus:ring-bm-teal/30 focus:border-bm-teal"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl overflow-x-auto touch-scroll-x max-w-full">
          {(
            [
              { key: 'all', label: copy.allFilter },
              { key: 'draft', label: copy.draft },
              { key: 'awaiting_signature', label: copy.awaitingSig },
              { key: 'signed', label: copy.signed },
              { key: 'returned', label: copy.returned },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFilter(tab.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filter === tab.key
                  ? 'bg-white text-bm-navy shadow-sm'
                  : 'text-bm-muted hover:text-bm-navy'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Empty state */}
      {filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-bm-border p-10 text-center space-y-3">
          <FileText className="w-10 h-10 text-bm-muted/60 mx-auto" />
          <h2 className="text-base font-bold text-bm-navy">{copy.noAgreements}</h2>
          <p className="text-sm text-bm-muted max-w-sm mx-auto">{copy.noAgreementsDesc}</p>
          <button
            type="button"
            onClick={onCreateNew}
            className="inline-flex items-center gap-2 h-11 px-5 rounded-xl bg-bm-teal text-white text-sm font-semibold hover:bg-bm-teal-hover transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{copy.createFirst}</span>
          </button>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-bm-border divide-y divide-bm-border/70 overflow-hidden">
          {filtered.map((item) => {
            const totals = computeAgreementTotals(item);
            const isDeleting = confirmDeleteId === item.id;
            const accessBadge = getAccessBadge(item);
            const isLinkActive = item.accessStatus === 'active' || item.accessStatus === 'locked';
            const isSigned = item.status === 'signed' || Boolean(item.signedAt);

            return (
              <div
                key={item.id}
                className="p-4 sm:p-5 flex flex-col gap-3.5 hover:bg-bm-canvas/40 transition-colors"
              >
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                  <div
                    onClick={() => onOpen(item)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') onOpen(item);
                    }}
                    className="flex-1 min-w-0 cursor-pointer space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-mono tabular-nums text-xs font-semibold text-bm-teal shrink-0">
                        #{item.agreementNumber}
                      </span>
                      <h3 className="text-base font-bold text-bm-navy break-words min-w-0">
                        {item.renterName || (isAr ? 'عميل جديد' : 'Unnamed Renter')}
                      </h3>
                      <span
                        className={`text-xs font-semibold ${
                          item.status === 'signed' || item.status === 'returned'
                            ? 'text-bm-teal'
                            : item.status === 'awaiting_signature'
                              ? 'text-amber-700'
                              : 'text-bm-muted'
                        }`}
                      >
                        {statusLabel(item.status)}
                      </span>
                      {accessBadge && accessBadge.text !== statusLabel(item.status) && (
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${accessBadge.cls}`}
                        >
                          {accessBadge.text}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-bm-muted">
                      <span>{item.typeOfVehicle || '—'}</span>
                      {item.plateNumber && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{item.plateNumber}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {formatDisplayDate(item.fromDate)} – {formatDisplayDate(item.toDate)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums font-semibold text-bm-navy">
                        {formatOmr(totals.grandTotalOmr)} OMR
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-bm-muted/90 font-mono tabular-nums">
                      <span>
                        {isAr ? 'أُنشئ:' : 'Created:'} {formatShortDateTime(item.createdAt)}
                      </span>
                      {(item.linkCreatedAt || item.signTokenExpiresAt) && (
                        <span>
                          {copy.linkCreatedLabel}:{' '}
                          {formatShortDateTime(item.linkCreatedAt)}
                        </span>
                      )}
                      {(item.linkExpiresAt || item.signTokenExpiresAt) && (
                        <span>
                          {copy.expiresAtLabel}:{' '}
                          {formatShortDateTime(item.linkExpiresAt || item.signTokenExpiresAt)}
                        </span>
                      )}
                      {item.signedAt && (
                        <span className="text-bm-teal font-semibold">
                          {copy.signedOnLabel}: {formatShortDateTime(item.signedAt)}
                        </span>
                      )}
                    </div>

                    {item.hirerSignature && (
                      <div className="pt-1 flex items-center gap-2">
                        <div className="h-8 w-24 rounded-md border border-bm-border bg-white flex items-center justify-center px-1 overflow-hidden shrink-0">
                          <ProtectedImage
                            src={item.hirerSignature}
                            alt={isAr ? 'توقيع المستأجر' : 'Customer signature'}
                            className="max-h-full max-w-full object-contain"
                            compact
                            retryLabel={isAr ? 'إعادة' : 'Retry'}
                          />
                        </div>
                        <span className="text-[11px] font-medium text-bm-muted">
                          {isAr ? 'التوقيع محفوظ' : 'Signature on file'}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpen(item)}
                      className="h-9 px-3.5 rounded-lg bg-bm-navy text-white text-xs font-semibold hover:bg-bm-navy-soft transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {copy.edit}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDownloadPdf(item)}
                      className="h-9 px-3 rounded-lg border border-bm-border bg-white text-bm-navy text-xs font-semibold hover:border-bm-teal hover:text-bm-teal transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                      title={copy.downloadPdf}
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onManageAccess(item, isSigned ? { reissueRevision: true } : undefined)
                      }
                      className="h-9 px-3 rounded-lg border border-bm-teal bg-bm-teal-tint/70 text-bm-teal text-xs font-semibold hover:bg-bm-teal-tint transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>{isSigned ? copy.reissueAccess : copy.generateSigningLink}</span>
                    </button>
                    {isLinkActive && (
                      <button
                        type="button"
                        onClick={() => onRevokeAccess(item)}
                        className="h-9 px-3 rounded-lg border border-red-200 bg-red-50 text-red-700 text-xs font-semibold hover:bg-red-100 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                        title={copy.revokeAccess}
                      >
                        <ShieldOff className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">{copy.revokeAccess}</span>
                      </button>
                    )}
                    {item.status !== 'returned' && (
                      <button
                        type="button"
                        onClick={() => onCheckIn(item)}
                        className="h-9 px-3 rounded-lg border border-bm-border bg-white text-bm-navy text-xs font-semibold hover:border-bm-teal hover:text-bm-teal transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {copy.returnCheckIn}
                      </button>
                    )}
                    {item.status !== 'returned' && (
                      <button
                        type="button"
                        onClick={() => onMarkReturned(item)}
                        className="h-9 w-9 rounded-lg border border-bm-border bg-white text-bm-muted hover:text-bm-teal hover:border-bm-teal transition-colors flex items-center justify-center shrink-0 cursor-pointer"
                        title={copy.markReturned}
                        aria-label={copy.markReturned}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onDuplicate(item)}
                      className="h-9 w-9 rounded-lg border border-bm-border bg-white text-bm-muted hover:text-bm-navy hover:border-bm-navy/40 transition-colors flex items-center justify-center shrink-0 cursor-pointer"
                      title={copy.duplicate}
                      aria-label={copy.duplicate}
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>

                    {isDeleting ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            onDelete(item.id);
                            setConfirmDeleteId(null);
                          }}
                          className="h-9 px-2.5 rounded-lg bg-red-700 text-white text-xs font-semibold cursor-pointer"
                        >
                          {copy.delete}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="h-9 px-2 rounded-lg text-bm-muted hover:text-bm-navy cursor-pointer"
                          aria-label={copy.cancel}
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(item.id)}
                        className="h-9 w-9 rounded-lg border border-bm-border bg-white text-bm-muted hover:text-red-700 hover:border-red-300 transition-colors flex items-center justify-center shrink-0 cursor-pointer"
                        title={copy.delete}
                        aria-label={copy.delete}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
