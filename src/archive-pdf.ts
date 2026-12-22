/** Seiten eines Papier-Backups als PDF. Alle Maße in mm, Ursprung oben links. */
import {
  PDFDocument, concatTransformationMatrix, drawObject, popGraphicsState, pushGraphicsState, rgb,
  type PDFFont, type PDFPage,
} from 'pdf-lib';
import { CRC_CHARS, LABEL_CHARS, blockSize, formatName, type Archive, type QrType } from './archive';
import { coverBlocks } from './cover';
import { encodeText, packBits } from './encode';
import { formatMm } from './pdf';
import { embedPrintFonts, type PrintFontData, type PrintFonts } from './print-font';
import { locale, pick, type Language } from './i18n';
import { QUIET_ZONE, modulesPerSide } from './qr-spec';

const PT = 72 / 25.4;
/**
 * Seitenrand. ISO 838 locht 9 bis 15 mm vom Rand; beide Seiten bleiben frei, damit auch
 * doppelseitig gedruckte Bögen passen.
 */
const MARGIN = 20;
const HEADER = 39;
/** Abstand der ersten Codereihe zum Kopf. */
const HEADER_GAP = 4.6;
export const DEFAULT_MODULE_UM = 400;
const BLACK = rgb(0, 0, 0);
const GREY = rgb(0.35, 0.35, 0.35);

// A3 lässt auch oben Platz: Auf A4 gefaltet wird der Bogen an der Oberkante gelocht.
export const PAPER = {
  A4: { width: 210, height: 297, extraRowGap: 0, top: 10, footer: 9 },
  A3: { width: 297, height: 420, extraRowGap: 2, top: 20, footer: 18 },
} as const;
export type PaperName = keyof typeof PAPER;

export interface PageOptions {
  paper: PaperName;
  cover: boolean;
  date: Date;
  language: Language;
  moduleUm: number;
  /** Nur diese Seite erzeugen, für die Vorschau; ab 1. */
  onlyPage?: number;
}

export interface Grid {
  cols: number;
  rows: number;
  /** Kantenlänge eines Codes ohne weißen Rand. */
  side: number;
  stepX: number;
  stepY: number;
  /** Grundlinie der Beschriftung unter der Oberkante des Codes. */
  labelY: number;
}

/** Verteilt die Codes auf die Seite; jeder behält ringsum den vorgeschriebenen weißen Rand. */
export function grid(paperName: PaperName, version: number, moduleUm: number): Grid {
  const paper = PAPER[paperName];
  const quiet = (QUIET_ZONE * moduleUm) / 1000;
  const side = (modulesPerSide(version) * moduleUm) / 1000;
  const width = paper.width - 2 * MARGIN;
  const gap = Math.max(3, quiet);
  const cols = Math.floor((width + gap) / (side + gap));
  const labelY = side + Math.max(3.6, quiet + 2);
  const minStep = labelY + 3.6;
  // Unter der letzten Reihe braucht nur die Beschriftung Platz.
  const height = paper.height - paper.footer - 3.5 - (paper.top + HEADER + HEADER_GAP);
  const rows = Math.floor((height - labelY - 1) / minStep) + 1;
  if (cols < 1 || height < labelY + 1) throw new RangeError('Der Code passt nicht auf die Seite.');
  return {
    cols,
    rows,
    side,
    labelY,
    stepX: cols > 1 ? (width - side) / (cols - 1) : 0,
    stepY: rows > 1 ? Math.min(minStep + paper.extraRowGap, (height - labelY - 1) / (rows - 1)) : 0,
  };
}

export function pageCount(a: Archive, options: Pick<PageOptions, 'paper' | 'cover' | 'moduleUm'>): number {
  const { cols, rows } = grid(options.paper, a.qr.version, options.moduleUm);
  return Math.ceil(a.codes.length / (cols * rows)) + (options.cover ? 1 : 0);
}

/** Was eine volle Seite fasst, in Bytes; Reparaturcodes zählen nicht als Daten. */
export function pageCapacity(paper: PaperName, qr: QrType, moduleUm: number, repairPercent: number) {
  const { cols, rows } = grid(paper, qr.version, moduleUm);
  const codes = cols * rows;
  const perCode = blockSize(qr);
  return { codes, perCode, data: (codes * perCode * 100) / (100 + repairPercent) };
}

