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
  createArchive({ name: 'Café ☃.bin', mtime: 1_700_000_000, data }, percent, qr);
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
  it('follows RFC 4648', () => {
    expect(base32(new TextEncoder().encode('fooba'))).toBe('MZXW6YTB');
    expect(fromBase32(base32(noise(575)))).toEqual(new Uint8Array(noise(575)));
  });
});

describe('archive', () => {
  it.each([0, 1, 575, 20_000, 70_000])('restores %i bytes from shuffled and duplicate codes', async (n) => {
    const data = noise(n);
    const a = await make(data);
    expect(new Set(a.codes.map((c) => c.length))).toEqual(new Set([966]));
    const r = await collect(shuffle([...a.codes, ...a.codes])).restore();
    expect(r.name).toBe('Café ☃.bin');
    expect(r.mtime).toBe(1_700_000_000);
    expect(await sha256(r.data)).toBe(await sha256(data));
  });

  it.each([{ version: 10, ec: 'H' }, { version: 20, ec: 'L' }, { version: 40, ec: 'L' }] as QrType[])('uses QRA2 for other codes: V$version-$ec', async (qr) => {
    const data = noise(20_000);
    const a = await make(data, 30, qr);
    expect(a.codes.every((c) => c.startsWith('QRA2 ') && c.length === 46 + (blockSize(qr) / 5) * 8)).toBe(true);
    // A contiguous loss is spread evenly over the groups.
    const lost = a.repairCount - groupCount(a.dataCount, a.repairCount);
    const r = await collect(shuffle(a.codes.slice(lost))).restore();
    expect(r.sha256).toBe(a.sha256);
    // The same file in two versions: their codes must not get mixed up.
    const other = await make(data, 30);
    expect(other.id).toBe(a.id);
    expect(Collection.key(parsePart(other.codes[0]!)!)).not.toBe(Collection.key(parsePart(a.codes[0]!)!));
  });

  it('stays with QRA1 for the default settings', async () => {
    const a = await make(noise(3000));
    expect(a.blockSize).toBe(575);
    expect(a.codes.every((c) => c.startsWith('QRA1 '))).toBe(true);
    expect(parsePart(a.codes[0]!.replace('QRA1', 'QRA2'))).toBeNull();
  });

  it('makes up for as many arbitrary losses as there are repair codes', async () => {
    const a = await make(noise(20_000), 30);
    expect(groupCount(a.dataCount, a.repairCount)).toBe(1);
    const rest = shuffle(a.codes).slice(a.repairCount);
    expect(collect(rest).needed).toBe(0);
    expect((await collect(rest).restore()).sha256).toBe(a.sha256);
    const tooFew = collect(rest.slice(1));
    expect(tooFew.needed).toBe(1);
    await expect(tooFew.restore()).rejects.toThrow('still missing');
  });

  it('survives the loss of an A3 page for large files', async () => {
    const a = await make(noise(400_000));
    expect(groupCount(a.dataCount, a.repairCount)).toBeGreaterThan(3);
    for (const start of [0, 300, a.codes.length - 42]) {
      const rest = a.codes.filter((_, i) => i < start || i >= start + 42);
      expect((await collect(rest).restore()).sha256).toBe(a.sha256);
    }
  });

  it('only compresses when it is worth it', async () => {
    expect((await make(new Uint8Array(50_000))).dataCount).toBe(1);
    expect((await make(noise(50_000))).streamLength).toBeLessThan(50_200);
  });

  it('detects damaged and foreign codes', async () => {
    const code = (await make(noise(100))).codes[0]!;
    expect(parsePart(code)).not.toBeNull();
    expect(parsePart(code.replace(/.(.{20})$/, (_, end) => (code.at(-21) === 'A' ? 'B' : 'A') + end))).toBeNull();
    expect(parsePart('QRA1 broken')).toBeNull();
    expect(parsePart(code + ' ')).toBeNull();
  });

  it('gives the same backup ID for the same file', async () => {
    expect((await make(noise(999))).id).toBe((await make(noise(999))).id);
  });
});

describe('without QR-archive', () => {
  it('slicing, Base32 and gzip are enough', async () => {
    const data = noise(5000);
    const a = await make(data);
    const text = shuffle(a.codes).sort().filter((c) => c[14] === 'D').map((c) => c.slice(38, 958)).join('');
    const stream = fromBase32(text)!.slice(0, Number(a.codes[0]!.slice(30, 37)));
    expect(new Uint8Array(gunzipSync(stream))).toEqual(new Uint8Array(data));
  });

  const hasPython = spawnSync('python3', ['-V']).status === 0;
  it.skipIf(!hasPython).each([{ version: 20, ec: 'M' }, { version: 30, ec: 'Q' }] as QrType[])('the independent Python script restores the file despite losses: V$version-$ec', async (qr) => {
    const dir = mkdtempSync(join(tmpdir(), 'qr-archive-'));
    try {
      const data = noise(120_000);
      const a = await make(data, 15, qr);
      const lost = Math.floor(a.repairCount * 0.8);
      const input = shuffle(a.codes.filter((_, i) => i < 50 || i >= 50 + lost)).join('\n') + '\n';
      execFileSync('python3', ['-I', 'tools/restore.py', dir], { input });
      expect(new Uint8Array(readFileSync(join(dir, 'Café ☃.bin')))).toEqual(new Uint8Array(data));
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});
