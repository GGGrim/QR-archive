/**
 * Archivformate QRA1 und QRA2. Vollständig beschrieben auf dem Deckblatt (src/cover.ts); das
 * Format muss sich allein damit nachbauen lassen. Änderungen brauchen eine neue Kennung.
 *
 * Jeder QR-Code enthält Text:
 *   QRA1 28E2B585 D0007/0034+0006 0019721 <920 Zeichen Base32><8 Zeichen CRC-32>
 * QRA2 ist gleich aufgebaut, nur mit anderer Länge des Base32-Teils, je nach QR-Version und
 * Fehlerkorrektur. Mit 920 Zeichen heißt das Format immer QRA1.
 */
import { interpolate } from './gf256';
import { gunzip, gzip } from './gzip';
import { t } from './i18n';
import { crc32 } from './payload';
import { textCapacity, type EcLevel } from './qr-spec';

export interface QrType {
  version: number;
  ec: EcLevel;
}
export const DEFAULT_QR: QrType = { version: 20, ec: 'M' };
export const LABEL_CHARS = 38;
export const CRC_CHARS = 8;
/** Bytes pro Code bei QRA1. */
const QRA1_BLOCK = 575;

/** So viele Bytes der Datei passen in einen Code. Base32: 8 Zeichen = 5 Bytes. */
export function blockSize({ version, ec }: QrType): number {
  return Math.floor((textCapacity(version, ec) - LABEL_CHARS - CRC_CHARS) / 8) * 5;
}
export const formatName = (block: number): string => (block === QRA1_BLOCK ? 'QRA1' : 'QRA2');

const GROUP = 200;
const MAX_CODES = 9999;
const MAX_STREAM = 9_999_999;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export const REPAIR_PERCENT = [15, 30, 50, 100] as const;

export interface Part {
  id: string;
  repair: boolean;
  /** Ab 1, wie gedruckt. */
  number: number;
  dataCount: number;
  repairCount: number;
  streamLength: number;
  block: Uint8Array;
}

export interface Archive {
  id: string;
  name: string;
  size: number;
  sha256: string;
  qr: QrType;
  /** Bytes pro Code. */
  blockSize: number;
  streamLength: number;
  dataCount: number;
  repairCount: number;
  /** Inhalt der QR-Codes, erst Daten, dann Reparatur. */
  codes: string[];
}

export function base32(bytes: Uint8Array): string {
  if (bytes.length % 5) throw new RangeError('Länge muss durch 5 teilbar sein.');
  let out = '';
  let value = 0;
  let bits = 0;
  for (const b of bytes) {
    value = ((value << 8) | b) & 0xfff;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += ALPHABET[(value >> bits) & 31];
    }
  }
  return out;
}

export function fromBase32(text: string): Uint8Array | null {
  const out = new Uint8Array((text.length * 5) / 8);
  let value = 0;
  let bits = 0;
  let n = 0;
  for (const c of text) {
    const v = ALPHABET.indexOf(c);
    if (v < 0) return null;
    value = ((value << 5) | v) & 0xfff;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out[n++] = (value >> bits) & 0xff;
    }
  }
  return out;
}

export async function sha256(data: Uint8Array<ArrayBuffer>): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return [...hash].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function crcText(text: string): string {
  return crc32(new TextEncoder().encode(text)).toString(16).toUpperCase().padStart(8, '0');
}

export function groupCount(dataCount: number, repairCount: number): number {
  return Math.ceil((dataCount + repairCount) / GROUP);
}

/** Stelle des Polynoms, für die ein Code steht; index ab 0. */
function position(repair: boolean, index: number, groups: number): number {
  const place = Math.floor(index / groups);
  return repair ? 255 - place : place;
}

function encodePart(p: Part): string {
  const n = (v: number, digits: number) => String(v).padStart(digits, '0');
  const label = `${formatName(p.block.length)} ${p.id} ${p.repair ? 'R' : 'D'}${n(p.number, 4)}/${n(p.dataCount, 4)}+${n(p.repairCount, 4)} ${n(p.streamLength, 7)} `;
  const text = label + base32(p.block);
  return text + crcText(text);
}

const PATTERN = /^QRA[12] ([0-9A-F]{8}) ([DR])(\d{4})\/(\d{4})\+(\d{4}) (\d{7}) ((?:[A-Z2-7]{8})+)([0-9A-F]{8})$/;

/** Liefert null, wenn es kein unbeschädigter Archivcode ist. */
export function parsePart(text: string): Part | null {
  const m = PATTERN.exec(text);
  if (!m || crcText(text.slice(0, -8)) !== m[8]) return null;
  const part = {
    id: m[1]!,
    repair: m[2] === 'R',
    number: Number(m[3]),
    dataCount: Number(m[4]),
    repairCount: Number(m[5]),
    streamLength: Number(m[6]),
    block: fromBase32(m[7]!)!,
  };
  const count = part.repair ? part.repairCount : part.dataCount;
  if (part.number < 1 || part.number > count || part.dataCount !== Math.ceil(part.streamLength / part.block.length)) return null;
  if (!text.startsWith(formatName(part.block.length))) return null;
  return part;
}

