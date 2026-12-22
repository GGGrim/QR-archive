/** IBM Plex Mono für alle gedruckten Seiten. Liegt lokal bei und wird ins PDF eingebettet. */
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
    if (!response.ok) throw new Error(t('Die Druckschrift konnte nicht geladen werden.', 'The print font could not be loaded.'));
    return response.arrayBuffer();
  };
  loaded ??= Promise.all([load(regularUrl), load(boldUrl)]).then(([regular, bold]) => ({ regular, bold }));
  loaded.catch(() => (loaded = undefined));
  return loaded;
}

export async function embedPrintFonts(doc: PDFDocument, data: PrintFontData): Promise<PrintFonts> {
  doc.registerFontkit(fontkit);
  // Ohne Ligaturen, damit kopierte Befehle und Prüfwerte Zeichen für Zeichen stimmen.
  const options = { subset: true, features: { liga: false, calt: false, dlig: false } };
  return { regular: await doc.embedFont(data.regular, options), bold: await doc.embedFont(data.bold, options) };
}