/** IBM Plex Mono kennt lateinische und kyrillische Zeichen, andere werden zu "?". */
function printable(text: string, font: PDFFont): string {
  const known = new Set(font.getCharacterSet());
  return [...text].map((c) => (known.has(c.codePointAt(0)!) ? c : '?')).join('');
}

/** Kürzt in der Mitte, damit Anfang und Dateiendung sichtbar bleiben. */
function fit(text: string, font: PDFFont, size: number, widthMm: number): string {
  const fits = (s: string) => font.widthOfTextAtSize(s, size) <= widthMm * PT;
  if (fits(text)) return text;
  for (let keep = text.length - 1; keep > 2; keep--) {
    const s = `${text.slice(0, Math.ceil(keep * 0.6)).trimEnd()}...${text.slice(-Math.floor(keep * 0.4))}`;
    if (fits(s)) return s;
  }
  return '...';
}

/** Bricht an Leerzeichen um, überlange Wörter auch mittendrin. */
function wrap(text: string, font: PDFFont, size: number, widthMm: number): string[] {
  const fits = (s: string) => font.widthOfTextAtSize(s, size) <= widthMm * PT;
  const lines: string[] = [];
  let line = '';
  for (let word of text.split(' ')) {
    if (fits(line ? `${line} ${word}` : word)) {
      line = line ? `${line} ${word}` : word;
      continue;
    }
    if (line) lines.push(line);
    while (!fits(word)) {
      let n = word.length - 1;
      while (n > 1 && !fits(word.slice(0, n))) n--;
      lines.push(word.slice(0, n));
      word = word.slice(n);
    }
    line = word;
  }
  if (line) lines.push(line);
  return lines;
}

class Sheet {
  constructor(
    readonly page: PDFPage,
    readonly fonts: PrintFonts,
    readonly paper: (typeof PAPER)[PaperName],
    readonly language: Language,
  ) {}
  get width(): number {
    return this.paper.width;
  }
  get height(): number {
    return this.paper.height;
  }
  get top(): number {
    return this.paper.top;
  }
  t(de: string, en: string): string {
    return pick(this.language, de, en);
  }
  text(s: string, x: number, y: number, size: number, font = this.fonts.regular, color = BLACK): void {
    this.page.drawText(s, { x: x * PT, y: (this.height - y) * PT, size, font, color });
  }
  line(x1: number, y1: number, x2: number, y2: number): void {
    this.page.drawLine({
      start: { x: x1 * PT, y: (this.height - y1) * PT },
      end: { x: x2 * PT, y: (this.height - y2) * PT },
      thickness: 0.2 * PT,
    });
  }
  box(x: number, y: number, w: number, h: number, stroke: number, fill = false): void {
    this.page.drawRectangle({
      x: x * PT,
      y: (this.height - y - h) * PT,
      width: w * PT,
      height: h * PT,
      ...(fill ? { color: BLACK } : { borderColor: BLACK, borderWidth: stroke * PT }),
    });
  }
}

