<div align="center">

<img src="public/logo.svg" alt="" width="80">

# QR-archive

**Dateien auf Papier sichern und mit der Kamera wiederherstellen.**<br>
Vollständig offline und auch ohne dieses Programm lesbar.

Inspiriert vom Originalprojekt [qr-backup](https://github.com/za3k/qr-backup) von Zachary Vance.

[Schnellstart](#schnellstart) · [Bedienung](#bedienung) · [Kapazität](#kapazität) · [Format](#lesbar-ohne-dieses-programm) · [Entwicklung](#entwicklung)

[English](README.md) · **Deutsch**

</div>

![Archiv erstellen: links Dateien und Optionen, rechts die Druckvorschau](docs/images/de/create.png)

QR-archive verwandelt Dateien in druckbare Seiten mit QR-Codes. Zum Wiederherstellen
genügen Kamera, Fotos oder ein Scan. Papier braucht zum Aufbewahren weder Strom noch
Datenträger noch Cloud. Das eignet sich für kleine, wichtige Dateien wie
Passwort-Datenbanken, Schlüssel, Wiederherstellungscodes oder Texte.

> [!IMPORTANT]
> **Das Projekt ist in Entwicklung.** Sichern und Wiederherstellen funktionieren und sind
> automatisch getestet, aber noch nicht mit einem ausgedruckten Archiv erprobt. Bis dahin
> sollte Papier nicht die einzige Kopie einer wichtigen Datei sein.

## Funktionen

- **Offline:** Dateien verlassen das Gerät nicht. Es gibt keine Cloud und kein CDN, und
  eine Content-Security-Policy sperrt Verbindungen nach außen.
- **Fehlertolerant:** Jeder Code hat eine Prüfsumme. Fehlende Codes berechnet die App aus
  Reparaturcodes, in der Standardeinstellung darf etwa jeder achte fehlen.
- **Selbstprüfung:** Vor dem Speichern liest die App alle Seiten zurück. Ist ein Code
  unlesbar, speichert sie nichts.
- **Viele Quellen:** Webcam, Handykamera, Fotos, Scans und PDFs, in beliebiger Reihenfolge.
- **Für den Aktenordner:** A4 oder A3, als PDF oder PNG, mit freiem Rand zum Lochen.
- **Eine Oberfläche für PC und Handy:** Deutsch und Englisch, hell, dunkel und mit hohem Kontrast.

![Drei Ansichten auf dem Handy: hell, dunkel und mit hohem Kontrast](docs/images/de/phone.png)

## Schnellstart

Voraussetzung ist [Node.js](https://nodejs.org) ab Version 22.12.

```sh
git clone https://github.com/GGGrim/QR-archive.git
cd QR-archive
npm install
npm run dev
```

Danach <http://localhost:5173> öffnen. Internet braucht nur die Installation, die App selbst
nicht. Getestet ist sie bisher in Chromium, Firefox und Safari sind noch ungeprüft.

**Android:** Die APK hängt an jedem [Release](https://github.com/GGGrim/QR-archive/releases).
Sie ist nicht im Play Store, deshalb fragt Android, ob Installationen aus dieser Quelle erlaubt
sind. Getestet ist die App bisher nur im Emulator. Die APK ist mit diesem Zertifikat signiert (SHA-256):

```
E0:E6:4A:D5:FC:5A:E6:CD:62:83:09:BD:0F:88:E8:01:CD:5B:84:EB:9B:83:55:A9:C9:1B:DD:6D:32:6F:F2:59
```

**Windows und Linux:** Zwei Desktop-Versionen hängen an jedem
[Release](https://github.com/GGGrim/QR-archive/releases), als zip für Windows und als tar.gz oder .deb für
Linux (siehe [Desktop-Versionen](#desktop-versionen)). Sie sind neu: Getestet sind sie bisher nur unter Linux,
nicht auf einem Windows-PC und nicht mit echter Webcam.

## Bedienung

**Sichern**

1. Unter „Archiv erstellen“ Dateien auswählen. Jede Datei ergibt ein eigenes Dokument.
2. Bei Bedarf Papierformat, Reparaturcodes und QR-Einstellungen ändern. Die App zeigt,
   wie viele kB auf eine Seite passen.
3. Exportieren und mit **100 % Skalierung** („Tatsächliche Größe“) drucken.

**Wiederherstellen**

1. Unter „Archiv wiederherstellen“ die Kamera starten oder Fotos, Scans oder PDFs auswählen.
   Für Scans sind 600 dpi zu empfehlen.
2. Die App zeigt, welche Codes noch fehlen. Sind genug gelesen, setzt sie die Datei zusammen
   und vergleicht sie mit der gespeicherten SHA-256-Prüfsumme.
3. Datei speichern.

> [!WARNING]
> Die Seiten sind **nicht verschlüsselt**. Wer sie hat, kann die Datei lesen. Vertrauliches
> vorher verschlüsseln, zum Beispiel in einer KeePass-Datenbank.

<details>
<summary><b>Auf dem Handy benutzen</b></summary>

Handybrowser geben die Kamera nur über HTTPS oder `localhost` frei. Das Handy verarbeitet
Dateien und Bilder selbst, sie gehen nicht über das Netz.

**Im WLAN:** Am PC `npm run phone` starten und am Handy die Adresse öffnen, die hinter
„Network“ steht. Der Browser warnt vor dem selbst erstellten Zertifikat. Solange der Befehl
läuft, kann jedes Gerät im WLAN die App öffnen, aber keine Dateien vom PC sehen. Beenden mit
Strg+C.

**Android per USB:** USB-Debugging am Handy einschalten, dann ohne Zertifikatswarnung:

```sh
npm run build && npm run preview
adb reverse tcp:4173 tcp:4173     # in einem zweiten Terminal
```

Am Handy `http://localhost:4173` öffnen.

</details>

<details>
<summary><b>Den eigenen Drucker ausmessen</b></summary>

Unter „Einstellungen“ erzeugt ein Messwerkzeug Testseiten mit verschieden dichten Codes.

1. Testseiten mit 100 % Skalierung drucken. Die Kontrolllinie muss 100 mm lang sein.
2. Seiten unter „Archiv wiederherstellen“ einlesen, per Kamera, Foto, Scan oder PDF.
3. Die Tabelle unter „Einstellungen“ zeigt, was lesbar war, und lässt sich als CSV speichern.

</details>

## Kapazität

Nutzdaten pro Seite mit 15 % Reparaturcodes. Die App komprimiert vorher, von Texten passt
deshalb meist mehr auf eine Seite.

| Einstellung | A4 | A3 |
|---|---:|---:|
| Standard: QR-Version 20, Fehlerkorrektur M, 0,4 mm pro Modul | 10,0 kB | 21,0 kB |
| Dichteste: QR-Version 35, Fehlerkorrektur L, 0,3 mm pro Modul | 21,5 kB | 53,9 kB |

Der Standard beruht auf gedruckten und gescannten Testseiten: Codes ab 0,4 mm waren auch bei
300 dpi lesbar, 0,3 mm vollständig nur bei 600 dpi. Gemessen wurde ein Ausdruck auf einem Gerät.

## Lesbar ohne dieses Programm

Ein Archiv soll auch dann nutzbar bleiben, wenn es QR-archive nicht mehr gibt. Die Codes
enthalten deshalb Text und nur dokumentierte Standards:

```
Datei → gzip → Blöcke → Base32 + CRC-32 → QR-Codes
                  └──→ Reparaturblöcke ──┘
```

Dafür gibt es drei Wege:

1. **Ein Befehl:** Auf dem Deckblatt steht eine fertige Zeile für `zbarimg`, `base32` und
   `gunzip`. Sie genügt, wenn alle Datencodes lesbar sind.
2. **Ein kleines Skript:** [`tools/restore.py`](tools/restore.py) braucht nur Python
   und berechnet auch fehlende Codes. Die Texte aus den Codes liefert zum Beispiel `zbarimg`.
3. **Ein neues Programm:** Das Deckblatt beschreibt das Format vollständig, mit Prüfwerten
   zum Nachrechnen.

![Deckblatt mit Formatbeschreibung und eine Seite mit 20 QR-Codes](docs/images/de/pages.png)

Die Formate heißen `QRA1` (Standard) und `QRA2` (andere Codegrößen). Gedruckte Archive lassen
sich nicht ändern, deshalb bekommt jede Formatänderung eine neue Kennung.

Das Archivformat darf jeder frei nachbauen, auch in kommerziellen Programmen. Die Einschränkungen
der Lizenz gelten nur für den Code von QR-archive, nicht für das Format.

## Entwicklung

| Befehl | Zweck |
|---|---|
| `npm run dev` | Entwicklungsserver auf Port 5173 |
| `npm test` | Tests; manche brauchen `pdftoppm` und `pdftotext` (Poppler) oder `python3` |
| `npm run build` | Typprüfung und fertige App in `dist/` |
| `npm run preview` | fertige App auf Port 4173 |
| `npm run phone` | bauen und per HTTPS im WLAN bereitstellen |
| `npm run android` | bauen und ins Android-Projekt (`android/`) kopieren |
| `npm run desktop` | beide Desktop-Versionen nach `desktop/build/` bauen |

Gebaut mit TypeScript und Vite, ohne UI-Framework. QR-Codes liest und schreibt
[zxing-wasm](https://github.com/Sec-ant/zxing-wasm), PDFs erzeugt
[pdf-lib](https://github.com/Hopding/pdf-lib) und liest
[PDF.js](https://github.com/mozilla/pdf.js).

| Datei | Inhalt |
|---|---|
| [`src/archive.ts`](src/archive.ts) | Archivformat, Reparaturcodes, Wiederherstellung |
| [`src/locales/cover-en.ts`](src/locales/cover-en.ts) | Deckblatt mit der maßgeblichen Formatbeschreibung |
| [`src/archive-pdf.ts`](src/archive-pdf.ts) | Seitenlayout |
| [`src/decode.ts`](src/decode.ts) | Erkennung der Codes in Bildern |
| [`src/locales/`](src/locales) | Deutsche Übersetzung der Oberfläche, Deckblatt in beiden Sprachen |

Quellsprache ist Englisch: Der Code ruft `t('English text')` auf, `src/locales/de.ts` ordnet jedem
Text die deutsche Übersetzung zu. Fehlende Einträge melden Typprüfung und Tests.

### Android-App

Die Android-App verpackt dieselbe Web-App mit [Capacitor](https://capacitorjs.com). Nativ ist nur,
was die WebView nicht kann: Dateien speichern und teilen
([`FileExportPlugin.java`](android/app/src/main/java/io/github/gggrim/qrarchive/FileExportPlugin.java)),
aus anderen Apps geteilte Dateien annehmen
([`IncomingFilesPlugin.java`](android/app/src/main/java/io/github/gggrim/qrarchive/IncomingFilesPlugin.java))
und die Zurück-Taste. Die einzige Berechtigung, die die App verlangt,
ist die Kamera; Internetzugriff hat sie nicht. Zum Bauen braucht es das Android-SDK und JDK 21 oder neuer, etwa das von
Android Studio:

```sh
npm run android
cd android
JAVA_HOME=/opt/android-studio/jbr ./gradlew assembleDebug   # app/build/outputs/apk/debug/
```

### Desktop-Versionen

Beide verpacken dieselbe Web-App und brauchen keine Installation. `npm run desktop` baut sie für Windows
und Linux (x64), `sh tools/build-desktop.sh launcher` oder `tauri` nur eine davon.

| | Startprogramm | Tauri |
|---|---|---|
| Funktionsweise | Stellt die App nur auf `127.0.0.1` bereit und öffnet sie in einem eigenen Browserfenster | Eigenes Fenster mit der Web-Ansicht des Systems |
| Braucht | Einen Browser. Edge, Chrome, Chromium, Brave und Vivaldi zeigen ein Fenster ohne Adressleiste, andere einen normalen Tab | Windows: WebView2 (Teil von Windows 11). Linux: WebKitGTK 4.1, für die Kamera `gst-plugins-good` |
| Speichern | Download-Ordner des Browsers | Speicherdialog des Systems |
| Bauen | [Go](https://go.dev) | [Rust und die Voraussetzungen von Tauri](https://v2.tauri.app/start/prerequisites/) |
| Quellcode | [`desktop/launcher/`](desktop/launcher) | [`desktop/tauri/`](desktop/tauri) |

Das Startprogramm legt sein Browserprofil mit Einstellungen und Kamerafreigabe in
`~/.local/share/qr-archive` oder `%LocalAppData%\QR-archive` ab. Es beendet sich etwa zehn Sekunden, nachdem
das letzte Fenster geschlossen ist. Die Windows-Versionen lassen sich unter Linux mit MinGW bauen, für Tauri
braucht es zusätzlich `rustup target add x86_64-pc-windows-gnu`. Sie sind nicht signiert, deshalb kann
Windows vor dem ersten Start warnen.

### Nächste Schritte

- [ ] Echtes Archiv drucken und per Scan, Webcam und Handy zurücklesen
- [ ] Als PWA installierbar machen
- [ ] Android-App (in Arbeit: läuft im Emulator, auf einem Handy noch nicht getestet)
- [ ] Desktop-Versionen (in Arbeit: unter Linux getestet, noch nicht auf einem Windows-PC oder mit echter Webcam)
- [ ] Backups von qr-backup lesen
- [ ] Optionaler Passwortschutz

## Dank und Lizenzen

Vorbild ist [qr-backup](https://github.com/za3k/qr-backup) von Zachary Vance (CC0). QR-archive
ist eine Neuentwicklung ohne dessen Code. Die Schriften Inter und IBM Plex Mono stehen unter der
SIL Open Font License, die Bibliotheken unter MIT oder Apache 2.0.

QR-archive selbst steht unter der [MIT-Lizenz mit Commons Clause](LICENSE). Du darfst es nutzen,
ändern, forken und weitergeben, auch in Firmen, solange der Copyright- und Lizenzhinweis erhalten
bleibt. Nicht erlaubt ist, es zu verkaufen, ebenso Produkte oder bezahlte Dienste, die im
Wesentlichen darauf beruhen. Maßgeblich ist der englische Lizenztext.

---

<sub>KI-Hinweis: Dieses Projekt wurde mit Unterstützung von KI-Werkzeugen entwickelt.</sub>
