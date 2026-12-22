/**
 * Repair codes: arithmetic in GF(256) with the polynomial 0x11D.
 *
 * The k data bytes of a group are the values of a polynomial of degree < k at the
 * positions 0 to k-1; repair bytes are further values of the same polynomial. From
 * any k values, every other one can be calculated with the Lagrange formula.
 */
export function multiply(a: number, b: number): number {
  let r = 0;
  while (b) {
    if (b & 1) r ^= a;
    a <<= 1;
    if (a & 0x100) a ^= 0x11d;
    b >>= 1;
  }
  return r;
}

const EXP = new Uint8Array(510);
const LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = EXP[i + 255] = x;
  LOG[x] = i;
  x = multiply(x, 2);
}

/** Value of the polynomial at position x, byte by byte for whole blocks. */
export function interpolate(points: { x: number; block: Uint8Array }[], x: number): Uint8Array {
  const out = new Uint8Array(points[0]!.block.length);
  for (const p of points) {
    // Logarithm of L(x) = product over all other positions q: (x - q) / (p - q); minus is XOR here.
    let log = 0;
    let zero = false;
    for (const q of points) {
      if (q === p) continue;
      if (x === q.x) zero = true;
      else log += LOG[x ^ q.x]! - LOG[p.x ^ q.x]! + 255;
    }
    if (zero) continue;
    log %= 255;
    for (let i = 0; i < out.length; i++) {
      const byte = p.block[i]!;
      if (byte) out[i]! ^= EXP[LOG[byte]! + log]!;
    }
  }
  return out;
}
