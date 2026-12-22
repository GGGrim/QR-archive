/**
 * English text of the cover sheet. It must be enough on its own to write a new reader for the format.
 * This is the authoritative description of the archive format.
 */
import { heading, mono, text, type CoverBlock, type CoverValues } from '../cover-block';

export function coverEn(v: CoverValues): CoverBlock[] {
  return [
    heading('What is this?'),
    text(
      'The following pages contain the computer file named above, stored in QR codes. Please do not throw them away. ' +
        'This sheet describes the format completely, so the file can be restored even without the program QR-archive.',
    ),
    heading('Option 1: with QR-archive'),
    text('Read all codes with a camera, from photos or from scans, in any order. The program reports what is missing and saves the file.'),
    heading('Option 2: with common tools (Linux, macOS)'),
    text(
      `Works if all ${v.dataCount} data codes are readable. Scan the pages at 600 dpi as PNG, then run this as one line (zbarimg is part of ZBar):`,
    ),
    mono(v.command),
    text('Then use sha256sum to check that the result matches the SHA-256 above.'),
    heading('Option 3: write your own reader'),
    text(
      `1. Each QR code (ISO/IEC 18004) contains ${v.last + 8} characters of text. The start of the first code and the meaning of the positions:`,
    ),
    mono(v.example),
    text(
      `Characters 1-4: format identifier. 6-13: backup ID. 15: D = data, R = repair. 16-19: number within this type, starting at 1. ` +
        `21-24: number of data codes. 26-29: number of repair codes. 31-37: length L in bytes, see step 4. ` +
        `${v.first}-${v.last}: content. ${v.last + 1}-${v.last + 8}: checksum. The printed code numbers count the data codes first, then the repair codes.`,
    ),
    text(`2. Checksum: CRC-32 (as in gzip) of characters 1-${v.last} as ASCII, in hexadecimal. Check: "123456789" gives CBF43926.`),
    text(
      `3. The content is Base32 as in RFC 4648: A-Z stand for 0-25, the digits 2-7 for 26-31, each character for 5 bits, most significant first. ` +
        `${v.dataChars} characters give ${v.blockSize} bytes. Check: MZXW6YTB gives "fooba".`,
    ),
    text(
      '4. Join the bytes of data codes 1, 2, 3 ... and keep only the first L bytes, the rest is zero padding. ' +
        'Check: the SHA-256 (FIPS 180-4) of these L bytes starts with the backup ID.',
    ),
    text(
      '5. The result is an ordinary gzip file (RFC 1952, containing DEFLATE as in RFC 1951). Decompressed, it is the original file. ' +
        'The gzip header holds the file name (UTF-8), the modification time and, as a comment, the SHA-256 of the original file.',
    ),
    heading('Calculating missing data codes'),
    text(
      `Only needed if data codes are unreadable. d = number of data codes, r = number of repair codes, numbers n start at 0 here (characters 16-19 minus 1). ` +
        `The codes are spread over g = (d + r) / 200 groups, rounded up; here ${v.dataCount} + ${v.repairCount} codes, so g = ${v.groups}. ` +
        `Code n belongs to group n mod g, for data and repair codes alike. Each code has a position x: data codes x = n / g, repair codes x = 255 - n / g, with the division rounded down.`,
    ),
    text(
      `Calculate with bytes in GF(256): addition and subtraction are XOR. To multiply a and b: result 0; while b is not 0: ` +
        `if b is odd, result XOR a; double a, and if a is then greater than 255, a XOR 11D (hexadecimal); halve b, rounded down. ` +
        `Dividing by b means multiplying by the number c for which b times c = 1. Check (hexadecimal): ${v.product.a} times ${v.product.b} = ${v.product.ab}, ${v.product.c} times 02 = ${v.product.c2}.`,
    ),
    text(
      `For each of the ${v.blockSize} byte positions, the bytes of all codes in a group lie on one polynomial. If the group has k data codes, any k readable codes ` +
        `of this group are enough, with positions x1 ... xk and bytes y1 ... yk. The wanted byte at position x is the sum over all i of ` +
        `yi times the product over all j other than i of (x - xj) / (xi - xj), known as Lagrange interpolation. ` +
        `Check: bytes 1 and 2 at positions 0 and 1 give the byte ${v.interpolated} (decimal) at position 255.`,
    ),
  ];
}
