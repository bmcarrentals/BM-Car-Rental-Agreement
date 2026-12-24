import React, { useEffect, useRef, useState } from 'react';
import { ContractDocument } from './ContractDocument';
import type { RentalAgreement } from '../types/agreement';

const A4_WIDTH_PX = 794;
const A4_HEIGHT_PX = 1123;
const PAGE_GAP_PX = 18;

interface ScaledContractPreviewProps {
  agreement: RentalAgreement;
  /** Show a single page (1..4) or all 4 pages when omitted */
  visiblePage?: number;
  className?: string;
}

/**
 * Renders the authentic 794×1123px A4 bilingual contract scaled cleanly to fit
 * any mobile or tablet viewport width (from 320px upwards) with zero horizontal overflow.
 */
export function ScaledContractPreview({
  agreement,
  visiblePage,
  className = '',
}: ScaledContractPreviewProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState<number>(A4_WIDTH_PX);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;

    const measure = () => {
      const w = el.clientWidth;
      if (w > 0) {
        setContainerWidth(Math.min(A4_WIDTH_PX, w));
      }
    };

    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(measure);
      observer.observe(el);
      return () => observer.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  const scale = Math.max(0.25, Math.min(1, containerWidth / A4_WIDTH_PX));
  const pages = visiblePage ? [visiblePage] : [1, 2, 3, 4];
  const scaledWidth = Math.round(A4_WIDTH_PX * scale);
  const scaledHeight = Math.round(A4_HEIGHT_PX * scale);

  return (
    <div ref={hostRef} className={`w-full max-w-[794px] mx-auto ${className}`}>
      <div
        className="flex flex-col items-center"
        style={{ gap: `${Math.max(12, Math.round(PAGE_GAP_PX * scale))}px` }}
      >
        {pages.map((pageNum) => (
          <div
            key={pageNum}
            dir="ltr"
            className="relative overflow-hidden rounded-lg border border-bm-border bg-white shadow-sm"
            style={{ width: `${scaledWidth}px`, height: `${scaledHeight}px` }}
          >
            <div
              className="absolute top-0 left-0 origin-top-left"
              style={{
                width: `${A4_WIDTH_PX}px`,
                height: `${A4_HEIGHT_PX}px`,
                transform: `scale(${scale})`,
              }}
            >
              <ContractDocument agreement={agreement} visiblePage={pageNum} captureMode />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
