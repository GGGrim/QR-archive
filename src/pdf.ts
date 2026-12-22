import { PDFDocument, concatTransformationMatrix, drawObject, popGraphicsState, pushGraphicsState } from 'pdf-lib';
import { encodeTestCode, packBits } from './encode';
import { decimal, language, t, type Language } from './i18n';
import { PAGE, layoutPlan, type TestPlan } from './layout';
import { embedPrintFonts, type PrintFontData } from './print-font';
import { QUIET_ZONE, byteCapacity } from './qr-spec';

const PT = 72 / 25.4;
/** Länge der gedruckten Kontrolllinie in mm. */
export const RULER_MM = 100;

export function formatMm(um: number, lang: Language = language()): string {
  return decimal(um / 1000, 2, lang);
}

export async function createTestPdf(
  plan: TestPlan,
  fontData: PrintFontData,
  onProgress?: (done: number, total: number) => void,
): Promise<Uint8Array<ArrayBuffer>> {
  const { pages } = layoutPlan(plan);
  const total = pages.reduce((n, p) => n + p.length, 0);
  if (total === 0) throw new Error(t('Keine Kombination passt auf eine A4-Seite.', 'No combination fits on an A4 page.'));

  const doc = await PDFDocument.create();
  doc.setTitle(t('QR-Testseiten', 'QR test pages'));
  doc.setLanguage(language());
  const { regular: font } = await embedPrintFonts(doc, fontData);
  let done = 0;

  for (const [pageIndex, codes] of pages.entries()) {
    const page = doc.addPage([PAGE.width * PT, PAGE.height * PT]);
    const text = (s: string, x: number, y: number, size: number) =>
      page.drawText(s, { x: x * PT, y: (PAGE.height - y) * PT, size, font });

    text(`${t('QR-Testseite', 'QR test page')} ${pageIndex + 1}/${pages.length}`, PAGE.margin, PAGE.margin + 4, 11);
    text(t('In tatsächlicher Größe (100 %) drucken.', 'Print at actual size (100%).'), PAGE.margin, PAGE.margin + 8.5, 7.5);
    const rulerX = PAGE.width - PAGE.margin - RULER_MM;
    const rulerY = PAGE.margin + 6;
    const line = (x1: number, y1: number, x2: number, y2: number) =>
      page.drawLine({
        start: { x: x1 * PT, y: (PAGE.height - y1) * PT },
        end: { x: x2 * PT, y: (PAGE.height - y2) * PT },
        thickness: 0.6,
      });
    line(rulerX, rulerY, rulerX + RULER_MM, rulerY);
    for (let mm = 0; mm <= RULER_MM; mm += 10) line(rulerX + mm, rulerY - 1.5, rulerX + mm, rulerY);
    text(t(`Kontrolle: Diese Linie muss ${RULER_MM} mm lang sein.`, `Check: this line must be ${RULER_MM} mm long.`), rulerX, rulerY + 3.5, 7);

    for (const { code, x, y, size } of codes) {
      const matrix = await encodeTestCode(code);
      // Als 1-Bit-Maske statt Rechtecken: keine Fugen zwischen den Modulen.
      const image = doc.context.register(
        doc.context.flateStream(packBits(matrix), {
          Type: 'XObject',
          Subtype: 'Image',
          Width: matrix.size,
          Height: matrix.size,
          ImageMask: true,
          BitsPerComponent: 1,
          Decode: [1, 0],
          Interpolate: false,
        }),
      );
      const name = page.node.newXObject('QR', image);
      const quiet = (QUIET_ZONE * code.moduleUm) / 1000;
      const side = (size - 2 * quiet) * PT;
      page.pushOperators(
        pushGraphicsState(),
        concatTransformationMatrix(side, 0, 0, side, (x + quiet) * PT, (PAGE.height - y - size + quiet) * PT),
        drawObject(name),
        popGraphicsState(),
      );
      const copy = code.copies > 1 ? ` #${code.copy + 1}` : '';
      const full = `V${code.version}-${code.ec}  ${formatMm(code.moduleUm)} mm  ${byteCapacity(code.version, code.ec)} B${copy}`;
      const short = `V${code.version} ${formatMm(code.moduleUm)}${copy}`;
      const room = (size - 2 * quiet) * PT;
      text(font.widthOfTextAtSize(full, 6) <= room ? full : short, x + quiet, y + size + 1.5, 6);
      onProgress?.(++done, total);
    }
  }
  return new Uint8Array(await doc.save());
}