function drawFrame(s: Sheet, a: Archive, { date, moduleUm }: PageOptions, page: number, pages: number, codes: string): void {
  const { regular, bold } = s.fonts;
  const inner = s.width - 2 * MARGIN;
  const right = s.width - MARGIN;
  const pageBox = 30;
  const { top } = s;
  const [y1, y2, y3] = [top + 14, top + 24, top + 30.5];

  // Nur umrandet, eine schwarze Fläche würde auf jeder Seite Toner kosten.
  s.box(right - pageBox, top, pageBox, 14, 0.4);
  const centered = (t: string, y: number, size: number, font: PDFFont, color = BLACK) =>
    s.text(t, right - pageBox / 2 - font.widthOfTextAtSize(t, size) / PT / 2, y, size, font, color);
  centered(s.t('SEITE', 'PAGE'), top + 4.4, 6.5, regular, GREY);
  const pageText = `${page} ${s.t('von', 'of')} ${pages}`;
  centered(pageText, top + 10.8, pageText.length > 9 ? 11 : 14, bold);

  s.text(s.t('PAPIER-BACKUP  ·  BITTE AUFBEWAHREN', 'PAPER BACKUP  ·  PLEASE KEEP'), MARGIN + 3, top + 4.4, 6.5, regular, GREY);
  s.text(fit(printable(a.name, bold), bold, 15, inner - pageBox - 6), MARGIN + 3, top + 10.8, 15, bold);

  const cells = [
    [s.t('Dateigröße', 'File size'), `${a.size.toLocaleString(locale(s.language))} ${s.t('Bytes', 'bytes')}`],
    [
      s.t('Gesichert am', 'Backed up on'),
      // Englisch mit ausgeschriebenem Monat, sonst ist die Reihenfolge von Tag und Monat unklar.
      date.toLocaleDateString(locale(s.language), { day: '2-digit', month: s.language === 'en' ? 'long' : '2-digit', year: 'numeric' }),
    ],
    [s.t('Codes auf dieser Seite', 'Codes on this page'), codes],
    [s.t('Backup-ID', 'Backup ID'), a.id],
  ];
  cells.forEach(([name, value], i) => {
    const x = MARGIN + (inner / 4) * i;
    if (i) s.line(x, y1, x, y2);
    s.text(name!, x + 3, y1 + 3.6, 6.5, regular, GREY);
    s.text(value!, x + 3, y1 + 7.9, 9, bold);
  });

  s.text('SHA-256', MARGIN + 3, y2 + 4.2, 6.5, regular, GREY);
  s.text(a.sha256, MARGIN + 16, y2 + 4.3, 9);
  const restore = s.t('Wiederherstellen:', 'Restore:');
  const restoreX = MARGIN + 5 + bold.widthOfTextAtSize(restore, 7.5) / PT;
  s.text(restore, MARGIN + 3, y3 + 3.6, 7.5, bold);
  s.text(
    s.t('Alle Codes mit QR-archive einlesen, per Kamera, Foto oder Scan.', 'Read all codes with QR-archive, using a camera, photos or scans.'),
    restoreX,
    y3 + 3.6,
    7.5,
  );
  s.text(
    s.t('Die Reihenfolge ist egal. Fehlen einzelne Codes, helfen die Reparaturcodes.', 'The order does not matter. If a few codes are missing, the repair codes help.'),
    restoreX,
    y3 + 6.9,
    7.5,
  );
  for (const y of [y1, y2, y3]) s.line(MARGIN, y, right, y);
  s.box(MARGIN, top, inner, HEADER, 0.4);

  // Notanleitung, falls das Deckblatt verloren geht.
  const format = formatName(a.blockSize);
  const range = `${LABEL_CHARS + 1}-${a.codes[0]!.length - CRC_CHARS}`;
  s.text(
    s.t(
      `QR-archive ${format}: Zeichen ${range} der Datencodes = Base32 (RFC 4648), zusammen gzip (RFC 1952)`,
      `QR-archive ${format}: characters ${range} of the data codes = Base32 (RFC 4648), joined gzip (RFC 1952)`,
    ) + ` · QR ${a.qr.version}-${a.qr.ec}, ${formatMm(moduleUm, s.language)} mm`,
    MARGIN,
    s.height - s.paper.footer,
    6.5,
    regular,
    GREY,
  );
}

function drawCover(s: Sheet, a: Archive): void {
  const scale = s.width / 210; // Auf A3 im selben Umbruch, nur größer
  const width = s.width - 2 * MARGIN;
  const top = s.top + HEADER + 4;
  const bottom = s.height - s.paper.footer - 5;
  const blocks = coverBlocks(a, s.language);
  for (let size = 9 * scale; ; size -= 0.25) {
    const lineHeight = (size * 1.28) / PT;
    const lines: { text: string; font: PDFFont; size: number; x: number; y: number }[] = [];
    const bars: { from: number; to: number }[] = [];
    let y = top;
    for (const { kind, text } of blocks) {
      const font = kind === 'heading' ? s.fonts.bold : s.fonts.regular;
      // Befehle und Beispiele stehen eingerückt hinter einem Strich.
      const indent = kind === 'mono' ? 4 * scale : 0;
      const fontSize = kind === 'heading' ? size * 1.15 : size;
      y += kind === 'heading' ? lineHeight * 0.7 : lineHeight * 0.2;
      const from = y;
      for (const line of wrap(printable(text, font), font, fontSize, width - indent)) {
        y += lineHeight;
        lines.push({ text: line, font, size: fontSize, x: MARGIN + indent, y });
      }
      if (indent) bars.push({ from: from + lineHeight * 0.2, to: y + lineHeight * 0.25 });
    }
    if (y > bottom && size > 5) continue;
    for (const l of lines) s.text(l.text, l.x, l.y, l.size, l.font);
    for (const b of bars) s.box(MARGIN + scale, b.from, 0.6 * scale, b.to - b.from, 0, true);
    return;
  }
}

