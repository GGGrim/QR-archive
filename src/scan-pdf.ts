/** Wandelt die Seiten eines PDFs in Bilder um, damit sie sich wie Fotos auswerten lassen. */
import { maxPixels } from './canvas-limit';
import { t } from './i18n';
import jbig2Url from 'pdfjs-dist/wasm/jbig2.wasm?url';
import openjpegUrl from 'pdfjs-dist/wasm/openjpeg.wasm?url';
import qcmsUrl from 'pdfjs-dist/wasm/qcms_bg.wasm?url';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

/** Bei 600 dpi waren in der Messung alle Testcodes lesbar, bei 300 dpi nicht immer. */
const DPI = 600;
/**
 * Reicht für A4 mit 600 dpi, A3 bekommt rund 430 dpi. Nicht erhöhen: Bei A3 mit 600 dpi
 * (278 MB) ließ pdf.js in Chromium Teile der Seite ohne Fehlermeldung weg.
 */
const MAX_PIXELS = 36_000_000;
/** Größte Kantenlänge, die Chromium für ein Canvas erlaubt, ist 65535; Firefox erlaubt 32767. */
const MAX_SIDE = 32_000;

// jbig2.wasm liest auch CCITT-Bilder. Fehlt ein Decoder, bleibt das Bild stillschweigend leer.
const FILES: Record<string, string> = {
  'jbig2.wasm': jbig2Url,
  'openjpeg.wasm': openjpegUrl,
  'qcms_bg.wasm': qcmsUrl,
};

/** Gibt pdf.js die mitgelieferten Dateien, deren Namen beim Bauen einen Hash bekommen. */
class LocalFiles {
  async fetch({ filename }: { filename: string }): Promise<Uint8Array> {
    const url = FILES[filename];
    if (!url) throw new Error(t(`${filename} liegt der App nicht bei.`, `${filename} is not included in the app.`));
    const response = await fetch(url);
    if (!response.ok) throw new Error(t(`${filename} konnte nicht geladen werden.`, `${filename} could not be loaded.`));
    return new Uint8Array(await response.arrayBuffer());
  }
}

export function isPdf(file: { name: string; type: string }): boolean {
  return file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
}

/** Vergrößerung gegenüber der Seitengröße in Punkt (1/72 Zoll). */
export function pageScale(widthPt: number, heightPt: number, dpi = DPI, pixels = MAX_PIXELS): number {
  return Math.min(dpi / 72, Math.sqrt(Math.min(pixels, MAX_PIXELS) / (widthPt * heightPt)), MAX_SIDE / Math.max(widthPt, heightPt));
}

export interface PdfPage {
  number: number;
  count: number;
  dpi: number;
  /** Der Empfänger muss das Bild mit close() freigeben. */
  bitmap: ImageBitmap;
}

/** Liefert die Seiten einzeln, weil eine A4-Seite rund 140 MB Speicher belegt. */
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
      // "print" hängt nicht an der Bildwiederholung und läuft so auch im Hintergrund-Tab weiter.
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
  if (name === 'PasswordException') return t('mit Passwort geschützt', 'password protected');
  if (name === 'InvalidPDFException') return t('kein gültiges PDF', 'not a valid PDF');
  return e instanceof Error ? e.message : String(e);
}
