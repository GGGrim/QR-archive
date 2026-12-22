#!/usr/bin/env python3
"""Stellt eine Datei aus dem Text der QR-Codes wieder her, ohne QR-archive.

Unabhängig vom Programm nur nach der Beschreibung auf dem Deckblatt geschrieben,
braucht nichts außer Python. Eingabe: eine Zeile pro Code, Reihenfolge egal, z. B.

    zbarimg -q --raw seite*.png | python3 wiederherstellen.py ZIELORDNER
"""
import base64, gzip, hashlib, os, re, sys, zlib


def mul(a, b):
    r = 0
    while b:
        if b & 1:
            r ^= a
        a <<= 1
        if a & 256:
            a ^= 0x11D
        b >>= 1
    return r


INV = [0] + [next(b for b in range(256) if mul(a, b) == 1) for a in range(1, 256)]


def value_at(points, x):
    out = [0] * len(points[0][1])
    for px, block in points:
        c = 1
        for qx, _ in points:
            if qx != px:
                c = mul(c, mul(x ^ qx, INV[px ^ qx]))
        table = [mul(c, v) for v in range(256)]
        out = [o ^ table[v] for o, v in zip(out, block)]
    return bytes(out)


def main():
    target = sys.argv[1] if len(sys.argv) > 1 else "."
    archives = {}
    for line in sys.stdin:
        t = line.rstrip("\r\n")
        m = re.match(r"QRA[12] ([0-9A-F]{8}) ([DR])(\d{4})/(\d{4})\+(\d{4}) (\d{7}) ", t)
        if not m or len(t) % 8 != 6 or zlib.crc32(t[:-8].encode()) != int(t[-8:], 16):
            continue
        key = (m[1], int(m[4]), int(m[5]), int(m[6]), len(t))
        archives.setdefault(key, {})[m[2], int(m[3]) - 1] = base64.b32decode(t[38:-8])
    if not archives:
        sys.exit("Keine Codes gefunden.")
    for (ident, d, r, length, _), codes in archives.items():
        g = -(-(d + r) // 200)
        for i in range(d):
            if ("D", i) in codes:
                continue
            same = [(n // g if k == "D" else 255 - n // g, b) for (k, n), b in codes.items() if n % g == i % g]
            need = len(range(i % g, d, g))
            if len(same) < need:
                sys.exit(f"{ident}: Zu viele Codes fehlen, zum Beispiel D{i + 1:04}.")
            codes["D", i] = value_at(same[:need], i // g)
        stream = b"".join(codes["D", i] for i in range(d))[:length]
        if hashlib.sha256(stream).hexdigest()[:8].upper() != ident:
            sys.exit(f"{ident}: Die Daten passen nicht zur Backup-ID.")
        data = gzip.decompress(stream)
        name = stream[10:stream.index(0, 10)].decode("utf-8", "replace")
        name = os.path.basename(name.replace("\\", "/")) or ident
        path = os.path.join(target, name)
        with open(path, "xb") as f:
            f.write(data)
        print(path, hashlib.sha256(data).hexdigest())


main()
