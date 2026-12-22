/** Text des Deckblatts. Er muss in jeder Sprache genügen, um ein Leseprogramm für das Format neu zu schreiben. */
import { LABEL_CHARS, formatName, groupCount, type Archive } from './archive';
import { interpolate, multiply } from './gf256';
import { pick, type Language } from './i18n';

export type CoverBlock = { kind: 'heading' | 'text' | 'mono'; text: string };

/** Dateiname für die Shell: in einfachen Anführungszeichen, ohne Zeichen, die dort stören. */
function shellName(name: string): string {
  return `'${name.replace(/[^\p{L}\p{N}._ ()+-]/gu, '_').replace(/^-/, '_')}'`;
}

export function coverBlocks(a: Archive, lang: Language): CoverBlock[] {
  const dataChars = (a.blockSize / 5) * 8;
  const last = LABEL_CHARS + dataChars;
  const groups = groupCount(a.dataCount, a.repairCount);
  const [m1, m2, m3] = [0x53, 0xca, 0x80];
  const hex = (v: number) => v.toString(16).toUpperCase().padStart(2, '0');
  const p1 = hex(multiply(m1, m2));
  const p2 = hex(multiply(m3, 2));
  const sample = interpolate([{ x: 0, block: Uint8Array.of(1) }, { x: 1, block: Uint8Array.of(2) }], 255)[0]!;
  const heading = (de: string, en: string): CoverBlock => ({ kind: 'heading', text: pick(lang, de, en) });
  const text = (de: string, en: string): CoverBlock => ({ kind: 'text', text: pick(lang, de, en) });
  const mono = (s: string): CoverBlock => ({ kind: 'mono', text: s });
  return [
    heading('Was ist das?', 'What is this?'),
    text(
      'Die folgenden Seiten enthalten die oben genannte Computerdatei, gespeichert in QR-Codes. Bitte nicht wegwerfen. ' +
        'Dieses Blatt beschreibt den Aufbau vollständig, damit sich die Datei auch ohne das Programm QR-archive wiederherstellen lässt.',
      'The following pages contain the computer file named above, stored in QR codes. Please do not throw them away. ' +
        'This sheet describes the format completely, so the file can be restored even without the program QR-archive.',
    ),
    heading('Weg 1: mit QR-archive', 'Option 1: with QR-archive'),
    text(
      'Alle Codes per Kamera, Foto oder Scan einlesen, Reihenfolge egal. Das Programm meldet, was fehlt, und speichert die Datei.',
      'Read all codes with a camera, from photos or from scans, in any order. The program reports what is missing and saves the file.',
    ),
    heading('Weg 2: mit üblichen Programmen (Linux, macOS)', 'Option 2: with common tools (Linux, macOS)'),
    text(
      `Klappt, wenn alle ${a.dataCount} Datencodes lesbar sind. Seiten mit 600 dpi als PNG scannen, dann in einer Zeile (zbarimg gehört zu ZBar):`,
      `Works if all ${a.dataCount} data codes are readable. Scan the pages at 600 dpi as PNG, then run this as one line (zbarimg is part of ZBar):`,
    ),
    mono(
      `zbarimg -q --raw *.png | grep '^${formatName(a.blockSize)} ${a.id} D' | sort -u | cut -c${LABEL_CHARS + 1}-${last} | tr -d '\\n' | base32 -d | head -c ${a.streamLength} | gunzip > ${shellName(a.name)}`,
    ),
    text(
      'Danach mit sha256sum prüfen, ob der SHA-256 von oben herauskommt.',
      'Then use sha256sum to check that the result matches the SHA-256 above.',
    ),
    heading('Weg 3: ein eigenes Leseprogramm schreiben', 'Option 3: write your own reader'),
    text(
      `1. Jeder QR-Code (ISO/IEC 18004) enthält ${last + 8} Zeichen Text. Der Anfang des ersten Codes und die Bedeutung der Stellen:`,
      `1. Each QR code (ISO/IEC 18004) contains ${last + 8} characters of text. The start of the first code and the meaning of the positions:`,
    ),
    mono(a.codes[0]!.slice(0, LABEL_CHARS + 24) + ' ...'),
    text(
      `Zeichen 1-4: Kennung des Formats. 6-13: Backup-ID. 15: D = Daten, R = Reparatur. 16-19: Nummer innerhalb dieser Art, ab 1. ` +
        `21-24: Anzahl der Datencodes. 26-29: Anzahl der Reparaturcodes. 31-37: Länge L in Bytes, siehe Schritt 4. ` +
        `${LABEL_CHARS + 1}-${last}: Inhalt. ${last + 1}-${last + 8}: Prüfsumme. Die gedruckten Codenummern zählen erst die Daten-, dann die Reparaturcodes.`,
      `Characters 1-4: format identifier. 6-13: backup ID. 15: D = data, R = repair. 16-19: number within this type, starting at 1. ` +
        `21-24: number of data codes. 26-29: number of repair codes. 31-37: length L in bytes, see step 4. ` +
        `${LABEL_CHARS + 1}-${last}: content. ${last + 1}-${last + 8}: checksum. The printed code numbers count the data codes first, then the repair codes.`,
    ),
    text(
      `2. Prüfsumme: CRC-32 (wie in gzip) über die Zeichen 1-${last} als ASCII, hexadezimal. Probe: "123456789" ergibt CBF43926.`,
      `2. Checksum: CRC-32 (as in gzip) of characters 1-${last} as ASCII, in hexadecimal. Check: "123456789" gives CBF43926.`,
    ),
    text(
      `3. Der Inhalt ist Base32 nach RFC 4648: A-Z stehen für 0-25, die Ziffern 2-7 für 26-31, jedes Zeichen für 5 Bit, höchstwertiges zuerst. ` +
        `${dataChars} Zeichen ergeben ${a.blockSize} Bytes. Probe: MZXW6YTB ergibt "fooba".`,
      `3. The content is Base32 as in RFC 4648: A-Z stand for 0-25, the digits 2-7 for 26-31, each character for 5 bits, most significant first. ` +
        `${dataChars} characters give ${a.blockSize} bytes. Check: MZXW6YTB gives "fooba".`,
    ),
    text(
      '4. Die Bytes der Datencodes 1, 2, 3 ... aneinanderhängen und nur die ersten L Bytes behalten, der Rest sind Füllnullen. ' +
        'Probe: Der SHA-256 (FIPS 180-4) dieser L Bytes beginnt mit der Backup-ID.',
      '4. Join the bytes of data codes 1, 2, 3 ... and keep only the first L bytes, the rest is zero padding. ' +
        'Check: the SHA-256 (FIPS 180-4) of these L bytes starts with the backup ID.',
    ),
    text(
      '5. Das Ergebnis ist eine gewöhnliche gzip-Datei (RFC 1952, darin DEFLATE nach RFC 1951). Entpackt ist sie die Originaldatei. ' +
        'Im gzip-Kopf stehen Dateiname (UTF-8), Änderungsdatum und als Kommentar der SHA-256 der Originaldatei.',
      '5. The result is an ordinary gzip file (RFC 1952, containing DEFLATE as in RFC 1951). Decompressed, it is the original file. ' +
        'The gzip header holds the file name (UTF-8), the modification time and, as a comment, the SHA-256 of the original file.',
    ),
    heading('Fehlende Datencodes berechnen', 'Calculating missing data codes'),
    text(
      `Nur nötig, wenn Datencodes unlesbar sind. d = Anzahl der Datencodes, r = Anzahl der Reparaturcodes, Nummern n hier ab 0 (gedruckte Nummer minus 1). ` +
        `Die Codes sind auf g = (d + r) / 200 Gruppen verteilt, aufgerundet, hier ${a.dataCount} + ${a.repairCount} Codes, also g = ${groups}. ` +
        `Code n gehört zur Gruppe n mod g, Daten- wie Reparaturcodes. Jeder Code hat eine Stelle x: Datencodes x = n / g, Reparaturcodes x = 255 - n / g, die Division jeweils abgerundet. ` +
        `Bei Reparaturcodes ist n die Nummer aus Zeichen 16-19 minus 1.`,
      `Only needed if data codes are unreadable. d = number of data codes, r = number of repair codes, numbers n start at 0 here (characters 16-19 minus 1). ` +
        `The codes are spread over g = (d + r) / 200 groups, rounded up; here ${a.dataCount} + ${a.repairCount} codes, so g = ${groups}. ` +
        `Code n belongs to group n mod g, for data and repair codes alike. Each code has a position x: data codes x = n / g, repair codes x = 255 - n / g, with the division rounded down.`,
    ),
    text(
      `Gerechnet wird mit Bytes in GF(256): Addieren und Subtrahieren sind XOR. Multiplizieren von a und b: Ergebnis 0; solange b nicht 0 ist: ` +
        `ist b ungerade, Ergebnis XOR a; a verdoppeln, ist a dann größer als 255, a XOR 11D (hexadezimal); b halbieren, abgerundet. ` +
        `Geteilt durch b heißt: mal die Zahl c, für die b mal c = 1 ist. Probe (hexadezimal): ${hex(m1)} mal ${hex(m2)} = ${p1}, ${hex(m3)} mal 02 = ${p2}.`,
      `Calculate with bytes in GF(256): addition and subtraction are XOR. To multiply a and b: result 0; while b is not 0: ` +
        `if b is odd, result XOR a; double a, and if a is then greater than 255, a XOR 11D (hexadecimal); halve b, rounded down. ` +
        `Dividing by b means multiplying by the number c for which b times c = 1. Check (hexadecimal): ${hex(m1)} times ${hex(m2)} = ${p1}, ${hex(m3)} times 02 = ${p2}.`,
    ),
    text(
      `Für jede der ${a.blockSize} Bytepositionen liegen die Bytes aller Codes einer Gruppe auf einem Polynom. Enthält die Gruppe k Datencodes, genügen k beliebige lesbare Codes ` +
        `dieser Gruppe mit den Stellen x1 ... xk und den Bytes y1 ... yk. Das gesuchte Byte an der Stelle x ist die Summe über alle i von ` +
        `yi mal Produkt über alle j ungleich i von (x - xj) / (xi - xj), die Lagrange-Interpolation. ` +
        `Probe: Bytes 1 und 2 an den Stellen 0 und 1 ergeben an der Stelle 255 das Byte ${sample} (dezimal).`,
      `For each of the ${a.blockSize} byte positions, the bytes of all codes in a group lie on one polynomial. If the group has k data codes, any k readable codes ` +
        `of this group are enough, with positions x1 ... xk and bytes y1 ... yk. The wanted byte at position x is the sum over all i of ` +
        `yi times the product over all j other than i of (x - xj) / (xi - xj), known as Lagrange interpolation. ` +
        `Check: bytes 1 and 2 at positions 0 and 1 give the byte ${sample} (decimal) at position 255.`,
    ),
  ];
}
