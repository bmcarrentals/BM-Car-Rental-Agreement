import { toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';
import { getAuthHeaders, getCustomerAuthHeaders } from './storage';

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image data'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Temporarily inlines authenticated same-origin /api/agreements/.../assets/... and
 * /api/customer/assets/... images as data URLs so html-to-image captures private Workers KV assets reliably.
 */
async function inlineProtectedImages(elements: HTMLElement[]): Promise<() => void> {
  const backups: Array<{ img: HTMLImageElement; src: string }> = [];
  const imgs: HTMLImageElement[] = [];
  for (const el of elements) {
    imgs.push(...Array.from(el.querySelectorAll('img')));
  }

  for (const img of imgs) {
    const rawSrc = img.getAttribute('src') || '';
    const isStaffAsset = rawSrc.startsWith('/api/agreements/');
    const isCustomerAsset = rawSrc.startsWith('/api/customer/assets/');
    if (!isStaffAsset && !isCustomerAsset) continue;
    try {
      const res = await fetch(rawSrc, {
        credentials: 'same-origin',
        headers: isCustomerAsset ? getCustomerAuthHeaders() : getAuthHeaders(),
      });
      if (!res.ok) continue;
      const dataUrl = await blobToDataUrl(await res.blob());
      backups.push({ img, src: rawSrc });
      img.setAttribute('src', dataUrl);
      if (!img.complete) {
        await new Promise((resolve) => {
          img.addEventListener('load', resolve, { once: true });
          img.addEventListener('error', resolve, { once: true });
        });
      }
    } catch {
      // Keep original src if inline fetch fails
    }
  }

  return () => {
    for (const item of backups) {
      item.img.setAttribute('src', item.src);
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
  filename: string
): Promise<void> {
  if (!pageElements.length) {
    throw new Error('No contract pages found to export.');
  }

  // Wait for Google Fonts (Cairo / Plus Jakarta Sans) to settle
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }

  const restoreImages = await inlineProtectedImages(pageElements);
  try {
    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
      compress: true,
    });

    for (let i = 0; i < pageElements.length; i++) {
      const el = pageElements[i];
      const dataUrl = await toPng(el, {
        cacheBust: true,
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
