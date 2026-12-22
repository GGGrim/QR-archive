import { readBarcodes } from 'zxing-wasm/reader';
import { parsePart, type Part } from './archive';
import { decodePayload, type TestCode } from './payload';
import { modulesPerSide } from './qr-spec';

export interface Point {
  x: number;
  y: number;
}

export interface Detection {
  /** ok: archive or test code read; foreign: other QR code; failed: found, but not readable. */
  kind: 'ok' | 'foreign' | 'failed';
  code: TestCode | null;
  part: Part | null;
  corners: Point[];
  /** Camera pixels per module; null if the QR version is unknown. */
  pxPerModule: number | null;
}

const sideOf = (d: Detection) =>
  d.corners.reduce((sum, a, i) => sum + Math.hypot(a.x - d.corners[(i + 1) % 4]!.x, a.y - d.corners[(i + 1) % 4]!.y), 0) / 4;
const centerOf = (d: Detection) => ({
  x: d.corners.reduce((sum, p) => sum + p.x, 0) / 4,
  y: d.corners.reduce((sum, p) => sum + p.y, 0) / 4,
});

function crop(image: ImageData, x: number, y: number, width: number, height: number): ImageData {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let row = 0; row < height; row++) {
    const from = ((y + row) * image.width + x) * 4;
    data.set(image.data.subarray(from, from + width * 4), row * width * 4);
  }
  return { data, width, height, colorSpace: image.colorSpace } as ImageData;
}

/** From this many codes in an image, ZXing mismatches some finder patterns and misses codes. */
const CROWDED = 30;
/** Larger than a 4K camera frame: a scan, photo or PDF page, where reading may take longer. */
const LARGE = 10_000_000;

/** Reads the image in tiles and adds what is still missing in found. */
async function addFromTiles(image: ImageData, found: Detection[], tile: number, step: number): Promise<void> {
  for (let y = 0; y === 0 || y + tile - step < image.height; y += step) {
    for (let x = 0; x === 0 || x + tile - step < image.width; x += step) {
      const part = crop(image, x, y, Math.min(tile, image.width - x), Math.min(tile, image.height - y));
      for (const d of await detectOnce(part, true)) {
        // The neighbouring tile reads codes cut off at the edge, so they are not an error.
        if (d.kind === 'failed') continue;
        const moved = { ...d, corners: d.corners.map((p) => ({ x: p.x + x, y: p.y + y })) };
        if (!covers(found, moved)) found.push(moved);
      }
    }
  }
}

/** Has a code already been read at this position? */
function covers(found: Detection[], d: Detection): boolean {
  const c = centerOf(d);
  return found.some((o) => Math.hypot(centerOf(o).x - c.x, centerOf(o).y - c.y) < sideOf(o) / 2);
}

/** Reads codes; full pages also in tiles that overlap by more than the width of a code. */
export async function detect(image: ImageData, thorough: boolean): Promise<Detection[]> {
  const all = await detectOnce(image, thorough);
  if (!thorough) return all;
  const pixels = image.width * image.height;
  const found = all.filter((d) => d.kind !== 'failed');
  if (!found.length && pixels > LARGE) {
    const tile = Math.ceil(Math.max(image.width, image.height) / 3);
    await addFromTiles(image, found, tile, Math.ceil(tile * 0.7));
  }
  if (found.length) {
    const sides = found.map(sideOf).sort((a, b) => a - b);
    const side = sides[sides.length >> 1]!;
    // This many codes of this size would fit into the image.
    const room = pixels / (side * 1.3) ** 2;
    if (all.length >= CROWDED || (pixels > LARGE && room > 1.5 * CROWDED)) {
      await addFromTiles(image, found, Math.ceil(side * 5), Math.ceil(side * 3.5));
    }
  }
  return [...found, ...all.filter((d) => d.kind === 'failed' && !covers(found, d))];
}

async function detectOnce(image: ImageData, thorough: boolean): Promise<Detection[]> {
  const results = await readBarcodes(image, {
    formats: ['QRCode'],
    tryHarder: thorough,
    tryRotate: thorough,
    tryInvert: false,
    tryDownscale: thorough,
    returnErrors: true,
  });
  return results.map((r) => {
    const p = r.position;
    const corners = [p.topLeft, p.topRight, p.bottomRight, p.bottomLeft].map(({ x, y }) => ({ x, y }));
    const code = r.isValid ? decodePayload(r.bytes) : null;
    const part = r.isValid && !code ? parsePart(r.text) : null;
    const version = code?.version ?? Number(r.version);
    const side =
      corners.reduce((sum, a, i) => {
        const b = corners[(i + 1) % 4]!;
        return sum + Math.hypot(a.x - b.x, a.y - b.y);
      }, 0) / 4;
    return {
      kind: code || part ? 'ok' : r.isValid ? 'foreign' : 'failed',
      code,
      part,
      corners,
      pxPerModule: version >= 1 ? side / modulesPerSide(version) : null,
    };
  });
}
