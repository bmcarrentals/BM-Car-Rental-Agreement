import {
  ensureImageDecoded,
  fetchProtectedImageDataUrl,
  isProtectedAssetUrl,
} from './protectedImage';

export interface PdfExportOptions {
  /** Required signature image URLs (data URLs or protected API URLs) that must be loaded & decoded before export. */
  requiredSignatureUrls?: string[];
  /** Custom user-facing error message if a required signature fails to load. */
  signatureErrorMessage?: string;
}

type RestoreAction = () => void;

/**
 * Waits until all required signature images exist in the DOM, fetches any protected
 * /api/agreements/.../assets/... or /api/customer/assets/... URLs with bounded KV
 * propagation retries, replaces any loading/error placeholder nodes temporarily with
 * decoded base64 <img> tags, and asserts naturalWidth > 0 before PDF rasterization.
 */
async function prepareAndVerifyImages(
  elements: HTMLElement[],
  options: PdfExportOptions
): Promise<RestoreAction> {
  const restores: RestoreAction[] = [];
  const requiredSet = new Set(
    (options.requiredSignatureUrls || []).filter((u): u is string => Boolean(u && u.trim()))
  );
  const sigErrorMsg =
    options.signatureErrorMessage ||
    'Could not load the customer signature image for the PDF. Please wait a moment and click Retry.';

  // Collect every node that represents an image or protected signature placeholder
  const protectedNodes: HTMLElement[] = [];
  const inlineImgNodes: HTMLImageElement[] = [];

  for (const el of elements) {
    protectedNodes.push(
      ...Array.from(el.querySelectorAll<HTMLElement>('[data-protected-src]'))
    );
    for (const img of Array.from(el.querySelectorAll<HTMLImageElement>('img'))) {
      const rawSrc = img.getAttribute('src') || '';
      if (img.hasAttribute('data-protected-src')) continue;
      if (isProtectedAssetUrl(rawSrc)) {
        protectedNodes.push(img);
      } else {
        inlineImgNodes.push(img);
      }
    }
  }

  // Deduplicate protected nodes while preserving order
  const uniqueProtectedNodes = Array.from(new Set(protectedNodes));
  const seenRequiredUrls = new Set<string>();

  // Fetch all unique protected URLs first (with generous KV propagation retries)
  const urlToDataUrl = new Map<string, string>();
  const uniqueUrls = Array.from(
    new Set(
      uniqueProtectedNodes
        .map((node) => node.getAttribute('data-protected-src') || node.getAttribute('src') || '')
        .filter((u) => isProtectedAssetUrl(u))
    )
  );

  for (const url of uniqueUrls) {
    try {
      const dataUrl = await fetchProtectedImageDataUrl(url, {
        retryDelaysMs: [350, 800, 1400],
        forceFresh: false,
      });
      urlToDataUrl.set(url, dataUrl);
    } catch (err) {
      if (requiredSet.has(url)) {
        throw new Error(sigErrorMsg);
      }
      // Even non-listed signature boxes inside ContractDocument should not silently drop
      const isSigNode = uniqueProtectedNodes.some(
        (n) =>
          (n.getAttribute('data-protected-src') || n.getAttribute('src') || '') === url &&
          n.hasAttribute('data-sig-kind')
      );
      if (isSigNode) {
        throw new Error(sigErrorMsg);
      }
      console.warn('Skipping non-required protected image during PDF export:', url, err);
    }
  }

  // Replace/inline every protected node with a guaranteed decoded <img>
  for (const node of uniqueProtectedNodes) {
    const rawUrl = node.getAttribute('data-protected-src') || node.getAttribute('src') || '';
    if (requiredSet.has(rawUrl)) {
      seenRequiredUrls.add(rawUrl);
    }
    const dataUrl = urlToDataUrl.get(rawUrl);
    if (!dataUrl) continue;

    if (node instanceof HTMLImageElement) {
      const prevSrc = node.getAttribute('src') || '';
      if (prevSrc !== dataUrl) {
        restores.push(() => {
          node.setAttribute('src', prevSrc);
        });
        node.setAttribute('src', dataUrl);
      }
      try {
        await ensureImageDecoded(node);
      } catch {
        throw new Error(sigErrorMsg);
      }
    } else if (node.parentNode) {
      // Placeholder div (loading spinner or retry UI): swap temporarily with decoded <img>
      const tempImg = document.createElement('img');
      tempImg.setAttribute('src', dataUrl);
      tempImg.setAttribute('alt', 'Signature');
      tempImg.setAttribute('referrerpolicy', 'no-referrer');
      tempImg.className = 'max-h-full max-w-full object-contain';
      const parent = node.parentNode;
      parent.insertBefore(tempImg, node);
      parent.removeChild(node);
      restores.push(() => {
        if (tempImg.parentNode === parent) {
          parent.insertBefore(node, tempImg);
          parent.removeChild(tempImg);
        }
      });
      try {
        await ensureImageDecoded(tempImg);
      } catch {
        throw new Error(sigErrorMsg);
      }
    }
  }

  // Also ensure every direct data:/inline <img> (e.g. freshly drawn signature) is decoded
  for (const img of inlineImgNodes) {
    const src = img.getAttribute('src') || '';
    if (requiredSet.has(src)) {
      seenRequiredUrls.add(src);
    }
    if (!src) continue;
    try {
      await ensureImageDecoded(img);
    } catch {
      if (requiredSet.has(src) || img.hasAttribute('data-sig-kind')) {
        throw new Error(sigErrorMsg);
      }
    }
  }

  // Confirm every explicitly required signature URL was actually rendered inside the captured pages
  for (const reqUrl of requiredSet) {
    if (!seenRequiredUrls.has(reqUrl)) {
      throw new Error(sigErrorMsg);
    }
  }

  return () => {
    for (let i = restores.length - 1; i >= 0; i--) {
      try {
        restores[i]();
      } catch {
        // ignore restore errors on unmounted nodes
      }
    }
  };
}

