import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Download,
  Image as ImageIcon,
  Loader2,
  Lock,
  RefreshCw,
  Trash2,
  X,
  ZoomIn,
} from 'lucide-react';
import type { Language, UploadedDocImage } from '../types/agreement';
import { t } from '../i18n/translations';
import { ProtectedImage } from './ProtectedImage';
import {
  fetchProtectedImageDataUrl,
  isProtectedAssetUrl,
} from '../utils/protectedImage';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';

interface IdPhotoUploaderProps {
  lang: Language;
  value: UploadedDocImage[];
  onChange: (next: UploadedDocImage[]) => void;
  agreementNumber?: string;
  onShowToast?: (text: string, tone?: 'ok' | 'err') => void;
  mode?: 'staff' | 'customer' | 'staff_readonly';
  alreadyUploadedSides?: Array<'id_front' | 'id_back'>;
}

type CivilIdSlot = 'id_front' | 'id_back';

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const MAX_RAW_INPUT_BYTES = 20 * 1024 * 1024; // 20 MB raw pre-compression safety cap
const TARGET_MAX_BYTES = 300 * 1024; // ~300 KB upper target
const INITIAL_MAX_SIDE = 1600;

function formatBytes(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

function getFileExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx).toLowerCase() : '';
}

function resolveMimeType(file: File): string | null {
  const type = (file.type || '').toLowerCase().trim();
  if (ALLOWED_MIME_TYPES.has(type)) return type;
  if (!type) {
    const ext = getFileExtension(file.name);
    if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
    if (ext === '.png') return 'image/png';
    if (ext === '.webp') return 'image/webp';
  }
  return null;
}

function mimeToExt(mime: string): string {
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  return 'jpg';
}

function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Failed to encode compressed image.'));
          return;
        }
        resolve(blob);
      },
      mime,
      quality
    );
  });
}

async function decodeImageSource(
  file: File
): Promise<{ width: number; height: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; cleanup: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return {
        width: bitmap.width,
        height: bitmap.height,
        draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fallback below for browsers that reject createImageBitmap options
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image.'));
      el.src = objectUrl;
    });
    return {
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

/**
 * Compresses JPG, PNG, or WebP Civil ID photos toward ~200-300 KB while
 * keeping card text and numbers crisp and readable.
 */
async function compressCivilIdImage(
  file: File,
  detectedMime: string
): Promise<{ dataUrl: string; sizeBytes: number; contentType: string }> {
  const source = await decodeImageSource(file);
  try {
    const { width, height } = source;
    if (!width || !height) {
      throw new Error('Invalid image dimensions.');
    }

    // Preserve already-compact, readable images (<= 300 KB and <= 1600px) without re-encoding loss
    const longestSide = Math.max(width, height);
    if (file.size > 0 && file.size <= TARGET_MAX_BYTES && longestSide <= INITIAL_MAX_SIDE) {
      const rawDataUrl = await readFileAsDataUrl(file);
      return {
        dataUrl: rawDataUrl,
        sizeBytes: file.size,
        contentType: detectedMime,
      };
    }

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas is unavailable in this browser.');
    }

    const renderScaled = (maxSide: number) => {
      const scale = Math.min(1, maxSide / longestSide);
      const targetW = Math.max(1, Math.round(width * scale));
      const targetH = Math.max(1, Math.round(height * scale));
      canvas.width = targetW;
      canvas.height = targetH;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      source.draw(ctx, targetW, targetH);
    };

    const outputMime = 'image/jpeg';
    let bestBlob: Blob | null = null;

    // Pass 1: Keep crisp high resolution (up to 1600px) and step down JPEG quality
    renderScaled(Math.min(INITIAL_MAX_SIDE, longestSide));
    const initialQualities = [0.86, 0.8, 0.74, 0.68, 0.62, 0.56, 0.5];
    for (const quality of initialQualities) {
      const blob = await canvasToBlob(canvas, outputMime, quality);
      if (!bestBlob || blob.size < bestBlob.size) {
        bestBlob = blob;
      }
      if (blob.size <= TARGET_MAX_BYTES) {
        return {
          dataUrl: await readFileAsDataUrl(blob),
          sizeBytes: blob.size,
          contentType: outputMime,
        };
      }
    }

    // Pass 2: Gradually reduce dimensions only if still above ~300 KB
    const fallbackSides = [1400, 1280, 1152, 1024, 900];
    const fallbackQualities = [0.76, 0.68, 0.6, 0.52];
    for (const maxSide of fallbackSides) {
      if (maxSide >= longestSide && maxSide > 900) continue;
      renderScaled(maxSide);
      for (const quality of fallbackQualities) {
        const blob = await canvasToBlob(canvas, outputMime, quality);
        if (!bestBlob || blob.size < bestBlob.size) {
          bestBlob = blob;
        }
        if (blob.size <= TARGET_MAX_BYTES) {
          return {
            dataUrl: await readFileAsDataUrl(blob),
            sizeBytes: blob.size,
            contentType: outputMime,
          };
        }
      }
    }

    // Safety fallback so very complex photos still return a usable JPEG
    if (!bestBlob) {
      bestBlob = await canvasToBlob(canvas, outputMime, 0.5);
    }
    return {
      dataUrl: await readFileAsDataUrl(bestBlob),
      sizeBytes: bestBlob.size,
      contentType: outputMime,
    };
  } finally {
    source.cleanup();
  }
}

