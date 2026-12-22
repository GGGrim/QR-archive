import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';
import { prepareZXingModule } from 'zxing-wasm/reader';
import { detect, type Detection } from './decode';

export interface DecodeRequest {
  id: number;
  bitmap: ImageBitmap;
  thorough: boolean;
}
export type DecodeResponse = { id: number; ms: number } & ({ detections: Detection[] } | { error: string });

// Ohne diese Zeile lädt zxing-wasm die Datei von einem CDN.
prepareZXingModule({ overrides: { locateFile: () => wasmUrl } });

const canvas = new OffscreenCanvas(1, 1);
const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

self.onmessage = async ({ data }: MessageEvent<DecodeRequest>) => {
  const { id, bitmap, thorough } = data;
  const start = performance.now();
  let response: DecodeResponse;
  try {
    if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
    }
    ctx.drawImage(bitmap, 0, 0);
    const detections = await detect(ctx.getImageData(0, 0, canvas.width, canvas.height), thorough);
    response = { id, ms: performance.now() - start, detections };
  } catch (e) {
    response = { id, ms: performance.now() - start, error: e instanceof Error ? e.message : String(e) };
  } finally {
    bitmap.close();
  }
  self.postMessage(response);
};