/**
 * Exports all A4 contract page DOM nodes into a crisp multi-page PDF.
 * Uses the browser's native text shaping via foreignObject rendering so Arabic ligatures
 * and RTL bidirectional lines render accurately.
 */
export async function exportContractPagesToPdf(
  pageElements: HTMLElement[],
  filename: string,
  options: PdfExportOptions = {}
): Promise<void> {
  if (!pageElements.length) {
    throw new Error('No contract pages found to export.');
  }

  // Wait for Google Fonts (Cairo / Plus Jakarta Sans) to settle
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }

  const restoreImages = await prepareAndVerifyImages(pageElements, options);
  try {
    const [{ toPng }, { jsPDF }] = await Promise.all([
      import('html-to-image'),
      import('jspdf'),
    ]);
    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
      compress: true,
    });

    for (let i = 0; i < pageElements.length; i++) {
      const el = pageElements[i];
      const dataUrl = await toPng(el, {
        pixelRatio: 2,
        backgroundColor: '#FFFFFF',
        width: el.offsetWidth,
        height: el.offsetHeight,
        style: {
          margin: '0',
          transform: 'none',
          boxShadow: 'none',
          borderRadius: '0',
        },
      });

      if (i > 0) {
        pdf.addPage('a4', 'portrait');
      }
      pdf.addImage(dataUrl, 'PNG', 0, 0, 210, 297, undefined, 'FAST');
    }

    const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
    pdf.save(safeName.endsWith('.pdf') ? safeName : `${safeName}.pdf`);
  } finally {
    restoreImages();
  }
}

/**
 * Waits until the offscreen ContractDocument container commits the specified agreement ID.
 */
export async function waitForAgreementRender(
  agreementId: string,
  timeoutMs = 2500
): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const matched = document.querySelector<HTMLElement>(
      `[aria-hidden="true"] [data-agreement-id="${agreementId.replace(/"/g, '\\"')}"]`
    );
    if (matched) {
      await new Promise((resolve) =>
        window.requestAnimationFrame(() => window.requestAnimationFrame(resolve))
      );
      return;
    }
    await new Promise((resolve) => window.requestAnimationFrame(resolve));
  }
  await new Promise((resolve) =>
    window.requestAnimationFrame(() => window.requestAnimationFrame(resolve))
  );
}
