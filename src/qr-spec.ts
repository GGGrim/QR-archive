/** Feste Größen aus der QR-Norm (ISO/IEC 18004). */

export const EC_LEVELS = ['L', 'M', 'Q', 'H'] as const;
export type EcLevel = (typeof EC_LEVELS)[number];

/** Vorgeschriebener weißer Rand, in Modulen. */
export const QUIET_ZONE = 4;

// Index = Version - 1
const EC_CODEWORDS_PER_BLOCK: Record<EcLevel, number[]> = {
  L: [7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  M: [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
  Q: [13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  H: [17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
};
const EC_BLOCKS: Record<EcLevel, number[]> = {
  L: [1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  M: [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
  Q: [1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
  H: [1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81],
};

/** Module pro Seite, ohne weißen Rand. */
export function modulesPerSide(version: number): number {
  return 17 + 4 * version;
}

/** Platz für Daten in Bytes, ohne Fehlerkorrektur, aber mit dem Kopf für Modus und Länge. */
function dataCodewords(version: number, ec: EcLevel): number {
  if (!Number.isInteger(version) || version < 1 || version > 40) {
    throw new RangeError(`Ungültige QR-Version: ${version}`);
  }
  let bits = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const align = Math.floor(version / 7) + 2;
    bits -= (25 * align - 10) * align - 55;
    if (version >= 7) bits -= 36;
  }
  const i = version - 1;
  return Math.floor(bits / 8) - EC_CODEWORDS_PER_BLOCK[ec][i]! * EC_BLOCKS[ec][i]!;
}

/** Nutzbare Bytes im Byte-Modus. */
export function byteCapacity(version: number, ec: EcLevel): number {
  // Kopf: 4 Bit Modus + 8 bzw. 16 Bit Länge
  return Math.floor((dataCodewords(version, ec) * 8 - 4 - (version < 10 ? 8 : 16)) / 8);
}

/** Nutzbare Zeichen im alphanumerischen Modus: Großbuchstaben, Ziffern, Leerzeichen und $%*+-./: */
export function textCapacity(version: number, ec: EcLevel): number {
  const bits = dataCodewords(version, ec) * 8 - 4 - (version < 10 ? 9 : version < 27 ? 11 : 13);
  return Math.floor(bits / 11) * 2 + (bits % 11 >= 6 ? 1 : 0);
}
