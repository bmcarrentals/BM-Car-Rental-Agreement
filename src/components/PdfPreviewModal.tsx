import React, { useState } from 'react';
import { Download, Loader2, X } from 'lucide-react';
import { ScaledContractPreview } from './ScaledContractPreview';
import type { Language, RentalAgreement } from '../types/agreement';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';

interface PdfPreviewModalProps {
  agreement: RentalAgreement;
  lang: Language;
  initialPage?: number | 'all';
  onClose: () => void;
  onDownloadPdf?: () => void;
  exportingPdf?: boolean;
}

/**
 * Full-screen mobile-friendly contract preview modal using dynamic viewport height (dvh).
 * Displays all 4 bilingual A4 pages scaled to the device width with zero horizontal overflow.
 */
export function PdfPreviewModal({
  agreement,
  lang,
  initialPage = 'all',
  onClose,
  onDownloadPdf,
  exportingPdf = false,
}: PdfPreviewModalProps) {
  const isAr = lang === 'ar';
  const [selectedPage, setSelectedPage] = useState<number | 'all'>(initialPage);

  useBodyScrollLock(true, onClose);

  return (
    <div
      className="fixed inset-0 z-50 bg-bm-navy/75 backdrop-blur-xs flex flex-col h-dvh"
      role="dialog"
      aria-modal="true"
      aria-label={isAr ? 'معاينة العقد' : 'Contract Preview'}
    >
      {/* Pinned Top Bar */}
      <div className="shrink-0 bg-bm-navy text-white border-b border-white/10 px-3 sm:px-5 py-2.5 safe-top flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm font-bold truncate">
            {isAr ? `معاينة العقد #${agreement.agreementNumber || '0000'}` : `Contract #${agreement.agreementNumber || '0000'}`}
          </div>
          <div className="text-[11px] text-slate-300 truncate">
            {isAr ? 'نسخة A4 ثنائية اللغة (٤ صفحات)' : 'Bilingual A4 (4 pages)'}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {onDownloadPdf && (
            <button
              type="button"
              onClick={onDownloadPdf}
              disabled={exportingPdf}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-bm-teal hover:bg-bm-teal-hover text-white text-xs font-semibold disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              {exportingPdf ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>PDF</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label={isAr ? 'إغلاق' : 'Close'}
            className="w-9 h-9 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Page Selector Strip */}
      <div className="shrink-0 bg-white border-b border-bm-border px-3 py-2 flex items-center justify-center gap-1.5 overflow-x-auto touch-scroll-x">
        <button
          type="button"
          onClick={() => setSelectedPage('all')}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
            selectedPage === 'all'
              ? 'bg-bm-navy text-white'
              : 'bg-bm-field text-bm-navy hover:bg-slate-200'
          }`}
        >
          {isAr ? 'الكل (٤)' : 'All (4)'}
        </button>
        {[1, 2, 3, 4].map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => setSelectedPage(p)}
            className={`px-3 py-1.5 rounded-lg text-xs font-mono font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              selectedPage === p
                ? 'bg-bm-teal text-white'
                : 'bg-bm-field text-bm-navy hover:bg-slate-200'
            }`}
          >
            {isAr ? `ص ${p}` : `P${p}`}
          </button>
        ))}
      </div>

      {/* Scrollable Preview Body */}
      <div className="flex-1 min-h-0 overflow-y-auto bg-slate-200/90 px-3 py-4 sm:p-6 safe-bottom-lg">
        <ScaledContractPreview
          agreement={agreement}
          visiblePage={selectedPage === 'all' ? undefined : selectedPage}
        />
      </div>
    </div>
  );
}
