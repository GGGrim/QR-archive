import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { blockSize, createArchive, parsePart, type QrType } from '../src/archive';
import { DEFAULT_MODULE_UM, PAPER, createArchivePdf, grid, pageCapacity, type PaperName } from '../src/archive-pdf';
import { detect } from '../src/decode';
import { encodeText } from '../src/encode';
import { EC_LEVELS } from '../src/qr-spec';
import type { Language } from '../src/i18n';
import { useLocalWasm } from './zxing';

beforeAll(useLocalWasm);

const font = (name: string) => new Uint8Array(readFileSync(`src/fonts/IBMPlexMono-${name}.ttf`)).buffer;
const fonts = { regular: font('Regular'), bold: font('Bold') };
const hasPoppler = spawnSync('pdftoppm', ['-v']).status === 0;
const DPI = 150;
/** Lochrand nach ISO 838 (bis 15 mm) plus 2 mm für ungenaues Lochen. */
const FREE = 17;

/** Lässt sich nicht komprimieren, füllt also wirklich alle Codes. */
function noise(n: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(n);
  for (let i = 0, x = 7; i < n; i++) {
    x = (Math.imul(x, 1103515245) + 12345) >>> 0;
    out[i] = x >>> 16;
  }
  return out;
}

async function withPdf(paper: PaperName, language: Language, check: (path: string, dir: string) => void, qr?: QrType, moduleUm = DEFAULT_MODULE_UM): Promise<void> {
  const data = new Uint8Array(23_000).map((_, i) => (Math.imul(i, 2654435761) >>> 13) ^ (i >> 3));
  const archive = await createArchive({ name: 'A file with quite a long name 2026.bin', mtime: 0, data }, 15, qr);
  const dir = mkdtempSync(join(tmpdir(), 'qr-pdf-'));
  try {
    const path = join(dir, 'a.pdf');
    writeFileSync(path, await createArchivePdf(archive, { paper, language, moduleUm, cover: true, date: new Date(2026, 8, 22) }, fonts));
    check(path, dir);
  } finally {
    rmSync(dir, { recursive: true });
  }
}

const PAPERS = Object.keys(PAPER) as PaperName[];
const VERSIONS = [10, 15, 20, 25, 30, 35, 40];
const TYPES = VERSIONS.flatMap((version) => EC_LEVELS.map((ec) => ({ version, ec })));

describe('QR-Einstellungen', () => {
  it('lässt das freigegebene Standardlayout unverändert', () => {
    expect(grid('A4', 20, 400)).toMatchObject({ cols: 4, rows: 5, stepY: expect.closeTo(46), labelY: expect.closeTo(42.4) });
    expect(grid('A3', 20, 400)).toMatchObject({ cols: 6, rows: 7, stepY: expect.closeTo(48), labelY: expect.closeTo(42.4) });
    expect(pageCapacity('A4', { version: 20, ec: 'M' }, 400, 15)).toMatchObject({ codes: 20, perCode: 575, data: 10_000 });
  });

  it('hält in jeder Kombination Rand und Abstand ein', () => {
    for (const paper of PAPERS) {
      for (const version of VERSIONS) {
        for (const moduleUm of [300, 400, 500, 600, 800]) {
          const g = grid(paper, version, moduleUm);
          const quiet = (4 * moduleUm) / 1000;
          const name = `${paper} V${version} ${moduleUm}`;
          const { width, height, top, footer } = PAPER[paper];
          expect(g.cols * g.rows, name).toBeGreaterThan(0);
          expect((g.cols - 1) * g.stepX + g.side, name).toBeLessThanOrEqual(width - 40 + 1e-9);
          if (g.cols > 1) expect(g.stepX - g.side, name).toBeGreaterThanOrEqual(quiet - 1e-9);
          // Schrift ist über der Grundlinie knapp 2 mm hoch, darunter rund 0,5 mm.
          expect(g.labelY - g.side - 2, name).toBeGreaterThanOrEqual(1.6 - 1e-9);
          if (g.rows > 1) expect(g.stepY - g.labelY, name).toBeGreaterThanOrEqual(quiet - 1e-9);
          expect(top + 43.6 + (g.rows - 1) * g.stepY + g.labelY, name).toBeLessThanOrEqual(height - footer - 4);
        }
      }
    }
  });

  it.each(TYPES)('erzeugt und liest volle Codes: V$version-$ec', async (qr) => {
    const data = noise(blockSize(qr) * 2);
    const { codes } = await createArchive({ name: 'x', mtime: 0, data }, 15, qr);
    const m = await encodeText(codes[0]!, qr.version, qr.ec);
    const [scale, quiet] = [3, 4];
    const side = (m.size + 2 * quiet) * scale;
    const rgba = new Uint8ClampedArray(side * side * 4).fill(255);
    for (let y = 0; y < m.size * scale; y++) {
      for (let x = 0; x < m.size * scale; x++) {
        if (m.data[Math.floor(y / scale) * m.size + Math.floor(x / scale)]) {
          rgba.fill(0, ((y + quiet * scale) * side + x + quiet * scale) * 4, ((y + quiet * scale) * side + x + quiet * scale) * 4 + 3);
        }
      }
    }
    const found = await detect({ data: rgba, width: side, height: side, colorSpace: 'srgb' } as ImageData, true);
    expect(found[0]?.part?.block).toEqual(parsePart(codes[0]!)!.block);
  });
});