export async function createArchivePdf(
  a: Archive,
  options: PageOptions,
  fontData: PrintFontData,
  onProgress?: (done: number, total: number) => void,
): Promise<Uint8Array<ArrayBuffer>> {
  const paper = PAPER[options.paper];
  const { cols, rows, side, stepX, stepY, labelY: labelOffset } = grid(options.paper, a.qr.version, options.moduleUm);
  const perPage = cols * rows;
  const total = a.codes.length;
  const pages = pageCount(a, options);
  const doc = await PDFDocument.create();
  const { language } = options;
  doc.setTitle(`${pick(language, 'Papier-Backup', 'Paper backup')} ${a.name}`);
  doc.setLanguage(language);
  doc.setProducer('QR-archive');
  const fonts = await embedPrintFonts(doc, fontData);
  const addSheet = () => new Sheet(doc.addPage([paper.width * PT, paper.height * PT]), fonts, paper, language);

  let number = 0;
  const skip = () => options.onlyPage !== undefined && options.onlyPage !== number;
  if (options.cover) number++;
  if (options.cover && !skip()) {
    const s = addSheet();
    drawFrame(s, a, options, number, pages, s.t('keine (Deckblatt)', 'none (cover sheet)'));
    drawCover(s, a);
  }
  for (let start = 0; start < total; start += perPage) {
    number++;
    if (skip()) continue;
    const end = Math.min(total, start + perPage);
    const s = addSheet();
    drawFrame(s, a, options, number, pages, `${start + 1}–${end} ${s.t('von', 'of')} ${total}`);
    for (let i = start; i < end; i++) {
      const slot = i - start;
      const x = MARGIN + (slot % cols) * stepX;
      const y = paper.top + HEADER + HEADER_GAP + Math.floor(slot / cols) * stepY;
      const matrix = await encodeText(a.codes[i]!, a.qr.version, a.qr.ec);
      const image = doc.context.register(
        doc.context.flateStream(packBits(matrix), {
          Type: 'XObject', Subtype: 'Image', Width: matrix.size, Height: matrix.size,
          ImageMask: true, BitsPerComponent: 1, Decode: [1, 0], Interpolate: false,
        }),
      );
      s.page.pushOperators(
        pushGraphicsState(),
        concatTransformationMatrix(side * PT, 0, 0, side * PT, x * PT, (paper.height - y - side) * PT),
        drawObject(s.page.node.newXObject('QR', image)),
        popGraphicsState(),
      );
      const labelY = y + labelOffset;
      const isRepair = i >= a.dataCount;
      const boldWidth = (s: string) => fonts.bold.widthOfTextAtSize(s, 7) / PT;
      // Unter kleinen Codes ist nicht für alles Platz; „Rep.“ braucht mit Rahmen rund 9 mm.
      const label = [`Code ${i + 1}/${total}`, `${i + 1}/${total}`].find((s) => boldWidth(s) <= side - (isRepair ? 9 : 0)) ?? String(i + 1);
      s.text(label, x, labelY, 7, fonts.bold);
      if (isRepair) {
        const count = `${i - a.dataCount + 1}/${a.repairCount}`;
        const room = side - boldWidth(label) - 3.5;
        const widthOf = (s: string) => fonts.regular.widthOfTextAtSize(s, 6) / PT;
        // Bei großen Nummern ist neben der Codenummer nicht genug Platz.
        const t = [`${s.t('Reparatur', 'Repair')} ${count}`, `Rep. ${count}`].find((s) => widthOf(s) <= room) ?? 'Rep.';
        const size = 6;
        const w = widthOf(t);
        s.box(x + side - w - 2, labelY - 2.4, w + 2, 3.3, 0.15);
        s.text(t, x + side - w - 1, labelY, size);
      }
      onProgress?.(i + 1, total);
    }
  }
  return new Uint8Array(await doc.save());
}
