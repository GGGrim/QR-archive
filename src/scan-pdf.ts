/** Turns the pages of a PDF into images so that they can be read like photos. */
import { maxPixels } from './canvas-limit';
import { t } from './i18n';
import jbig2Url from 'pdfjs-dist/wasm/jbig2.wasm?url';
import openjpegUrl from 'pdfjs-dist/wasm/openjpeg.wasm?url';
import qcmsUrl from 'pdfjs-dist/wasm/qcms_bg.wasm?url';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

/** In the measurement, all test codes were readable at 600 dpi, but not always at 300 dpi. */
const DPI = 600;
/**
 * Enough for A4 at 600 dpi; A3 gets about 430 dpi. Do not increase: with A3 at 600 dpi
 * (278 MB), pdf.js in Chromium left out parts of the page without an error.
 */
const MAX_PIXELS = 36_000_000;
/** Chromium allows canvas sides of up to 65535 pixels, Firefox up to 32767. */
const MAX_SIDE = 32_000;

// jbig2.wasm also reads CCITT images. If a decoder is missing, the image silently stays blank.
const FILES: Record<string, string> = {
  'jbig2.wasm': jbig2Url,
  'openjpeg.wasm': openjpegUrl,
  'qcms_bg.wasm': qcmsUrl,
};

/** Gives pdf.js the bundled files, whose names get a hash during the build. */
class LocalFiles {
  async fetch({ filename }: { filename: string }): Promise<Uint8Array> {
    const url = FILES[filename];
    if (!url) throw new Error(t('{name} is not included in the app.', { name: filename }));
    const response = await fetch(url);
    if (!response.ok) throw new Error(t('{name} could not be loaded.', { name: filename }));
    return new Uint8Array(await response.arrayBuffer());
  }
}

export function isPdf(file: { name: string; type: string }): boolean {
  return file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
}

/** Scale relative to the page size in points (1/72 inch). */
export function pageScale(widthPt: number, heightPt: number, dpi = DPI, pixels = MAX_PIXELS): number {
  return Math.min(dpi / 72, Math.sqrt(Math.min(pixels, MAX_PIXELS) / (widthPt * heightPt)), MAX_SIDE / Math.max(widthPt, heightPt));
}

export interface PdfPage {
  number: number;
  count: number;
  dpi: number;
  /** The receiver has to release the image with close(). */
  bitmap: ImageBitmap;
}

/** Yields the pages one at a time because an A4 page takes up about 140 MB of memory. */
export async function* pdfPages(file: Blob, dpi = DPI): AsyncGenerator<PdfPage> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    BinaryDataFactory: LocalFiles,
    useWorkerFetch: false,
  });
  const canvas = document.createElement('canvas');
  try {
    const doc = await task.promise;
    for (let number = 1; number <= doc.numPages; number++) {
      const page = await doc.getPage(number);
      const size = page.getViewport({ scale: 1 });
      const scale = pageScale(size.width, size.height, dpi, maxPixels());
      const viewport = page.getViewport({ scale });
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      // "print" does not depend on the refresh rate, so it keeps running in a background tab.
      await page.render({ canvas, viewport, intent: 'print' }).promise;
      page.cleanup();
      yield { number, count: doc.numPages, dpi: scale * 72, bitmap: await createImageBitmap(canvas) };
    }
  } finally {
    canvas.width = canvas.height = 0;
    await task.destroy();
  }
}

export function pdfError(e: unknown): string {
  const name = e instanceof Error ? e.name : '';
  if (name === 'PasswordException') return t('password protected');
  if (name === 'InvalidPDFException') return t('not a valid PDF');
  return e instanceof Error ? e.message : String(e);
}