describe.skipIf(!hasPoppler)('Archivseiten', () => {
  const cases = PAPERS.flatMap((p) => (['de', 'en'] as const).map((l) => [p, l] as const));
  const qrOf = (l: Language): QrType | undefined => (l === 'en' ? { version: 30, ec: 'Q' } : undefined);

  it.each(cases)('%s %s: der Lochrand ist auf jeder Seite leer', async (paper, language) => {
    await withPdf(paper, language, (path, dir) => {
      execFileSync('pdftoppm', ['-r', String(DPI), '-gray', path, join(dir, 'p')]);
      const files = readdirSync(dir).filter((f) => f.endsWith('.pgm'));
      expect(files.length).toBeGreaterThan(1);
      for (const file of files) {
        const raw = readFileSync(join(dir, file));
        const head = /^P5\s(\d+)\s(\d+)\s255\s/.exec(raw.subarray(0, 40).toString('latin1'))!;
        const [width, height] = [Number(head[1]), Number(head[2])];
        const px = raw.subarray(head[0].length);
        const free = Math.floor((FREE * DPI) / 25.4);
        let ink = 0;
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            const margin = x < free || x >= width - free || (paper === 'A3' && y < free);
            if (margin && px[y * width + x]! < 250) ink++;
          }
        }
        expect(ink, file).toBe(0);
      }
      // Auf Englisch zugleich mit anderen QR-Einstellungen.
    }, qrOf(language), language === 'en' ? 500 : undefined);
  });

  it.each([[10, 300], [10, 400], [15, 300]])('liest eine volle A3-Seite mit vielen kleinen Codes: V%i, %i µm', async (version, moduleUm) => {
    const qr: QrType = { version, ec: 'L' };
    const { codes } = pageCapacity('A3', qr, moduleUm, 15);
    const data = noise(blockSize(qr) * codes);
    const archive = await createArchive({ name: 'x', mtime: 0, data }, 15, qr);
    const pdf = await createArchivePdf(archive, { paper: 'A3', language: 'de', moduleUm, cover: false, date: new Date(), onlyPage: 1 }, fonts);
    // Wie in der App: A3 mit rund 430 dpi.
    const raw = execFileSync('pdftoppm', ['-r', '430', '-gray', '-'], { input: pdf, maxBuffer: 1e9 });
    const head = /^P5\s(\d+)\s(\d+)\s255\s/.exec(raw.subarray(0, 40).toString('latin1'))!;
    const [width, height] = [Number(head[1]), Number(head[2])];
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i++) rgba.fill(raw[head[0].length + i]!, i * 4, i * 4 + 3);
    const found = await detect({ data: rgba, width, height, colorSpace: 'srgb' } as ImageData, true);
    const numbers = found.filter((d) => d.part).map((d) => `${d.part!.repair}${d.part!.number}`);
    expect(new Set(numbers).size).toBe(codes);
    expect(numbers.length).toBe(codes);
  });

  it('ist auf Englisch vollständig übersetzt', async () => {
    await withPdf('A4', 'en', (path) => {
      const text = execFileSync('pdftotext', ['-layout', path, '-'], { encoding: 'utf8' });
      expect(text).toMatch(/1 of 3/);
      expect(text).toContain('Option 3: write your own reader');
      expect(text).not.toMatch(/[äöüßÄÖÜ]|\b(Seite|Datei|Daten|Reparatur|von|und|der|die|das|Zeichen)\b/);
    });
  });
});
