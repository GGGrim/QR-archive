/** gzip (RFC 1952) mit Dateiname, Änderungsdatum und Prüfsumme im Kopf. */
import { t } from './i18n';
import { crc32 } from './payload';

export interface FileInfo {
  name: string;
  /** Sekunden seit 1970, 0 = unbekannt. */
  mtime: number;
  sha256: string;
}

const FLAG_CRC = 2;
const FLAG_EXTRA = 4;
const FLAG_NAME = 8;
const FLAG_COMMENT = 16;

async function pipe(data: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(stream)).arrayBuffer());
}

/** DEFLATE ohne Kompression, für Dateien, die sich nicht verkleinern lassen. */
function stored(data: Uint8Array): Uint8Array {
  const MAX = 0xffff;
  const blocks = Math.max(1, Math.ceil(data.length / MAX));
  const out = new Uint8Array(data.length + 5 * blocks);
  for (let i = 0; i < blocks; i++) {
    const part = data.subarray(i * MAX, (i + 1) * MAX);
    const at = i * (MAX + 5);
    out.set([i === blocks - 1 ? 1 : 0, part.length & 0xff, part.length >> 8, ~part.length & 0xff, (~part.length >> 8) & 0xff], at);
    out.set(part, at + 5);
  }
  return out;
}

export async function gzip(data: Uint8Array<ArrayBuffer>, info: FileInfo): Promise<Uint8Array<ArrayBuffer>> {
  const deflated = await pipe(data, new CompressionStream('deflate-raw'));
  const plain = stored(data);
  const body = deflated.length < plain.length ? deflated : plain;
  // Wie GNU gzip: Name als UTF-8. Der Kommentar wird beim Entpacken ignoriert.
  const text = new TextEncoder().encode(`${info.name.replaceAll('\0', '')}\0SHA256=${info.sha256}\0`);
  const out = new Uint8Array(10 + text.length + body.length + 8);
  const view = new DataView(out.buffer);
  out.set([0x1f, 0x8b, 8, FLAG_NAME | FLAG_COMMENT]);
  view.setUint32(4, info.mtime, true);
  out[9] = 255; // Betriebssystem unbekannt
  out.set(text, 10);
  out.set(body, 10 + text.length);
  view.setUint32(out.length - 8, crc32(data), true);
  view.setUint32(out.length - 4, data.length, true);
  return out;
}

export async function gunzip(data: Uint8Array<ArrayBuffer>): Promise<FileInfo & { data: Uint8Array<ArrayBuffer> }> {
  if (data.length < 18 || data[0] !== 0x1f || data[1] !== 0x8b) throw new Error(t('Die Daten sind kein gzip.', 'The data is not gzip.'));
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const flags = data[3]!;
  let at = 10;
  if (flags & FLAG_EXTRA) at += 2 + view.getUint16(at, true);
  const text = () => {
    const end = data.indexOf(0, at);
    if (end < 0) throw new Error(t('Der gzip-Kopf ist beschädigt.', 'The gzip header is damaged.'));
    const s = new TextDecoder().decode(data.subarray(at, end));
    at = end + 1;
    return s;
  };
  const name = flags & FLAG_NAME ? text() : '';
  const comment = flags & FLAG_COMMENT ? text() : '';
  if (flags & FLAG_CRC) at += 2;
  return {
    name,
    mtime: view.getUint32(4, true),
    sha256: /SHA256=([0-9a-f]{64})/.exec(comment)?.[1] ?? '',
    data: await pipe(data, new DecompressionStream('gzip')),
  };
}
