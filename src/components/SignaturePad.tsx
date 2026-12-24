import React, { useEffect, useRef, useState } from 'react';
import { Eraser, Loader2, PenLine, RefreshCw } from 'lucide-react';
import {
  clearProtectedImageCache,
  fetchProtectedImageDataUrl,
  isProtectedAssetUrl,
} from '../utils/protectedImage';

interface SignaturePadProps {
  label: string;
  value: string;
  onChange: (dataUrl: string) => void;
  placeholder?: string;
  clearLabel?: string;
  required?: boolean;
  height?: number;
  inkColor?: string;
  readOnly?: boolean;
}

function drawContainFit(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  width: number,
  height: number
) {
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  if (!natW || !natH) return;
  const pad = 6;
  const availW = Math.max(10, width - pad * 2);
  const availH = Math.max(10, height - pad * 2);
  const scale = Math.min(availW / natW, availH / natH);
  const drawW = natW * scale;
  const drawH = natH * scale;
  const offsetX = (width - drawW) / 2;
  const offsetY = (height - drawH) / 2;
  ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
}

export function SignaturePad({
  label,
  value,
  onChange,
  placeholder = 'Sign here with finger or mouse',
  clearLabel = 'Clear',
  required = false,
  height = 128,
  inkColor = '#1B49C8',
  readOnly = false,
}: SignaturePadProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const isDrawingRef = useRef(false);
  const hasDrawnStrokeRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const [hasInk, setHasInk] = useState(Boolean(value));
  const [loadingImage, setLoadingImage] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [retryToken, setRetryToken] = useState(0);

  useEffect(() => {
    setHasInk(Boolean(value));
    if (!value) {
      setLoadingImage(false);
      setLoadError(false);
    }
  }, [value]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    let cancelled = false;

    const renderValue = async () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.max(240, Math.floor(rect.width));
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      if (!value) {
        if (!cancelled) {
          setLoadingImage(false);
          setLoadError(false);
        }
        return;
      }

      const needsAuthFetch = isProtectedAssetUrl(value);
      let imageSrc = value;
      if (needsAuthFetch) {
        if (!cancelled) {
          setLoadingImage(true);
          setLoadError(false);
        }
        try {
          imageSrc = await fetchProtectedImageDataUrl(value, { forceFresh: retryToken > 0 });
        } catch {
          if (!cancelled) {
            setLoadingImage(false);
            setLoadError(true);
          }
          return;
        }
      }

      if (cancelled) return;

      const img = new Image();
      img.onload = () => {
        if (cancelled) return;
        ctx.clearRect(0, 0, width, height);
        drawContainFit(ctx, img, width, height);
        setLoadingImage(false);
        setLoadError(false);
        setHasInk(true);
      };
      img.onerror = () => {
        if (cancelled) return;
        setLoadingImage(false);
        setLoadError(true);
      };
      img.src = imageSrc;
    };

    renderValue();
    const onResize = () => {
      if (!isDrawingRef.current) {
        renderValue();
      }
    };
    window.addEventListener('resize', onResize);
    return () => {
      cancelled = true;
      window.removeEventListener('resize', onResize);
    };
  }, [height, retryToken, value]);

  const getCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (readOnly || loadingImage) return;
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    const pt = getCoords(e);
    isDrawingRef.current = true;
    hasDrawnStrokeRef.current = true;
    lastPointRef.current = pt;

    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.strokeStyle = inkColor;
      ctx.fillStyle = inkColor;
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 1.1, 0, Math.PI * 2);
      ctx.fill();
    }
    setLoadError(false);
    setHasInk(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (readOnly || !isDrawingRef.current) return;
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const next = getCoords(e);
    const prev = lastPointRef.current || next;
    const midX = (prev.x + next.x) / 2;
    const midY = (prev.y + next.y) / 2;

    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.quadraticCurveTo(prev.x, prev.y, midX, midY);
    ctx.lineTo(next.x, next.y);
    ctx.stroke();

    lastPointRef.current = next;
  };

  const finishStroke = () => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    lastPointRef.current = null;
    if (!hasDrawnStrokeRef.current) return;
    hasDrawnStrokeRef.current = false;
    const canvas = canvasRef.current;
    if (!canvas) return;
    onChange(canvas.toDataURL('image/png'));
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.restore();
      }
    }
    if (isProtectedAssetUrl(value)) {
      clearProtectedImageCache(value);
    }
    hasDrawnStrokeRef.current = false;
    setHasInk(false);
    setLoadError(false);
    setLoadingImage(false);
    onChange('');
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label className="text-sm font-semibold text-bm-navy">
          {label}
          {required && <span className="text-red-600 ms-1">*</span>}
        </label>
        {!readOnly && hasInk && (
          <button
            type="button"
            onClick={handleClear}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-bm-muted hover:text-red-700 min-h-[32px] px-2 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Eraser className="w-3.5 h-3.5" />
            <span>{clearLabel}</span>
          </button>
        )}
      </div>
      <div
        ref={containerRef}
        className="relative w-full rounded-xl border border-bm-border bg-white overflow-hidden select-none touch-none focus-within:ring-2 focus-within:ring-bm-teal/30 focus-within:border-bm-teal transition-colors"
      >
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          onPointerLeave={finishStroke}
          className={`block w-full ${readOnly ? 'cursor-default' : 'cursor-crosshair'}`}
        />
        {loadingImage && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-white/80 gap-2 text-xs font-medium text-bm-muted">
            <Loader2 className="w-4 h-4 animate-spin text-bm-teal" />
            <span>Loading signature...</span>
          </div>
        )}
        {loadError && !loadingImage && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-amber-50/95 gap-2 px-3 text-center">
            <span className="text-xs font-medium text-amber-900">
              Saved signature could not be loaded.
            </span>
            <button
              type="button"
              onClick={() => setRetryToken((t) => t + 1)}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-white border border-amber-300 text-xs font-semibold text-bm-navy hover:border-bm-teal cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
          </div>
        )}
        {!hasInk && !loadingImage && !loadError && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 text-bm-muted/70">
            <PenLine className="w-4 h-4" />
            <span className="text-xs font-medium">{placeholder}</span>
          </div>
        )}
        <div className="pointer-events-none absolute left-4 right-4 bottom-3 border-b border-dashed border-slate-200" />
      </div>
    </div>
  );
}
