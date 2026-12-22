/**
 * German text of the cover sheet. It must be enough on its own to write a new reader for the format.
 * Keep it in step with cover-en.ts.
 */
import { heading, mono, text, type CoverBlock, type CoverValues } from '../cover-block';

export function coverDe(v: CoverValues): CoverBlock[] {
  return [
    heading('Was ist das?'),
    text(
      'Die folgenden Seiten enthalten die oben genannte Computerdatei, gespeichert in QR-Codes. Bitte nicht wegwerfen. ' +
        'Dieses Blatt beschreibt den Aufbau vollständig, damit sich die Datei auch ohne das Programm QR-archive wiederherstellen lässt.',
    ),
    heading('Weg 1: mit QR-archive'),
    text('Alle Codes per Kamera, Foto oder Scan einlesen, Reihenfolge egal. Das Programm meldet, was fehlt, und speichert die Datei.'),
    heading('Weg 2: mit üblichen Programmen (Linux, macOS)'),
    text(
      `Klappt, wenn alle ${v.dataCount} Datencodes lesbar sind. Seiten mit 600 dpi als PNG scannen, dann in einer Zeile (zbarimg gehört zu ZBar):`,
    ),
    mono(v.command),
    text('Danach mit sha256sum prüfen, ob der SHA-256 von oben herauskommt.'),
    heading('Weg 3: ein eigenes Leseprogramm schreiben'),
    text(`1. Jeder QR-Code (ISO/IEC 18004) enthält ${v.last + 8} Zeichen Text. Der Anfang des ersten Codes und die Bedeutung der Stellen:`),
    mono(v.example),
    text(
      `Zeichen 1-4: Kennung des Formats. 6-13: Backup-ID. 15: D = Daten, R = Reparatur. 16-19: Nummer innerhalb dieser Art, ab 1. ` +
        `21-24: Anzahl der Datencodes. 26-29: Anzahl der Reparaturcodes. 31-37: Länge L in Bytes, siehe Schritt 4. ` +
        `${v.first}-${v.last}: Inhalt. ${v.last + 1}-${v.last + 8}: Prüfsumme. Die gedruckten Codenummern zählen erst die Daten-, dann die Reparaturcodes.`,
    ),
    text(`2. Prüfsumme: CRC-32 (wie in gzip) über die Zeichen 1-${v.last} als ASCII, hexadezimal. Probe: "123456789" ergibt CBF43926.`),
    text(
      `3. Der Inhalt ist Base32 nach RFC 4648: A-Z stehen für 0-25, die Ziffern 2-7 für 26-31, jedes Zeichen für 5 Bit, höchstwertiges zuerst. ` +
        `${v.dataChars} Zeichen ergeben ${v.blockSize} Bytes. Probe: MZXW6YTB ergibt "fooba".`,
    ),
    text(
      '4. Die Bytes der Datencodes 1, 2, 3 ... aneinanderhängen und nur die ersten L Bytes behalten, der Rest sind Füllnullen. ' +
        'Probe: Der SHA-256 (FIPS 180-4) dieser L Bytes beginnt mit der Backup-ID.',
    ),
    text(
      '5. Das Ergebnis ist eine gewöhnliche gzip-Datei (RFC 1952, darin DEFLATE nach RFC 1951). Entpackt ist sie die Originaldatei. ' +
        'Im gzip-Kopf stehen Dateiname (UTF-8), Änderungsdatum und als Kommentar der SHA-256 der Originaldatei.',
    ),
    heading('Fehlende Datencodes berechnen'),
    text(
      `Nur nötig, wenn Datencodes unlesbar sind. d = Anzahl der Datencodes, r = Anzahl der Reparaturcodes, Nummern n hier ab 0 (gedruckte Nummer minus 1). ` +
        `Die Codes sind auf g = (d + r) / 200 Gruppen verteilt, aufgerundet, hier ${v.dataCount} + ${v.repairCount} Codes, also g = ${v.groups}. ` +
        `Code n gehört zur Gruppe n mod g, Daten- wie Reparaturcodes. Jeder Code hat eine Stelle x: Datencodes x = n / g, Reparaturcodes x = 255 - n / g, die Division jeweils abgerundet. ` +
        `Bei Reparaturcodes ist n die Nummer aus Zeichen 16-19 minus 1.`,
    ),
    text(
      `Gerechnet wird mit Bytes in GF(256): Addieren und Subtrahieren sind XOR. Multiplizieren von a und b: Ergebnis 0; solange b nicht 0 ist: ` +
        `ist b ungerade, Ergebnis XOR a; a verdoppeln, ist a dann größer als 255, a XOR 11D (hexadezimal); b halbieren, abgerundet. ` +
        `Geteilt durch b heißt: mal die Zahl c, für die b mal c = 1 ist. Probe (hexadezimal): ${v.product.a} mal ${v.product.b} = ${v.product.ab}, ${v.product.c} mal 02 = ${v.product.c2}.`,
    ),
    text(
      `Für jede der ${v.blockSize} Bytepositionen liegen die Bytes aller Codes einer Gruppe auf einem Polynom. Enthält die Gruppe k Datencodes, genügen k beliebige lesbare Codes ` +
        `dieser Gruppe mit den Stellen x1 ... xk und den Bytes y1 ... yk. Das gesuchte Byte an der Stelle x ist die Summe über alle i von ` +
        `yi mal Produkt über alle j ungleich i von (x - xj) / (xi - xj), die Lagrange-Interpolation. ` +
        `Probe: Bytes 1 und 2 an den Stellen 0 und 1 ergeben an der Stelle 255 das Byte ${v.interpolated} (dezimal).`,
    ),
  ];
}
