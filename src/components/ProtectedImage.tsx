import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import {
  fetchProtectedImageDataUrl,
  getCachedProtectedImage,
  isProtectedAssetUrl,
} from '../utils/protectedImage';

interface ProtectedImageProps {
  src: string;
  alt: string;
  className?: string;
  dataSigKind?: string;
  retryLabel?: string;
  unavailableLabel?: string;
  emptyFallback?: React.ReactNode;
  compact?: boolean;
  onStatusChange?: (status: 'empty' | 'loading' | 'loaded' | 'error') => void;
}

/**
 * Displays private signature/document images fetched through authenticated backend APIs.
 * Never exposes files publicly; handles KV propagation retries, loading states, and inline retry.
 */
export function ProtectedImage({
  src,
  alt,
  className = 'max-h-full max-w-full object-contain',
  dataSigKind,
  retryLabel = 'Retry',
  unavailableLabel = 'Signature unavailable',
  emptyFallback = null,
  compact = false,
  onStatusChange,
}: ProtectedImageProps) {
  const isProtected = isProtectedAssetUrl(src);
  const initialResolved = !src
    ? ''
    : isProtected
      ? getCachedProtectedImage(src) || ''
      : src;

  const [resolvedSrc, setResolvedSrc] = useState<string>(initialResolved);
  const [status, setStatus] = useState<'empty' | 'loading' | 'loaded' | 'error'>(() => {
    if (!src) return 'empty';
    return initialResolved ? 'loaded' : 'loading';
  });
  const [retryCount, setRetryCount] = useState(0);

  const loadImage = useCallback(
    async (forceFresh: boolean, isActive: () => boolean) => {
      if (!src) {
        if (!isActive()) return;
        setResolvedSrc('');
        setStatus('empty');
        onStatusChange?.('empty');
        return;
      }

      if (!isProtectedAssetUrl(src)) {
        if (!isActive()) return;
        setResolvedSrc(src);
        setStatus('loaded');
        onStatusChange?.('loaded');
        return;
      }

      if (!forceFresh) {
        const cached = getCachedProtectedImage(src);
        if (cached) {
          if (!isActive()) return;
          setResolvedSrc(cached);
          setStatus('loaded');
          onStatusChange?.('loaded');
          return;
        }
      }

      if (!isActive()) return;
      setStatus('loading');
      onStatusChange?.('loading');

      try {
        const dataUrl = await fetchProtectedImageDataUrl(src, { forceFresh });
        if (!isActive()) return;
        setResolvedSrc(dataUrl);
        setStatus('loaded');
        onStatusChange?.('loaded');
      } catch {
        if (!isActive()) return;
        setResolvedSrc('');
        setStatus('error');
        onStatusChange?.('error');
      }
    },
    [onStatusChange, src]
  );

  useEffect(() => {
    let active = true;
    loadImage(retryCount > 0, () => active);
    return () => {
      active = false;
    };
  }, [loadImage, retryCount]);

  if (!src) {
    return <>{emptyFallback}</>;
  }

  if (status === 'loaded' && resolvedSrc) {
    return (
      <img
        src={resolvedSrc}
        alt={alt}
        referrerPolicy="no-referrer"
        className={className}
        data-protected-src={isProtected ? src : undefined}
        data-sig-kind={dataSigKind}
        data-sig-status="loaded"
      />
    );
  }

  if (status === 'error') {
    return (
      <div
        className="flex flex-col items-center justify-center gap-1 text-center w-full h-full px-1"
        data-protected-src={isProtected ? src : undefined}
        data-sig-kind={dataSigKind}
        data-sig-status="error"
      >
        {!compact && (
          <span className="text-[10px] text-amber-800 font-medium leading-tight">
            {unavailableLabel}
          </span>
        )}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setRetryCount((c) => c + 1);
          }}
          className="inline-flex items-center gap-1 text-[9px] font-semibold text-bm-teal hover:underline cursor-pointer"
        >
          <RefreshCw className="w-2.5 h-2.5" />
          <span>{retryLabel}</span>
        </button>
      </div>
    );
  }

  return (
    <div
      className="flex items-center justify-center w-full h-full text-bm-muted/70"
      data-protected-src={isProtected ? src : undefined}
      data-sig-kind={dataSigKind}
      data-sig-status="loading"
    >
      <Loader2 className={compact ? 'w-3 h-3 animate-spin' : 'w-4 h-4 animate-spin'} />
    </div>
  );
}
