import { toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';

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
}
