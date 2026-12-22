/**
 * Inhalt der Testcodes. Nur für den Prototyp, NICHT das spätere Backup-Format.
 *
 *  0  4  "QRBT"
 *  4  1  Formatversion (1)
 *  5  1  QR-Version
 *  6  1  Fehlerkorrektur (Index in EC_LEVELS)
 *  7  2  Modulgröße in µm
 *  9  2  Exemplar, ab 0
 * 11  2  Anzahl Exemplare dieser Kombination
 * 13  …  Pseudozufall, füllt den Code bis zur Kapazitätsgrenze
 * -4  4  CRC-32 über alles davor
 *
 * Zahlen sind Big Endian. Jeder Code beschreibt sich selbst, daher braucht der
 * Leser die Einstellungen der gedruckten Seite nicht zu kennen.
 */
import { EC_LEVELS, byteCapacity, type EcLevel } from './qr-spec';

export interface TestCode {
  version: number;
  ec: EcLevel;
  moduleUm: number;
  copy: number;
  copies: number;
}

const MAGIC = [0x51, 0x52, 0x42, 0x54];
const FORMAT = 1;
const HEADER = 13;

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function encodePayload(code: TestCode): Uint8Array {
  const out = new Uint8Array(byteCapacity(code.version, code.ec));
  const view = new DataView(out.buffer);
  out.set(MAGIC);
  out[4] = FORMAT;
  out[5] = code.version;
  out[6] = EC_LEVELS.indexOf(code.ec);
  view.setUint16(7, code.moduleUm);
  view.setUint16(9, code.copy);
  view.setUint16(11, code.copies);
  const end = out.length - 4;
  let x = crc32(out.subarray(0, HEADER)) || 1; // xorshift32 darf nicht bei 0 starten
  for (let i = HEADER; i < end; i++) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    out[i] = x & 0xff;
  }
  view.setUint32(end, crc32(out.subarray(0, end)));
  return out;
}

/** Liefert null, wenn es kein unbeschädigter Testcode ist. */
export function decodePayload(data: Uint8Array): TestCode | null {
  if (data.length < HEADER + 4 || MAGIC.some((b, i) => data[i] !== b) || data[4] !== FORMAT) return null;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const end = data.length - 4;
  if (view.getUint32(end) !== crc32(data.subarray(0, end))) return null;
  const ec = EC_LEVELS[data[6]!];
  if (!ec) return null;
  return {
    version: data[5]!,
    ec,
    moduleUm: view.getUint16(7),
    copy: view.getUint16(9),
    copies: view.getUint16(11),
  };
}
