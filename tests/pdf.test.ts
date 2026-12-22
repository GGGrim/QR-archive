import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, expect, it } from 'vitest';
import { detect } from '../src/decode';
import type { TestPlan } from '../src/layout';
import { createTestPdf } from '../src/pdf';
import { useLocalWasm } from './zxing';

beforeAll(useLocalWasm);

const font = (name: string) => new Uint8Array(readFileSync(`src/fonts/IBMPlexMono-${name}.ttf`)).buffer;
const fonts = { regular: font('Regular'), bold: font('Bold') };

const hasPoppler = (() => {
  try {
    execFileSync('pdftoppm', ['-v'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

/** Rendert das PDF wie ein Drucker und liest alle Codes zurück. */
it.skipIf(!hasPoppler)('jeder Code im PDF ist lesbar und hat die richtige Größe', async () => {
  const plan: TestPlan = { versions: [10, 20, 40], modulesUm: [300, 500], ec: 'M', copies: 1 };
  const dpi = 300;
  const dir = mkdtempSync(join(tmpdir(), 'qr-test-'));
  try {
    writeFileSync(join(dir, 'a.pdf'), await createTestPdf(plan, fonts));
    execFileSync('pdftoppm', ['-r', String(dpi), '-gray', join(dir, 'a.pdf'), join(dir, 'p')]);
    const pages = readdirSync(dir).filter((f) => f.endsWith('.pgm'));
    const found = new Set<string>();
    for (const file of pages) {
      const raw = readFileSync(join(dir, file));
      const head = /^P5\s(\d+)\s(\d+)\s255\s/.exec(raw.subarray(0, 40).toString('latin1'))!;
      const [width, height] = [Number(head[1]), Number(head[2])];
      const data = new Uint8ClampedArray(width * height * 4).fill(255);
      raw.subarray(head[0].length).forEach((v, i) => data.fill(v, i * 4, i * 4 + 3));
      for (const d of await detect({ data, width, height, colorSpace: 'srgb' } as ImageData, true)) {
        expect(d.kind).toBe('ok');
        found.add(`${d.code!.version}/${d.code!.moduleUm}`);
        const expected = ((d.code!.moduleUm / 1000) * dpi) / 25.4;
        expect(Math.abs(d.pxPerModule! / expected - 1)).toBeLessThan(0.03);
      }
    }
    expect(found.size).toBe(6);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
