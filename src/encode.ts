import { writeBarcode } from 'zxing-wasm/writer';
import { encodePayload, type TestCode } from './payload';
import { modulesPerSide, type EcLevel } from './qr-spec';

/** QR matrix without the quiet zone; 1 = black. */
export interface Matrix {
  size: number;
  data: Uint8Array;
}

async function encode(content: string | Uint8Array, version: number, ec: EcLevel): Promise<Matrix> {
  const result = await writeBarcode(content, {
    format: 'QRCode',
    // eci=-1: no character set marker, it would cost 2 bytes of capacity.
    options: `eci=-1,version=${version},ecLevel=${ec}`,
    scale: 1,
    addQuietZones: false,
  });
  const size = modulesPerSide(version);
  if (result.error || result.symbol?.width !== size) {
    throw new Error(`QR code V${version}-${ec} was not created: ${result.error || 'wrong size'}`);
  }
  return { size, data: Uint8Array.from(result.symbol.data, (v) => (v < 128 ? 1 : 0)) };
}

export function encodeTestCode(code: TestCode): Promise<Matrix> {
  return encode(encodePayload(code), code.version, code.ec);
}

export function encodeText(text: string, version: number, ec: EcLevel): Promise<Matrix> {
  return encode(text, version, ec);
}

/** 1 bit per module, rows padded to whole bytes. */
export function packBits(m: Matrix): Uint8Array {
  const stride = Math.ceil(m.size / 8);
  const out = new Uint8Array(stride * m.size);
  for (let y = 0; y < m.size; y++) {
    for (let x = 0; x < m.size; x++) {
      if (m.data[y * m.size + x]) out[y * stride + (x >> 3)]! |= 0x80 >> (x & 7);
    }
  }
  return out;
}
