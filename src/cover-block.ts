/** Building blocks of the cover sheet and the values that its text refers to. */
export type CoverBlock = { kind: 'heading' | 'text' | 'mono'; text: string };

export const heading = (text: string): CoverBlock => ({ kind: 'heading', text });
export const text = (s: string): CoverBlock => ({ kind: 'text', text: s });
/** Commands and examples. */
export const mono = (s: string): CoverBlock => ({ kind: 'mono', text: s });

export interface CoverValues {
  dataCount: number;
  repairCount: number;
  groups: number;
  /** Bytes per code. */
  blockSize: number;
  /** Base32 characters per code. */
  dataChars: number;
  /** Positions of the content within a code, starting at 1. */
  first: number;
  last: number;
  /** Shell command that restores the file. */
  command: string;
  /** Start of the first code. */
  example: string;
  /** Sample multiplications in GF(256), in hexadecimal: a * b = ab, c * 2 = c2. */
  product: { a: string; b: string; ab: string; c: string; c2: string };
  /** Sample interpolation: bytes 1 and 2 at positions 0 and 1 give this byte at position 255. */
  interpolated: number;
}
