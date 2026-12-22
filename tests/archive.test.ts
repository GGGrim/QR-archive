import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { Collection, base32, blockSize, createArchive, fromBase32, groupCount, parsePart, sha256, type QrType } from '../src/archive';

function noise(n: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(n);
  for (let i = 0, x = 7; i < n; i++) {
    x = (Math.imul(x, 1103515245) + 12345) >>> 0;
    out[i] = x >>> 16;
  }
  return out;
}
const make = (data: Uint8Array<ArrayBuffer>, percent = 15, qr?: QrType) =>
  createArchive({ name: 'Prüfung ☃.bin', mtime: 1_700_000_000, data }, percent, qr);
function collect(codes: string[]): Collection {
  const parts = codes.map((c) => parsePart(c)!);
  const c = new Collection(parts[0]!);
  for (const p of parts) c.add(p);
  return c;
}
function shuffle<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1, x = 99; i > 0; i--) {
    x = (Math.imul(x, 1103515245) + 12345) >>> 0;
    const j = (x >>> 8) % (i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

describe('Base32', () => {
  it('folgt RFC 4648', () => {
    expect(base32(new TextEncoder().encode('fooba'))).toBe('MZXW6YTB');
    expect(fromBase32(base32(noise(575)))).toEqual(new Uint8Array(noise(575)));
  });
});

describe('Archiv', () => {
  it.each([0, 1, 575, 20_000, 70_000])('stellt %i Bytes aus vertauschten und doppelten Codes her', async (n) => {
    const data = noise(n);
    const a = await make(data);
    expect(new Set(a.codes.map((c) => c.length))).toEqual(new Set([966]));
    const r = await collect(shuffle([...a.codes, ...a.codes])).restore();
    expect(r.name).toBe('Prüfung ☃.bin');
    expect(r.mtime).toBe(1_700_000_000);
    expect(await sha256(r.data)).toBe(await sha256(data));
  });

  it.each([{ version: 10, ec: 'H' }, { version: 20, ec: 'L' }, { version: 40, ec: 'L' }] as QrType[])('nutzt QRA2 für andere Codes: V$version-$ec', async (qr) => {
    const data = noise(20_000);
    const a = await make(data, 30, qr);
    expect(a.codes.every((c) => c.startsWith('QRA2 ') && c.length === 46 + (blockSize(qr) / 5) * 8)).toBe(true);
    // Zusammenhängender Verlust verteilt sich gleichmäßig auf die Gruppen.
    const lost = a.repairCount - groupCount(a.dataCount, a.repairCount);
    const r = await collect(shuffle(a.codes.slice(lost))).restore();
    expect(r.sha256).toBe(a.sha256);
    // Gleiche Datei in zwei Fassungen: Die Codes dürfen sich nicht vermischen.
    const other = await make(data, 30);
    expect(other.id).toBe(a.id);
    expect(Collection.key(parsePart(other.codes[0]!)!)).not.toBe(Collection.key(parsePart(a.codes[0]!)!));
  });

  it('bleibt mit den Standardwerten bei QRA1', async () => {
    const a = await make(noise(3000));
    expect(a.blockSize).toBe(575);
    expect(a.codes.every((c) => c.startsWith('QRA1 '))).toBe(true);
    expect(parsePart(a.codes[0]!.replace('QRA1', 'QRA2'))).toBeNull();
  });

  it('gleicht so viele beliebige Verluste aus, wie es Reparaturcodes gibt', async () => {
    const a = await make(noise(20_000), 30);
    expect(groupCount(a.dataCount, a.repairCount)).toBe(1);
    const rest = shuffle(a.codes).slice(a.repairCount);
    expect(collect(rest).needed).toBe(0);
    expect((await collect(rest).restore()).sha256).toBe(a.sha256);
    const tooFew = collect(rest.slice(1));
    expect(tooFew.needed).toBe(1);
    await expect(tooFew.restore()).rejects.toThrow('fehlen');
  });

  it('übersteht bei großen Dateien eine verlorene A3-Seite', async () => {
    const a = await make(noise(400_000));
    expect(groupCount(a.dataCount, a.repairCount)).toBeGreaterThan(3);
    for (const start of [0, 300, a.codes.length - 42]) {
      const rest = a.codes.filter((_, i) => i < start || i >= start + 42);
      expect((await collect(rest).restore()).sha256).toBe(a.sha256);
    }
  });

  it('komprimiert nur, wenn es sich lohnt', async () => {
    expect((await make(new Uint8Array(50_000))).dataCount).toBe(1);
    expect((await make(noise(50_000))).streamLength).toBeLessThan(50_200);
  });

  it('erkennt beschädigte und fremde Codes', async () => {
    const code = (await make(noise(100))).codes[0]!;
    expect(parsePart(code)).not.toBeNull();
    expect(parsePart(code.replace(/.(.{20})$/, (_, end) => (code.at(-21) === 'A' ? 'B' : 'A') + end))).toBeNull();
    expect(parsePart('QRA1 kaputt')).toBeNull();
    expect(parsePart(code + ' ')).toBeNull();
  });

  it('ergibt für dieselbe Datei dieselbe Backup-ID', async () => {
    expect((await make(noise(999))).id).toBe((await make(noise(999))).id);
  });
});

describe('ohne QR-archive', () => {
  it('genügen Zerschneiden, Base32 und gzip', async () => {
    const data = noise(5000);
    const a = await make(data);
    const text = shuffle(a.codes).sort().filter((c) => c[14] === 'D').map((c) => c.slice(38, 958)).join('');
    const stream = fromBase32(text)!.slice(0, Number(a.codes[0]!.slice(30, 37)));
    expect(new Uint8Array(gunzipSync(stream))).toEqual(new Uint8Array(data));
  });

  const hasPython = spawnSync('python3', ['-V']).status === 0;
  it.skipIf(!hasPython).each([{ version: 20, ec: 'M' }, { version: 30, ec: 'Q' }] as QrType[])('stellt das unabhängige Python-Programm die Datei auch mit Verlusten her: V$version-$ec', async (qr) => {
    const dir = mkdtempSync(join(tmpdir(), 'qr-archive-'));
    try {
      const data = noise(120_000);
      const a = await make(data, 15, qr);
      const lost = Math.floor(a.repairCount * 0.8);
      const input = shuffle(a.codes.filter((_, i) => i < 50 || i >= 50 + lost)).join('\n') + '\n';
      execFileSync('python3', ['-I', 'tools/wiederherstellen.py', dir], { input });
      expect(new Uint8Array(readFileSync(join(dir, 'Prüfung ☃.bin')))).toEqual(new Uint8Array(data));
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});
