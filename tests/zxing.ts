import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as reader from 'zxing-wasm/reader';
import * as writer from 'zxing-wasm/writer';

function wasm(specifier: string): ArrayBuffer {
  return new Uint8Array(readFileSync(fileURLToPath(import.meta.resolve(specifier)))).buffer;
}

/** Im Test kommt das WASM direkt von der Platte. */
export function useLocalWasm(): void {
  reader.prepareZXingModule({ overrides: { wasmBinary: wasm('zxing-wasm/reader/zxing_reader.wasm') } });
  writer.prepareZXingModule({ overrides: { wasmBinary: wasm('zxing-wasm/writer/zxing_writer.wasm') } });
}
