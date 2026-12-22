/**
 * Reparaturcodes: Rechnen in GF(256) mit dem Polynom 0x11D.
 *
 * Die k Datenbytes einer Gruppe sind die Werte eines Polynoms vom Grad < k an den
 * Stellen 0 bis k-1, Reparaturbytes sind weitere Werte desselben Polynoms. Aus
 * beliebigen k Werten lässt sich jeder andere mit der Lagrange-Formel berechnen.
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

/** Wert des Polynoms an der Stelle x, byteweise für ganze Blöcke. */
export function interpolate(points: { x: number; block: Uint8Array }[], x: number): Uint8Array {
  const out = new Uint8Array(points[0]!.block.length);
  for (const p of points) {
    // Logarithmus von L(x) = Produkt über alle anderen Stellen q: (x - q) / (p - q); minus ist hier XOR.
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
