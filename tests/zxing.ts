import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as reader from 'zxing-wasm/reader';
import * as writer from 'zxing-wasm/writer';

function wasm(specifier: string): ArrayBuffer {
  return new Uint8Array(readFileSync(fileURLToPath(import.meta.resolve(specifier)))).buffer;
}

/** In tests, the WASM comes straight from disk. */
export function useLocalWasm(): void {
  reader.prepareZXingModule({ overrides: { wasmBinary: wasm('zxing-wasm/reader/zxing_reader.wasm') } });
  writer.prepareZXingModule({ overrides: { wasmBinary: wasm('zxing-wasm/writer/zxing_writer.wasm') } });
}
