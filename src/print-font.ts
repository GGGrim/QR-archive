/** IBM Plex Mono for all printed pages. Bundled locally and embedded in the PDF. */
import fontkit from '@pdf-lib/fontkit';
import type { PDFDocument, PDFFont } from 'pdf-lib';
import { t } from './i18n';
import boldUrl from './fonts/IBMPlexMono-Bold.ttf?url';
import regularUrl from './fonts/IBMPlexMono-Regular.ttf?url';

export interface PrintFontData {
  regular: ArrayBuffer;
  bold: ArrayBuffer;
}
export interface PrintFonts {
  regular: PDFFont;
  bold: PDFFont;
}

let loaded: Promise<PrintFontData> | undefined;

export function loadPrintFonts(): Promise<PrintFontData> {
  const load = async (url: string) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(t('The print font could not be loaded.'));
    return response.arrayBuffer();
  };
  loaded ??= Promise.all([load(regularUrl), load(boldUrl)]).then(([regular, bold]) => ({ regular, bold }));
  loaded.catch(() => (loaded = undefined));
  return loaded;
}

export async function embedPrintFonts(doc: PDFDocument, data: PrintFontData): Promise<PrintFonts> {
  doc.registerFontkit(fontkit);
  // Without ligatures, so that copied commands and test values are correct character by character.
  const options = { subset: true, features: { liga: false, calt: false, dlig: false } };
  return { regular: await doc.embedFont(data.regular, options), bold: await doc.embedFont(data.bold, options) };
}