export async function createArchive(
  file: { name: string; mtime: number; data: Uint8Array<ArrayBuffer> },
  repairPercent: number,
  qr: QrType = DEFAULT_QR,
): Promise<Archive> {
  const size = blockSize(qr);
  const name = file.name.normalize('NFC');
  const hash = await sha256(file.data);
  const stream = await gzip(file.data, { name, mtime: file.mtime, sha256: hash });
  const dataCount = Math.ceil(stream.length / size);
  const repairCount = Math.max(1, Math.ceil((dataCount * repairPercent) / 100));
  if (stream.length > MAX_STREAM || dataCount + repairCount > MAX_CODES) {
    throw new Error(t('Die Datei ist zu groß für ein Papier-Backup (Grenze: 9999 Codes).', 'The file is too large for a paper backup (limit: 9999 codes).'));
  }
  const id = (await sha256(stream)).slice(0, 8).toUpperCase();
  const blocks = Array.from({ length: dataCount }, (_, i) => {
    const block = new Uint8Array(size);
    block.set(stream.subarray(i * size, (i + 1) * size));
    return block;
  });
  const groups = groupCount(dataCount, repairCount);
  const points: { x: number; block: Uint8Array }[][] = Array.from({ length: groups }, () => []);
  blocks.forEach((block, i) => points[i % groups]!.push({ x: position(false, i, groups), block }));
  const common = { id, dataCount, repairCount, streamLength: stream.length };
  const codes = blocks.map((block, i) => encodePart({ ...common, repair: false, number: i + 1, block }));
  for (let i = 0; i < repairCount; i++) {
    const block = interpolate(points[i % groups]!, position(true, i, groups));
    codes.push(encodePart({ ...common, repair: true, number: i + 1, block }));
  }
  return { ...common, name, size: file.data.length, sha256: hash, qr, blockSize: size, codes };
}

export interface Restored {
  name: string;
  mtime: number;
  sha256: string;
  data: Uint8Array<ArrayBuffer>;
}

/** Sammelt die Codes eines Archivs, in beliebiger Reihenfolge und auch mehrfach. */
export class Collection {
  readonly data = new Map<number, Uint8Array>();
  readonly repair = new Map<number, Uint8Array>();
  constructor(readonly first: Part) {
    this.add(first);
  }

  static key(p: Part): string {
    return `${p.id}/${p.dataCount}/${p.repairCount}/${p.streamLength}/${p.block.length}`;
  }

  /** true, wenn der Code neu ist. */
  add(p: Part): boolean {
    const target = p.repair ? this.repair : this.data;
    if (target.has(p.number)) return false;
    target.set(p.number, p.block);
    return true;
  }

  get missing(): number[] {
    const out: number[] = [];
    for (let n = 1; n <= this.first.dataCount; n++) if (!this.data.has(n)) out.push(n);
    return out;
  }

  /** Wie viele weitere Codes mindestens nötig sind; 0 = vollständig herstellbar. */
  get needed(): number {
    const groups = groupCount(this.first.dataCount, this.first.repairCount);
    const lack = new Array<number>(groups).fill(0);
    for (const n of this.missing) lack[(n - 1) % groups]!++;
    for (const n of this.repair.keys()) lack[(n - 1) % groups]!--;
    return lack.reduce((sum, v) => sum + Math.max(0, v), 0);
  }

  async restore(): Promise<Restored> {
    if (this.needed) throw new Error(t('Es fehlen noch Codes.', 'Some codes are still missing.'));
    const { dataCount, repairCount, streamLength, id } = this.first;
    const groups = groupCount(dataCount, repairCount);
    const blocks = new Map(this.data);
    const lost = new Set(this.missing.map((n) => (n - 1) % groups));
    for (const g of lost) {
      const points: { x: number; block: Uint8Array }[] = [];
      let k = 0;
      for (let i = g; i < dataCount; i += groups) {
        k++;
        const block = this.data.get(i + 1);
        if (block) points.push({ x: position(false, i, groups), block });
      }
      for (let i = g; i < repairCount && points.length < k; i += groups) {
        const block = this.repair.get(i + 1);
        if (block) points.push({ x: position(true, i, groups), block });
      }
      for (let i = g; i < dataCount; i += groups) {
        if (!blocks.has(i + 1)) blocks.set(i + 1, interpolate(points, position(false, i, groups)));
      }
    }
    const size = this.first.block.length;
    const padded = new Uint8Array(dataCount * size);
    for (const [n, block] of blocks) padded.set(block, (n - 1) * size);
    const stream = padded.slice(0, streamLength);
    if ((await sha256(stream)).slice(0, 8).toUpperCase() !== id) throw new Error(t('Die Daten passen nicht zur Backup-ID.', 'The data does not match the backup ID.'));
    const file = await gunzip(stream);
    const actual = await sha256(file.data);
    if (file.sha256 && file.sha256 !== actual) throw new Error(t('Die SHA-256-Prüfsumme der Datei stimmt nicht.', 'The SHA-256 checksum of the file does not match.'));
    return { ...file, sha256: actual };
  }
}
