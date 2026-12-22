import { beforeAll, describe, expect, it } from 'vitest';
import { writeBarcode } from 'zxing-wasm/writer';
import { detect } from '../src/decode';
import { encodeTestCode, type Matrix } from '../src/encode';
import { PAGE, bytesPerPage, layoutPlan, type TestPlan } from '../src/layout';
import { crc32, decodePayload, encodePayload, type TestCode } from '../src/payload';
import { EC_LEVELS, byteCapacity } from '../src/qr-spec';
import { Results } from '../src/results';
import { useLocalWasm } from './zxing';

beforeAll(useLocalWasm);

const sample: TestCode = { version: 20, ec: 'M', moduleUm: 500, copy: 2, copies: 3 };
const plan: TestPlan = { versions: [10, 20, 40], modulesUm: [300, 500, 1000], ec: 'M', copies: 2 };

function render(m: Matrix, scale: number): ImageData {
  const quiet = 4;
  const width = (m.size + 2 * quiet) * scale;
  const data = new Uint8ClampedArray(width * width * 4).fill(255);
  for (let y = 0; y < m.size * scale; y++) {
    for (let x = 0; x < m.size * scale; x++) {
      if (m.data[Math.floor(y / scale) * m.size + Math.floor(x / scale)]) {
        data.fill(0, ((y + quiet * scale) * width + x + quiet * scale) * 4, ((y + quiet * scale) * width + x + quiet * scale) * 4 + 3);
      }
    }
  }
  return { data, width, height: width, colorSpace: 'srgb' } as ImageData;
}

describe('Kapazität', () => {
  it('stimmt mit bekannten Werten der Norm überein', () => {
    expect(byteCapacity(1, 'L')).toBe(17);
    expect(byteCapacity(10, 'M')).toBe(213);
    expect(byteCapacity(20, 'M')).toBe(666);
    expect(byteCapacity(40, 'L')).toBe(2953);
    expect(byteCapacity(40, 'H')).toBe(1273);
  });

  it('ist für Version 10 bis 40 genau die Grenze des Encoders', async () => {
    for (let version = 10; version <= 40; version++) {
      for (const ec of EC_LEVELS) {
        const n = byteCapacity(version, ec);
        const options = { format: 'QRCode', options: `eci=-1,version=${version},ecLevel=${ec}` } as const;
        const bytes = new Uint8Array(n + 1).fill(0xff);
        expect((await writeBarcode(bytes.subarray(0, n), options)).error, `V${version}-${ec}`).toBe('');
        expect((await writeBarcode(bytes, options)).error, `V${version}-${ec} +1`).not.toBe('');
      }
    }
  });
});

describe('Testinhalt', () => {
  it('berechnet CRC-32 richtig', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });
  it('übersteht Hin- und Rückweg', () => {
    expect(decodePayload(encodePayload(sample))).toEqual(sample);
  });
  it('erkennt jede Art von Beschädigung', () => {
    const data = encodePayload(sample);
    for (const i of [0, 5, 9, 300, data.length - 1]) {
      const broken = data.slice();
      broken[i]! ^= 1;
      expect(decodePayload(broken)).toBeNull();
    }
    expect(decodePayload(data.subarray(0, -1))).toBeNull();
    expect(decodePayload(new Uint8Array())).toBeNull();
  });
});

describe('QR-Code schreiben und lesen', () => {
  for (const version of [10, 20, 30, 40]) {
    it(`Version ${version}`, async () => {
      const code = { ...sample, version };
      const found = await detect(render(await encodeTestCode(code), 4), true);
      expect(found).toHaveLength(1);
      expect(found[0]).toMatchObject({ kind: 'ok', code });
      expect(found[0]!.pxPerModule).toBeCloseTo(4, 0);
    });
  }
  it('meldet fremde QR-Codes als fremd', async () => {
    const r = await writeBarcode('hallo', { format: 'QRCode', scale: 1, addQuietZones: false });
    const matrix = { size: r.symbol.width, data: Uint8Array.from(r.symbol.data, (v) => (v ? 0 : 1)) };
    expect((await detect(render(matrix, 4), true))[0]).toMatchObject({ kind: 'foreign', code: null });
  });
});

describe('Anordnung', () => {
  it('bleibt im Druckbereich, ohne Überlappung und ohne Verlust', () => {
    const { pages, tooLarge } = layoutPlan(plan);
    expect(pages.flat()).toHaveLength(18);
    expect(tooLarge).toHaveLength(0);
    for (const page of pages) {
      for (const [i, a] of page.entries()) {
        expect(a.x + a.size).toBeLessThanOrEqual(PAGE.width - PAGE.margin + 1e-9);
        expect(a.y + a.size + PAGE.label).toBeLessThanOrEqual(PAGE.height - PAGE.margin + 1e-9);
        for (const b of page.slice(i + 1)) {
          const apart =
            a.x + a.size <= b.x + 1e-9 ||
            b.x + b.size <= a.x + 1e-9 ||
            a.y + a.size + PAGE.label <= b.y + 1e-9 ||
            b.y + b.size + PAGE.label <= a.y + 1e-9;
          expect(apart).toBe(true);
        }
      }
    }
  });
  it('meldet zu große Codes', () => {
    const { pages, tooLarge } = layoutPlan({ ...plan, versions: [40], modulesUm: [1100], copies: 1 });
    expect(pages).toHaveLength(0);
    expect(tooLarge).toHaveLength(1);
    expect(bytesPerPage(40, 1100, 'M')).toBe(0);
  });
});

describe('Ergebnisliste', () => {
  it('zählt doppelte Codes nur als Treffer und merkt sich das Minimum', () => {
    const results = new Results();
    results.reset(plan);
    expect(results.list()).toHaveLength(9);
    results.add({ ...sample, copy: 0, copies: 2 }, 4);
    results.add({ ...sample, copy: 0, copies: 2 }, 3);
    const row = results.list().find((r) => r.version === 20 && r.moduleUm === 500)!;
    expect(row).toMatchObject({ hits: 2, minPx: 3, copies: 2 });
    expect(row.read.size).toBe(1);
    expect(results.toCsv('Cam "x"')).toContain('20;M;0,50;666;');
  });
});
