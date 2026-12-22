/** Cover sheet: calculates the values and test values that the text in src/locales refers to. */
import { LABEL_CHARS, formatName, groupCount, type Archive } from './archive';
import type { CoverBlock, CoverValues } from './cover-block';
import { interpolate, multiply } from './gf256';
import type { Language } from './i18n';
import { coverDe } from './locales/cover-de';
import { coverEn } from './locales/cover-en';

const TEXTS: Record<Language, (values: CoverValues) => CoverBlock[]> = { de: coverDe, en: coverEn };

/** File name for the shell: in single quotes, without characters that cause trouble there. */
function shellName(name: string): string {
  return `'${name.replace(/[^\p{L}\p{N}._ ()+-]/gu, '_').replace(/^-/, '_')}'`;
}

export function coverBlocks(a: Archive, lang: Language): CoverBlock[] {
  const dataChars = (a.blockSize / 5) * 8;
  const first = LABEL_CHARS + 1;
  const last = LABEL_CHARS + dataChars;
  const hex = (v: number) => v.toString(16).toUpperCase().padStart(2, '0');
  const [x, y, z] = [0x53, 0xca, 0x80];
  const interpolated = interpolate([{ x: 0, block: Uint8Array.of(1) }, { x: 1, block: Uint8Array.of(2) }], 255)[0]!;
  return TEXTS[lang]({
    dataCount: a.dataCount,
    repairCount: a.repairCount,
    groups: groupCount(a.dataCount, a.repairCount),
    blockSize: a.blockSize,
    dataChars,
    first,
    last,
    command: `zbarimg -q --raw *.png | grep '^${formatName(a.blockSize)} ${a.id} D' | sort -u | cut -c${first}-${last} | tr -d '\\n' | base32 -d | head -c ${a.streamLength} | gunzip > ${shellName(a.name)}`,
    example: a.codes[0]!.slice(0, LABEL_CHARS + 24) + ' ...',
    product: { a: hex(x), b: hex(y), ab: hex(multiply(x, y)), c: hex(z), c2: hex(multiply(z, 2)) },
    interpolated,
  });
}