function dataUrlToBlob(dataUrl: string): Blob {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    throw new Error('Invalid image data URL.');
  }
  const mime = match[1];
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

function buildDownloadFilename(
  slot: CivilIdSlot,
  doc: UploadedDocImage,
  agreementNumber?: string
): string {
  const side = slot === 'id_front' ? 'front' : 'back';
  const agrPart = (agreementNumber || '').replace(/[^a-zA-Z0-9_-]/g, '');
  const prefix = agrPart ? `civil-id-${agrPart}-${side}` : `civil-id-${side}`;
  const contentType = doc.contentType || '';
  if (contentType) {
    return `${prefix}.${mimeToExt(contentType)}`;
  }
  const origExt = getFileExtension(doc.name);
  if (ALLOWED_EXTENSIONS.has(origExt)) {
    return `${prefix}${origExt}`;
  }
  return `${prefix}.jpg`;
}

export function IdPhotoUploader({
  lang,
  value,
  onChange,
  agreementNumber,
  onShowToast,
  mode = 'staff',
  alreadyUploadedSides = [],
}: IdPhotoUploaderProps) {
  const copy = t(lang);
  const isAr = lang === 'ar';
  const isCustomer = mode === 'customer';
  const isReadOnlyStaff = mode === 'staff_readonly';

  const cameraRefs = useRef<Record<CivilIdSlot, HTMLInputElement | null>>({
    id_front: null,
    id_back: null,
  });
  const galleryRefs = useRef<Record<CivilIdSlot, HTMLInputElement | null>>({
    id_front: null,
    id_back: null,
  });

  const [busySlot, setBusySlot] = useState<CivilIdSlot | null>(null);
  const [downloadingSlot, setDownloadingSlot] = useState<CivilIdSlot | null>(null);
  const [replaceOpenSlot, setReplaceOpenSlot] = useState<CivilIdSlot | null>(null);
  const [slotErrors, setSlotErrors] = useState<Partial<Record<CivilIdSlot, string>>>({});
  const [previewDoc, setPreviewDoc] = useState<{ slot: CivilIdSlot; title: string; doc: UploadedDocImage } | null>(null);

  useBodyScrollLock(Boolean(previewDoc));

  useEffect(() => {
    if (!previewDoc) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreviewDoc(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewDoc]);

  const allSlots: Array<{ key: CivilIdSlot; label: string; fileBase: string }> = [
    { key: 'id_front', label: copy.idFront, fileBase: 'civil-id-front' },
    { key: 'id_back', label: copy.idBack, fileBase: 'civil-id-back' },
  ];

  const slots = isReadOnlyStaff
    ? allSlots.filter(({ key }) => value.some((d) => d.label === key))
    : allSlots;

  if (isReadOnlyStaff && slots.length === 0) {
    return null;
  }

  const hasPendingLocal = value.some(
    (item) => (item.label === 'id_front' || item.label === 'id_back') && item.dataUrl.startsWith('data:image/')
  );

  const handleFileChange = async (slot: CivilIdSlot, file: File | undefined | null) => {
    if (!file) return;
    setSlotErrors((prev) => ({ ...prev, [slot]: undefined }));

    const detectedMime = resolveMimeType(file);
    if (!detectedMime) {
      setSlotErrors((prev) => ({ ...prev, [slot]: copy.civilIdUnsupportedType }));
      return;
    }

    if (file.size > MAX_RAW_INPUT_BYTES) {
      setSlotErrors((prev) => ({ ...prev, [slot]: copy.civilIdTooLarge }));
      return;
    }

    setBusySlot(slot);
    setReplaceOpenSlot(null);
    try {
      const compressed = await compressCivilIdImage(file, detectedMime);
      const ext = mimeToExt(compressed.contentType);
      const agrPart = (agreementNumber || '').replace(/[^a-zA-Z0-9_-]/g, '');
      const cleanName = agrPart
        ? `civil-id-${agrPart}-${slot === 'id_front' ? 'front' : 'back'}.${ext}`
        : `civil-id-${slot === 'id_front' ? 'front' : 'back'}.${ext}`;

      const item: UploadedDocImage = {
        id: `doc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        label: slot,
        dataUrl: compressed.dataUrl,
        name: cleanName,
        addedAt: new Date().toISOString(),
        sizeBytes: compressed.sizeBytes,
        contentType: compressed.contentType,
      };

      // Strictly keep only Civil ID front/back slots and preserve the other side
      const filtered = value.filter(
        (d) => (d.label === 'id_front' || d.label === 'id_back') && d.label !== slot
      );
      onChange([...filtered, item]);
    } catch {
      setSlotErrors((prev) => ({ ...prev, [slot]: copy.civilIdProcessError }));
    } finally {
      setBusySlot(null);
    }
  };

  const handleRemove = (slot: CivilIdSlot) => {
    setSlotErrors((prev) => ({ ...prev, [slot]: undefined }));
    setReplaceOpenSlot((prev) => (prev === slot ? null : prev));
    onChange(
      value.filter(
        (d) => (d.label === 'id_front' || d.label === 'id_back') && d.label !== slot
      )
    );
  };

  const handleDownload = async (slot: CivilIdSlot, doc: UploadedDocImage) => {
    setSlotErrors((prev) => ({ ...prev, [slot]: undefined }));
    setDownloadingSlot(slot);
    try {
      const resolvedDataUrl = isProtectedAssetUrl(doc.dataUrl)
        ? await fetchProtectedImageDataUrl(doc.dataUrl)
        : doc.dataUrl;
      const blob = dataUrlToBlob(resolvedDataUrl);
      const blobUrl = URL.createObjectURL(blob);
      const filename = buildDownloadFilename(slot, doc, agreementNumber);

      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = filename;
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
    } catch {
      setSlotErrors((prev) => ({ ...prev, [slot]: copy.civilIdDownloadError }));
      onShowToast?.(copy.civilIdDownloadError, 'err');
    } finally {
      setDownloadingSlot(null);
    }
  };

  return (
    <section className="space-y-3.5" aria-labelledby="civil-id-upload-heading">
      <div className="border-b border-bm-border/70 pb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <h2 id="civil-id-upload-heading" className="text-base font-bold text-bm-navy">
            {isReadOnlyStaff
              ? isAr
                ? 'البطاقة الشخصية للعميل'
                : 'Customer Civil ID'
              : copy.idPhotos}
          </h2>
          {!isReadOnlyStaff && (
            <span className="text-[11px] font-medium text-bm-muted bg-slate-100 border border-bm-border/80 rounded-full px-2 py-0.5 shrink-0">
              {copy.civilIdOptional}
            </span>
          )}
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-bm-teal shrink-0">
          <Lock className="w-3 h-3 shrink-0" />
          <span>
            {isCustomer
              ? isAr
                ? 'رفع آمن وخاص'
                : 'Secure & private'
              : isAr
                ? 'خاص بالموظفين'
                : 'Staff only'}
          </span>
        </span>
      </div>

      <p className="text-xs text-bm-muted leading-relaxed">
        {isCustomer
          ? isAr
            ? 'اختياري — تُرسل صور البطاقة الشخصية بأمان مع توقيعك إلى موظفي شركة بن محمد فقط ولا تظهر في ملف PDF.'
            : 'Optional — sent securely with your signature to BM Car Rental staff only. Not included in the agreement PDF.'
          : isReadOnlyStaff
            ? isAr
              ? 'تم رفعها من قِبل العميل مع التوقيع. محفوظة بخصوصية للموظفين المصرح لهم فقط ولا تظهر في ملف PDF.'
              : 'Uploaded by the customer with their signature. Stored privately for authorized staff only and excluded from the PDF.'
            : copy.idPhotosHelp}
      </p>

      <div className={`grid grid-cols-1 ${slots.length > 1 ? 'sm:grid-cols-2' : 'sm:max-w-sm'} gap-3.5`}>
        {slots.map(({ key, label }) => {
          const existing = value.find((d) => d.label === key);
          const isOnFileAlready = isCustomer && !existing && alreadyUploadedSides.includes(key);
          const isBusy = busySlot === key;
          const isDownloading = downloadingSlot === key;
          const isReplaceOpen = replaceOpenSlot === key;
          const errorMsg = slotErrors[key];
          const isSavedServerAsset = Boolean(existing && isProtectedAssetUrl(existing.dataUrl));
          const sizeLabel = existing?.sizeBytes ? formatBytes(existing.sizeBytes) : '';

          return (
            <div
              key={key}
              className="rounded-xl border border-bm-border bg-white overflow-hidden flex flex-col min-w-0 shadow-xs"
            >
              {/* Hidden Camera input (environment rear camera on mobile) */}
              {!isReadOnlyStaff && (
                <input
                  ref={(el) => {
                    cameraRefs.current[key] = el;
                  }}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  capture="environment"
                  className="sr-only"
                  tabIndex={-1}
                  aria-hidden="true"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    void handleFileChange(key, file);
                    e.target.value = '';
                  }}
                />
              )}

              {/* Hidden Gallery / File Picker input (no capture attribute so gallery opens reliably) */}
              {!isReadOnlyStaff && (
                <input
                  ref={(el) => {
                    galleryRefs.current[key] = el;
                  }}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  tabIndex={-1}
                  aria-hidden="true"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    void handleFileChange(key, file);
                    e.target.value = '';
                  }}
                />
              )}

              {/* Card header */}
              <div className="px-3.5 py-2.5 bg-slate-50/90 border-b border-bm-border/70 flex items-center justify-between gap-2 min-w-0">
                <span className="text-xs font-bold text-bm-navy truncate">{label}</span>
                {existing ? (
                  <div className="flex items-center gap-1.5 shrink-0">
                    {sizeLabel && (
                      <span
                        className="text-[10px] font-mono font-medium text-bm-muted bg-white border border-bm-border/80 rounded px-1.5 py-0.5"
                        dir="ltr"
                      >
                        {sizeLabel}
                      </span>
                    )}
                    <span
                      className={`inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                        isSavedServerAsset
                          ? 'text-emerald-800 bg-emerald-50 border-emerald-200'
                          : 'text-amber-800 bg-amber-50 border-amber-200'
                      }`}
                    >
                      <CheckCircle2 className="w-2.5 h-2.5 shrink-0" />
                      <span>
                        {isSavedServerAsset
                          ? copy.civilIdUploadedBadge
                          : isCustomer
                            ? isAr
                              ? 'جاهزة للإرسال'
                              : 'Ready to submit'
                            : copy.civilIdPendingBadge}
                      </span>
                    </span>
                  </div>
                ) : isOnFileAlready ? (
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded border text-emerald-800 bg-emerald-50 border-emerald-200 shrink-0">
                    <CheckCircle2 className="w-2.5 h-2.5 shrink-0" />
                    <span>{isAr ? 'مرفوعة مسبقاً' : 'Already on file'}</span>
                  </span>
                ) : null}
              </div>

              {/* Content area */}
              <div className="p-3 flex flex-col gap-2.5 flex-1">
                {isBusy ? (
                  <div className="aspect-[1.586/1] w-full rounded-lg border border-dashed border-bm-teal/40 bg-bm-teal/5 flex flex-col items-center justify-center gap-2 text-bm-teal px-3 text-center">
                    <Loader2 className="w-6 h-6 animate-spin" />
                    <span className="text-xs font-semibold">{copy.civilIdCompressing}</span>
                  </div>
                ) : existing ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setPreviewDoc({ slot: key, title: label, doc: existing })}
                      className="group relative aspect-[1.586/1] w-full rounded-lg border border-bm-border bg-slate-100 overflow-hidden flex items-center justify-center cursor-zoom-in focus:outline-none focus:ring-2 focus:ring-bm-teal/40"
                      aria-label={`${label} — ${copy.civilIdViewFull}`}
                    >
                      {isProtectedAssetUrl(existing.dataUrl) ? (
                        <ProtectedImage
                          src={existing.dataUrl}
                          alt={label}
                          className="w-full h-full object-contain"
                          retryLabel={copy.refresh}
                          unavailableLabel={copy.civilIdUnavailable}
                        />
                      ) : (
                        <img
                          src={existing.dataUrl}
                          alt={label}
                          className="w-full h-full object-contain"
                        />
                      )}
                      <span className="pointer-events-none absolute bottom-1.5 end-1.5 inline-flex items-center gap-1 rounded-md bg-bm-navy/75 text-white text-[10px] font-medium px-2 py-1 opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                        <ZoomIn className="w-3 h-3 shrink-0" />
                        <span>{copy.civilIdViewFull}</span>
                      </span>
                    </button>

                    {/* Primary Replace / Download / Remove actions */}
                    {isReadOnlyStaff ? (
                      <button
                        type="button"
                        disabled={isDownloading}
                        onClick={() => void handleDownload(key, existing)}
                        className="w-full min-h-[40px] px-3 rounded-lg border border-bm-border bg-white text-bm-navy hover:bg-slate-50 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60 cursor-pointer"
                      >
                        {isDownloading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                        ) : (
                          <Download className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span className="truncate">
                          {isDownloading ? copy.civilIdDownloading : copy.civilIdDownload}
                        </span>
                      </button>
                    ) : (
                      <div className="grid grid-cols-3 gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setReplaceOpenSlot((prev) => (prev === key ? null : key))
                          }
                          aria-expanded={isReplaceOpen}
                          className={`min-h-[40px] px-2 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer min-w-0 ${
                            isReplaceOpen
                              ? 'bg-bm-teal text-white border-bm-teal'
                              : 'bg-white text-bm-navy border-bm-border hover:bg-slate-50'
                          }`}
                        >
                          <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{copy.civilIdReplace}</span>
                        </button>

                        <button
                          type="button"
                          disabled={isDownloading}
                          onClick={() => void handleDownload(key, existing)}
                          className="min-h-[40px] px-2 rounded-lg border border-bm-border bg-white text-bm-navy hover:bg-slate-50 text-xs font-semibold inline-flex items-center justify-center gap-1 transition-colors disabled:opacity-60 cursor-pointer min-w-0"
                        >
                          {isDownloading ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                          ) : (
                            <Download className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span className="truncate">
                            {isDownloading ? copy.civilIdDownloading : copy.civilIdDownload}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleRemove(key)}
                          className="min-h-[40px] px-2 rounded-lg border border-red-200 bg-red-50/70 text-red-700 hover:bg-red-100/80 text-xs font-semibold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer min-w-0"
                        >
                          <Trash2 className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{copy.civilIdRemove}</span>
                        </button>
                      </div>
                    )}

                    {/* Inline Camera / Gallery chooser when Replace is clicked */}
                    {!isReadOnlyStaff && isReplaceOpen && (
                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => cameraRefs.current[key]?.click()}
                          className="min-h-[42px] px-2.5 rounded-lg border border-bm-teal/35 bg-bm-teal/5 text-bm-teal hover:bg-bm-teal/10 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <Camera className="w-4 h-4 shrink-0" />
                          <span>{copy.civilIdCamera}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => galleryRefs.current[key]?.click()}
                          className="min-h-[42px] px-2.5 rounded-lg border border-bm-border bg-white text-bm-navy hover:bg-slate-50 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <ImageIcon className="w-4 h-4 shrink-0" />
                          <span>{copy.civilIdGallery}</span>
                        </button>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="aspect-[1.586/1] w-full rounded-lg border-2 border-dashed border-bm-border bg-slate-50/60 p-3 flex flex-col items-center justify-center gap-2.5 text-center">
                    <div className="grid grid-cols-2 gap-2 w-full max-w-[260px]">
                      <button
                        type="button"
                        onClick={() => cameraRefs.current[key]?.click()}
                        className="min-h-[44px] px-2.5 py-2 rounded-lg bg-bm-teal text-white hover:bg-bm-teal/90 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                      >
                        <Camera className="w-4 h-4 shrink-0" />
                        <span>{copy.civilIdCamera}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => galleryRefs.current[key]?.click()}
                        className="min-h-[44px] px-2.5 py-2 rounded-lg border border-bm-border bg-white text-bm-navy hover:bg-slate-100 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <ImageIcon className="w-4 h-4 shrink-0" />
                        <span>{copy.civilIdGallery}</span>
                      </button>
                    </div>
                    <p className="text-[11px] text-bm-muted leading-snug max-w-[240px]">
                      {copy.civilIdAcceptedTypes}
                    </p>
                  </div>
                )}

                {errorMsg && (
                  <div
                    role="alert"
                    className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-2 flex items-start gap-1.5 text-[11px] font-medium text-red-700 leading-snug"
                  >
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{errorMsg}</span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {hasPendingLocal && !isCustomer && (
        <p className="text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 flex items-center gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{copy.civilIdSavedHint}</span>
        </p>
      )}

      {/* Fullscreen private preview modal */}
      {previewDoc && (
        <div
          className="fixed inset-0 z-50 bg-bm-navy/85 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 safe-top safe-bottom"
          role="dialog"
          aria-modal="true"
          aria-label={previewDoc.title}
          onClick={() => setPreviewDoc(null)}
        >
          <div
            className="w-full max-w-3xl max-h-[90dvh] bg-white rounded-2xl overflow-hidden shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-bm-border flex items-center justify-between gap-2 bg-slate-50">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-bm-navy truncate">{previewDoc.title}</h3>
                {previewDoc.doc.sizeBytes ? (
                  <p className="text-[11px] text-bm-muted font-mono" dir="ltr">
                    {formatBytes(previewDoc.doc.sizeBytes)}
                  </p>
                ) : null}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={downloadingSlot === previewDoc.slot}
                  onClick={() => void handleDownload(previewDoc.slot, previewDoc.doc)}
                  className="min-h-[38px] px-3 rounded-lg border border-bm-border bg-white text-bm-navy hover:bg-slate-50 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {downloadingSlot === previewDoc.slot ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : (
                    <Download className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>{copy.civilIdDownload}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewDoc(null)}
                  aria-label={copy.civilIdClosePreview}
                  className="w-9 h-9 rounded-lg border border-bm-border bg-white text-bm-navy hover:bg-slate-100 inline-flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 min-h-0 overflow-auto p-3 sm:p-4 bg-slate-100 flex items-center justify-center">
              {isProtectedAssetUrl(previewDoc.doc.dataUrl) ? (
                <ProtectedImage
                  src={previewDoc.doc.dataUrl}
                  alt={previewDoc.title}
                  className="max-w-full max-h-[72dvh] object-contain rounded-lg"
                  retryLabel={copy.refresh}
                  unavailableLabel={copy.civilIdUnavailable}
                />
              ) : (
                <img
                  src={previewDoc.doc.dataUrl}
                  alt={previewDoc.title}
                  className="max-w-full max-h-[72dvh] object-contain rounded-lg"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
