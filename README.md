<div align="center">

<img src="public/logo.svg" alt="" width="80">

# QR-archive

**Back up files on paper and restore them with a camera.**<br>
Completely offline, and readable even without this program.

Inspired by the original project [qr-backup](https://github.com/za3k/qr-backup) by Zachary Vance.

[Quick start](#quick-start) · [Usage](#usage) · [Capacity](#capacity) · [Format](#readable-without-this-program) · [Development](#development)

**English** · [Deutsch](README.de.md)

</div>

![Creating an archive: files and options on the left, print preview on the right](docs/images/en/create.png)

QR-archive turns files into printable pages of QR codes. To restore them, all you need is a
camera, photos or a scan. Paper needs no power, no drive and no cloud to keep. That makes it
a good fit for small, important files such as password databases, keys, recovery codes or text.

> [!IMPORTANT]
> **This project is in development.** Backing up and restoring work and are covered by
> automated tests, but have not yet been tried with a printed archive. Until then, paper
> should not be the only copy of an important file.

## Features

- **Offline:** Files never leave your device. There is no cloud and no CDN, and a Content
  Security Policy blocks outside connections.
- **Fault tolerant:** Every code has a checksum. The app recalculates missing codes from
  repair codes; with the default settings, about one code in eight may be missing.
- **Self-test:** Before saving, the app reads all pages back. If any code is unreadable, it
  saves nothing.
- **Many sources:** Webcam, phone camera, photos, scans and PDFs, in any order.
- **Ready for the binder:** A4 or A3, as PDF or PNG, with margins left clear for punching holes.
- **One interface for PC and phone:** English and German, with light, dark and high-contrast themes.

![Three views on a phone: light, dark and high contrast](docs/images/en/phone.png)

## Quick start

You need [Node.js](https://nodejs.org) 22.12 or later.

```sh
git clone https://github.com/GGGrim/QR-archive.git
cd QR-archive
npm install
npm run dev
```

Then open <http://localhost:5173>. Only the installation needs internet access, the app itself
does not. So far it has been tested in Chromium; Firefox and Safari are untested.

**Android:** The APK is attached to each [release](https://github.com/GGGrim/QR-archive/releases).
It is not in the Play Store, so Android asks to allow installing from this source. So far the app
has only been tested in the emulator. The APK is signed with this certificate (SHA-256):

```
E0:E6:4A:D5:FC:5A:E6:CD:62:83:09:BD:0F:88:E8:01:CD:5B:84:EB:9B:83:55:A9:C9:1B:DD:6D:32:6F:F2:59
```

**Windows and Linux:** Two desktop versions are attached to each
[release](https://github.com/GGGrim/QR-archive/releases), as a zip for Windows and a tar.gz or .deb for
Linux (see [Desktop versions](#desktop-versions)). They are new: so far they have been tested on Linux only,
not on a Windows PC and not with a real webcam.

## Usage

**Back up**

1. Choose files under “Create archive”. Each file becomes its own document.
2. Change the paper size, repair codes and QR settings if needed. The app shows how many kB
   fit on a page.
3. Export and print at **100% scale** (“Actual size”).

**Restore**

1. Under “Restore archive”, start the camera or choose photos, scans or PDFs.
   For scans, 600 dpi is recommended.
2. The app shows which codes are still missing. Once it has read enough, it assembles the file
   and checks it against the stored SHA-256 checksum.
3. Save the file.

> [!WARNING]
> The pages are **not encrypted**. Anyone who has them can read the file. Encrypt confidential
> data first, for example in a KeePass database.

<details>
<summary><b>Using it on a phone</b></summary>

Phone browsers only allow camera access over HTTPS or on `localhost`. The phone processes files
and images itself; they are not sent over the network.

**Over Wi-Fi:** Run `npm run phone` on the PC and open the address shown next to “Network” on
the phone. The browser will warn about the self-signed certificate. While the command is running,
any device on the Wi-Fi network can open the app, but cannot see files on the PC. Stop it with
Ctrl+C.

**Android over USB:** Enable USB debugging on the phone, then, without a certificate warning:

```sh
npm run build && npm run preview
adb reverse tcp:4173 tcp:4173     # in a second terminal
```

Open `http://localhost:4173` on the phone.

</details>

<details>
<summary><b>Measuring your own printer</b></summary>

A measuring tool under “Settings” creates test pages with codes of different densities.

1. Print the test pages at 100% scale. The control line must be 100 mm long.
2. Read the pages under “Restore archive”, using a camera, photos, scans or a PDF.
3. The table under “Settings” shows what was readable and can be saved as CSV.

</details>

## Capacity

File data per page with 15% repair codes. The app compresses files first, so text usually takes
up less space.

| Setting | A4 | A3 |
|---|---:|---:|
| Default: QR version 20, error correction M, 0.4 mm per module | 10.0 kB | 21.0 kB |
| Densest: QR version 35, error correction L, 0.3 mm per module | 21.5 kB | 53.9 kB |

The default is based on printed and scanned test pages: codes with modules of 0.4 mm or more were
readable even at 300 dpi, while 0.3 mm was fully readable only at 600 dpi. This was measured with
one printout on one device.

## Readable without this program

An archive should remain usable even if QR-archive no longer exists. The codes therefore contain
text and rely only on documented standards:

```
File → gzip → blocks → Base32 + CRC-32 → QR codes
                └──→ repair blocks ──┘
```

There are three ways to get the file back:

1. **One command:** The cover sheet contains a ready-made line for `zbarimg`, `base32` and
   `gunzip`. It is enough if all data codes are readable.
2. **A small script:** [`tools/restore.py`](tools/restore.py) needs only Python and also
   recalculates missing codes. The text of the codes can come from `zbarimg`, for example.
3. **A new program:** The cover sheet describes the format completely, with test values to check
   your own implementation.

![Cover sheet with the format description and a page with 20 QR codes](docs/images/en/pages.png)

The formats are called `QRA1` (default) and `QRA2` (other code sizes). Printed archives cannot be
changed, so every change to the format gets a new identifier.

Anyone may implement the archive format freely, including in commercial programs. The licence
restrictions apply only to the code of QR-archive, not to the format.

## Development

| Command | Purpose |
|---|---|
| `npm run dev` | Development server on port 5173 |
| `npm test` | Tests; some need `pdftoppm` and `pdftotext` (Poppler) or `python3` |
| `npm run build` | Type check and production build in `dist/` |
| `npm run preview` | Production build on port 4173 |
| `npm run phone` | Build and serve over HTTPS on the local network |
| `npm run android` | Build and copy into the Android project (`android/`) |
| `npm run desktop` | Build both desktop versions into `desktop/build/` |

Built with TypeScript and Vite, without a UI framework. QR codes are read and written by
[zxing-wasm](https://github.com/Sec-ant/zxing-wasm); PDFs are created with
[pdf-lib](https://github.com/Hopding/pdf-lib) and read with
[PDF.js](https://github.com/mozilla/pdf.js).

| File | Contents |
|---|---|
| [`src/archive.ts`](src/archive.ts) | Archive format, repair codes, restoring |
| [`src/locales/cover-en.ts`](src/locales/cover-en.ts) | Cover sheet with the authoritative format description |
| [`src/archive-pdf.ts`](src/archive-pdf.ts) | Page layout |
| [`src/decode.ts`](src/decode.ts) | Finding and reading codes in images |
| [`src/locales/`](src/locales) | German translation of the interface, cover sheet in both languages |

English is the source language: the code calls `t('English text')`, and `src/locales/de.ts` maps each
text to its German translation. The type check and the tests report missing entries.

### Android app

The Android app wraps the same web app with [Capacitor](https://capacitorjs.com). Only what the
WebView cannot do is native: saving and sharing files
([`FileExportPlugin.java`](android/app/src/main/java/io/github/gggrim/qrarchive/FileExportPlugin.java)),
receiving files shared from other apps
([`IncomingFilesPlugin.java`](android/app/src/main/java/io/github/gggrim/qrarchive/IncomingFilesPlugin.java))
and the back button. The only permission the app asks for is the camera; it
has no internet access. Building it needs the Android SDK and JDK 21 or later, for example the one that comes with
Android Studio:

```sh
npm run android
cd android
JAVA_HOME=/opt/android-studio/jbr ./gradlew assembleDebug   # app/build/outputs/apk/debug/
```

### Desktop versions

Both wrap the same web app and need no installation. `npm run desktop` builds them for Windows and Linux
(x64); `sh tools/build-desktop.sh launcher` or `tauri` builds only one of them.

| | Launcher | Tauri |
|---|---|---|
| How it works | Serves the app on `127.0.0.1` only and opens it in a browser window of its own | Own window with the web view of the system |
| Needs | A browser. Edge, Chrome, Chromium, Brave and Vivaldi get a window without address bar, others a normal tab | Windows: WebView2 (part of Windows 11). Linux: WebKitGTK 4.1, and `gst-plugins-good` for the camera |
| Saving | Download folder of the browser | Save dialog of the system |
| Building | [Go](https://go.dev) | [Rust and the Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) |
| Source | [`desktop/launcher/`](desktop/launcher) | [`desktop/tauri/`](desktop/tauri) |

The launcher keeps its browser profile, with settings and camera permission, in
`~/.local/share/qr-archive` or `%LocalAppData%\QR-archive`. It ends about ten seconds after its last window
is closed. The Windows versions build on Linux with MinGW, the Tauri one also needs
`rustup target add x86_64-pc-windows-gnu`. They are not signed, so Windows may warn before the first start.

### Next steps

- [ ] Print a real archive and read it back by scan, webcam and phone
- [ ] Make it installable as a PWA
- [ ] Android app (in progress: runs in the emulator, not yet tested on a phone)
- [ ] Desktop versions (in progress: tested on Linux, not yet on a Windows PC or with a real webcam)
- [ ] Read backups made with qr-backup
- [ ] Optional password protection

## Credits and licences

Inspired by [qr-backup](https://github.com/za3k/qr-backup) by Zachary Vance (CC0). QR-archive was
written from scratch and contains none of its code. The Inter and IBM Plex Mono fonts are licensed
under the SIL Open Font License, the libraries under MIT or Apache 2.0.

QR-archive itself is available under the [MIT License with the Commons Clause](LICENSE). You may
use, change, fork and share it, including within a company, as long as you keep the copyright and
licence notice. You may not sell it, or a product or paid service based substantially on it.

---

<sub>AI disclaimer: This project was developed with the help of AI tools.</sub>
