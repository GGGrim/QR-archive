import { t } from './i18n';
import type { Detection } from './decode';
import type { DecodeRequest, DecodeResponse } from './decode.worker';

/** Talks to the worker so that recognition does not block the interface. */
export class Decoder {
  private worker = new Worker(new URL('./decode.worker.ts', import.meta.url), { type: 'module' });
  private nextId = 0;
  private pending = new Map<number, { resolve: (r: { detections: Detection[]; ms: number }) => void; reject: (e: Error) => void }>();

  constructor() {
    this.worker.onmessage = ({ data }: MessageEvent<DecodeResponse>) => {
      const p = this.pending.get(data.id);
      this.pending.delete(data.id);
      if ('error' in data) p?.reject(new Error(data.error));
      else p?.resolve({ detections: data.detections, ms: data.ms });
    };
    this.worker.onerror = (e) => {
      for (const p of this.pending.values()) p.reject(new Error(e.message || t('The worker could not start')));
      this.pending.clear();
    };
  }

  decode(bitmap: ImageBitmap, thorough: boolean): Promise<{ detections: Detection[]; ms: number }> {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      this.pending.set(id, { resolve, reject });
      const request: DecodeRequest = { id, bitmap, thorough };
      this.worker.postMessage(request, [bitmap]);
    });
  }
}
