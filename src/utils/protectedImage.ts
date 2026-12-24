import { getAuthHeaders, getCustomerAuthHeaders } from './storage';

const MAX_CACHE_ENTRIES = 60;
const DEFAULT_RETRY_DELAYS_MS = [300, 700, 1200];
const RETRYABLE_STATUSES = new Set([404, 425, 429, 500, 502, 503, 504]);

const dataUrlCache = new Map<string, string>();
const inFlightRequests = new Map<string, Promise<string>>();

export interface FetchProtectedImageOptions {
  retryDelaysMs?: number[];
  forceFresh?: boolean;
}

export function isProtectedAssetUrl(src: string | undefined | null): boolean {
  if (!src || typeof src !== 'string') return false;
  return src.startsWith('/api/agreements/') || src.startsWith('/api/customer/assets/');
}

export function isCustomerAssetUrl(src: string): boolean {
  return src.startsWith('/api/customer/assets/');
}

export function getCachedProtectedImage(src: string): string | null {
  return dataUrlCache.get(src) || null;
}

export function clearProtectedImageCache(src?: string): void {
  if (src) {
    dataUrlCache.delete(src);
    inFlightRequests.delete(src);
    return;
  }
  dataUrlCache.clear();
  inFlightRequests.clear();
}

function cacheSet(key: string, value: string): void {
  if (dataUrlCache.has(key)) {
    dataUrlCache.delete(key);
  } else if (dataUrlCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = dataUrlCache.keys().next().value;
    if (oldestKey) dataUrlCache.delete(oldestKey);
  }
  dataUrlCache.set(key, value);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      if (!result.startsWith('data:image/')) {
        reject(new Error('Loaded asset is not a valid image.'));
        return;
      }
      resolve(result);
    };
    reader.onerror = () => reject(new Error('Failed to decode signature image data.'));
    reader.readAsDataURL(blob);
  });
}

async function fetchOnce(src: string): Promise<{ dataUrl?: string; status?: number; retryable: boolean; error?: string }> {
  try {
    const res = await fetch(src, {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: isCustomerAssetUrl(src) ? getCustomerAuthHeaders() : getAuthHeaders(),
    });

    if (!res.ok) {
      return {
        status: res.status,
        retryable: RETRYABLE_STATUSES.has(res.status),
        error: `Image request failed (${res.status})`,
      };
    }

    const contentType = (res.headers.get('Content-Type') || '').toLowerCase();
    if (!contentType.startsWith('image/')) {
      return {
        status: res.status,
        retryable: false,
        error: 'Server returned an unexpected non-image response.',
      };
    }

    const blob = await res.blob();
    if (!blob || blob.size === 0) {
      return {
        status: res.status,
        retryable: true,
        error: 'Signature image file was empty.',
      };
    }

    const dataUrl = await blobToDataUrl(blob);
    return { dataUrl, status: res.status, retryable: false };
  } catch (err) {
    return {
      retryable: true,
      error: err instanceof Error ? err.message : 'Network error loading signature image.',
    };
  }
}

/**
 * Fetches a private signature or contract image from an authenticated backend proxy
 * (/api/agreements/:id/assets/:assetId or /api/customer/assets/:assetId), retrying
 * briefly on transient KV propagation delays, and returns a decoded base64 data URL.
 */
export async function fetchProtectedImageDataUrl(
  rawSrc: string,
  options: FetchProtectedImageOptions = {}
): Promise<string> {
  if (!rawSrc) {
    throw new Error('Missing image source.');
  }
  if (rawSrc.startsWith('data:image/')) {
    return rawSrc;
  }
  if (!isProtectedAssetUrl(rawSrc)) {
    return rawSrc;
  }

  const { retryDelaysMs = DEFAULT_RETRY_DELAYS_MS, forceFresh = false } = options;

  if (!forceFresh) {
    const cached = dataUrlCache.get(rawSrc);
    if (cached) return cached;
    const inflight = inFlightRequests.get(rawSrc);
    if (inflight) return inflight;
  } else {
    dataUrlCache.delete(rawSrc);
  }

  const promise = (async () => {
    let lastError = 'Could not load protected image.';
    for (let attempt = 0; attempt <= retryDelaysMs.length; attempt++) {
      const result = await fetchOnce(rawSrc);
      if (result.dataUrl) {
        cacheSet(rawSrc, result.dataUrl);
        return result.dataUrl;
      }
      lastError = result.error || lastError;
      if (!result.retryable || attempt >= retryDelaysMs.length) {
        break;
      }
      await sleep(retryDelaysMs[attempt]);
    }
    throw new Error(lastError);
  })();

  inFlightRequests.set(rawSrc, promise);
  try {
    return await promise;
  } finally {
    if (inFlightRequests.get(rawSrc) === promise) {
      inFlightRequests.delete(rawSrc);
    }
  }
}

/**
 * Waits until an HTMLImageElement finishes loading and decoding with naturalWidth > 0.
 */
export async function ensureImageDecoded(img: HTMLImageElement): Promise<void> {
  if (!img.complete) {
    await new Promise<void>((resolve, reject) => {
      const onLoad = () => {
        cleanup();
        resolve();
      };
      const onError = () => {
        cleanup();
        reject(new Error('Image element failed to load.'));
      };
      const cleanup = () => {
        img.removeEventListener('load', onLoad);
        img.removeEventListener('error', onError);
      };
      img.addEventListener('load', onLoad, { once: true });
      img.addEventListener('error', onError, { once: true });
    });
  }

  if (typeof img.decode === 'function') {
    await img.decode();
  }

  if (!img.complete || img.naturalWidth <= 0) {
    throw new Error('Image decoded with zero width.');
  }
}
