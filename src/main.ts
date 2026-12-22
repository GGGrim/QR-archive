import wasmUrl from 'zxing-wasm/writer/zxing_writer.wasm?url';
import { prepareZXingModule } from 'zxing-wasm/writer';
import '@fontsource-variable/inter/wght.css';
import './style.css';
import { $, RestorePanel, download, initSave, onDrop, remember, showError, showInfo } from './archive-ui';
import { Camera, FRONT, cameraError, listCameras, type CameraInfo } from './camera';
import { fitBitmap } from './canvas-limit';
import type { Detection } from './decode';
import { Decoder } from './decoder';
import { LANGUAGES, decimal, initLanguage, language, onLanguage, setLanguage, t, type Language } from './i18n';
import { bytesPerPage, layoutPlan, type TestPlan } from './layout';
import { createTestPdf, formatMm } from './pdf';
import { loadPrintFonts } from './print-font';
import { EC_LEVELS, byteCapacity } from './qr-spec';
import { Results } from './results';
import { isPdf, pdfError, pdfPages } from './scan-pdf';

// Ohne diese Zeile lädt zxing-wasm die Datei von einem CDN.
prepareZXingModule({ overrides: { locateFile: () => wasmUrl } });

initLanguage();

const VERSIONS = [10, 15, 20, 25, 30, 35, 40];
const MODULES_UM = [250, 300, 400, 500, 600, 800, 1000];
const DEFAULT_PLAN: TestPlan = { versions: [10, 15, 20, 25, 30, 40], modulesUm: [300, 400, 500, 800], ec: 'M', copies: 1 };
const PLAN_KEY = 'testplan';

// --- Testseiten -------------------------------------------------------

const ecSelect = $<HTMLSelectElement>('ec');
const copiesInput = $<HTMLInputElement>('copies');
const planInfo = $('plan-info');
const pdfButton = $<HTMLButtonElement>('make-pdf');

function loadPlan(): TestPlan {
  try {
    const p = JSON.parse(localStorage.getItem(PLAN_KEY) ?? '') as TestPlan;
    if (Array.isArray(p.versions) && Array.isArray(p.modulesUm) && EC_LEVELS.includes(p.ec) && p.copies >= 1) return p;
  } catch {
    // nichts oder Unbrauchbares gespeichert
  }
  return DEFAULT_PLAN;
}

function addChecks(box: HTMLElement, values: number[], selected: number[], label: (v: number) => string): void {
  box.replaceChildren();
  for (const value of values) {
    const el = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.value = String(value);
    input.checked = selected.includes(value);
    el.append(input, ` ${label(value)}`);
    box.append(el);
  }
}
function checkedValues(box: HTMLElement): number[] {
  return [...box.querySelectorAll<HTMLInputElement>('input:checked')].map((i) => Number(i.value));
}

function readPlan(): TestPlan {
  return {
    versions: checkedValues($('versions')),
    modulesUm: checkedValues($('modules')),
    ec: ecSelect.value as TestPlan['ec'],
    copies: Math.min(50, Math.max(1, Math.floor(copiesInput.valueAsNumber) || 1)),
  };
}

function updatePlanInfo(): void {
  const { pages, tooLarge } = layoutPlan(readPlan());
  const count = pages.reduce((n, p) => n + p.length, 0);
  const skipped = () => [...new Set(tooLarge.map((c) => `V${c.version} ${t('mit', 'at')} ${formatMm(c.moduleUm)} mm`))].join(', ');
  pdfButton.disabled = count === 0;
  showInfo(
    planInfo,
    () =>
      (count === 0
        ? t('Bitte mindestens eine Version und eine Modulgröße wählen, die auf A4 passen.', 'Please choose at least one version and one module size that fit on A4.')
        : t(
            `${count} Codes auf ${pages.length} ${pages.length === 1 ? 'Seite' : 'Seiten'} A4.`,
            `${count} codes on ${pages.length} A4 ${pages.length === 1 ? 'page' : 'pages'}.`,
          )) + (tooLarge.length ? ` ${t('Zu groß für A4, wird ausgelassen', 'Too large for A4, will be skipped')}: ${skipped()}.` : ''),
  );
}

const initialPlan = loadPlan();
addChecks($('versions'), VERSIONS, initialPlan.versions, String);
addChecks($('modules'), MODULES_UM, initialPlan.modulesUm, formatMm);
ecSelect.value = initialPlan.ec;
copiesInput.value = String(initialPlan.copies);

$('plan').addEventListener('input', () => {
  localStorage.setItem(PLAN_KEY, JSON.stringify(readPlan()));
  updatePlanInfo();
  // Solange nichts gelesen wurde, folgt die Ergebnisliste der Auswahl.
  if (results.list().every((r) => r.hits === 0)) resetResults();
});
$('plan').addEventListener('submit', async (e) => {
  e.preventDefault();
  pdfButton.disabled = true;
  try {
    const pdf = await createTestPdf(readPlan(), await loadPrintFonts(), (done, total) => showInfo(planInfo, () => t(`Erzeuge Code ${done} von ${total} …`, `Creating code ${done} of ${total} …`)));
    download(pdf, 'application/pdf', t('qr-testseiten.pdf', 'qr-test-pages.pdf'));
    updatePlanInfo();
  } catch (err) {
    showError(planInfo, () => `${t('PDF konnte nicht erzeugt werden', 'The PDF could not be created')}: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    pdfButton.disabled = false;
  }
});

// --- Messergebnis ---------------------------------------------------------

const results = new Results();
let source = '';

function resetResults(): void {
  results.reset(readPlan());
  renderResults();
}

function renderResults(): void {
  const rows = results.list();
  $('rows').replaceChildren(
    ...rows.map((r) => {
      const tr = document.createElement('tr');
      tr.className = r.read.size === 0 ? 'missing' : r.read.size >= r.copies ? 'done' : '';
      const cells = [
        `${formatMm(r.moduleUm)} mm`,
        `${r.version}-${r.ec}`,
        String(byteCapacity(r.version, r.ec)),
        decimal(bytesPerPage(r.version, r.moduleUm, r.ec) / 1000, 1),
        r.copies === 1 ? (r.read.size ? t('ja', 'yes') : t('fehlt', 'missing')) : `${r.read.size} ${t('von', 'of')} ${r.copies}`,
        String(r.hits),
        r.minPx === null ? '–' : decimal(r.minPx, 1),
      ];
      tr.append(...cells.map((c) => Object.assign(document.createElement('td'), { textContent: c })));
      return tr;
    }),
  );
  const read = rows.filter((r) => r.read.size > 0);
  const best = read
    .map((r) => ({ r, bytes: bytesPerPage(r.version, r.moduleUm, r.ec) }))
    .sort((a, b) => b.bytes - a.bytes)[0];
  $('summary').textContent =
    t(`${read.length} von ${rows.length} Kombinationen gelesen.`, `${read.length} of ${rows.length} combinations read.`) +
    (best
      ? ` ${t('Höchste gelesene Dichte', 'Highest density read')}: V${best.r.version} ${t('mit', 'at')} ${formatMm(best.r.moduleUm)} mm, ${decimal(best.bytes / 1000, 1)} ${t('kB pro Seite', 'kB per page')}.`
      : '');
  $<HTMLButtonElement>('csv').disabled = read.length === 0;
}

$('reset').addEventListener('click', resetResults);
$('csv').addEventListener('click', () =>
  download('\ufeff' + results.toCsv(source), 'text/csv;charset=utf-8', t('qr-kameratest.csv', 'qr-camera-test.csv')),
);

// --- Einlesen ---------------------------------------------------------

const video = $<HTMLVideoElement>('video');
const overlay = $<HTMLCanvasElement>('overlay');
const stage = $('stage');
const status = $('status');
const toggle = $<HTMLButtonElement>('toggle');
const deviceSelect = $<HTMLSelectElement>('device');
const resolutionSelect = $<HTMLSelectElement>('resolution');
const thorough = $<HTMLInputElement>('thorough');
const filesInput = $<HTMLInputElement>('files');
const camera = new Camera(video);
const decoder = new Decoder();
const progress = $('stage-progress');
const cameraInfo = $('camera-info');
const zoom = $<HTMLInputElement>('zoom');
const torch = $<HTMLButtonElement>('torch');
const touch = matchMedia('(hover: none) and (pointer: coarse)');
const restore = new RestorePanel($('archives'), (read, total, allDone) => {
  if (!camera.running) return;
  navigator.vibrate?.(allDone ? 200 : 30);
  progress.hidden = false;
  progress.textContent = `${read} / ${total}`;
  if (!allDone) return;
  stopCamera(() => t('Alle nötigen Codes sind gelesen, die Kamera ist aus.', 'All codes needed have been read, the camera is off.'));
  $('archives').scrollIntoView({ block: 'center' });
});
$('archives-clear').addEventListener('click', () => restore.clear());
/** Erhöht sich bei jedem Start und Stopp; ältere Schleifen beenden sich dann. */
let session = 0;

const COLORS = { ok: '#2ee6a6', foreign: '#5aa9ff', failed: '#ff6b5e' } as const;

/** Zum Anzeigen reicht das, ein ganzer Scan würde auf dem Handy zu viel Speicher belegen. */
const OVERLAY_SIDE = 2400;

function drawDetections(imageWidth: number, imageHeight: number, detections: Detection[], background?: CanvasImageSource): void {
  const scale = Math.min(1, OVERLAY_SIDE / Math.max(imageWidth, imageHeight));
  const width = Math.round(imageWidth * scale);
  const height = Math.round(imageHeight * scale);
  if (overlay.width !== width || overlay.height !== height) {
    overlay.width = width;
    overlay.height = height;
  }
  const ctx = overlay.getContext('2d')!;
  ctx.clearRect(0, 0, width, height);
  if (background) ctx.drawImage(background, 0, 0, width, height);
  const unit = width / 100;
  ctx.lineWidth = unit * 0.35;
  ctx.font = `600 ${unit * 1.6}px 'Inter Variable', sans-serif`;
  for (const d of detections) {
    ctx.strokeStyle = COLORS[d.kind];
    ctx.beginPath();
    const corners = d.corners.map((p) => ({ x: p.x * scale, y: p.y * scale }));
    for (const p of corners) ctx.lineTo(p.x, p.y);
    ctx.closePath();
    ctx.stroke();
    const name = d.code
      ? `V${d.code.version} ${formatMm(d.code.moduleUm)} mm`
      : d.part
        ? `${d.part.repair ? t('Reparatur', 'Repair') : t('Daten', 'Data')} ${d.part.number}`
        : d.kind === 'foreign'
        ? t('anderer QR-Code', 'other QR code')
        : t('nicht lesbar', 'unreadable');
    const px = d.pxPerModule === null ? '' : ` · ${decimal(d.pxPerModule, 1)} px`;
    const x = Math.min(...corners.map((p) => p.x));
    const y = Math.min(...corners.map((p) => p.y));
    const textWidth = ctx.measureText(name + px).width;
    ctx.fillStyle = 'rgb(0 0 0 / 0.75)';
    ctx.fillRect(x, y, textWidth + unit, unit * 2.2);
    ctx.fillStyle = COLORS[d.kind];
    ctx.fillText(name + px, x + unit / 2, y + unit * 1.65);
  }
}

function collect(detections: Detection[]): { ok: number; failed: number } {
  let ok = 0;
  let tests = 0;
  for (const d of detections) {
    if (d.part) {
      restore.add(d.part);
      ok++;
    }
    if (d.code && d.pxPerModule !== null) {
      results.add(d.code, d.pxPerModule);
      ok++;
      tests++;
    }
  }
  if (tests) renderResults();
  return { ok, failed: detections.filter((d) => d.kind === 'failed').length };
}

async function refreshDevices(selected: string): Promise<void> {
  const cameras = await listCameras();
  deviceSelect.replaceChildren(
    ...(touch.matches
      ? [new Option(t('Rückkamera', 'Rear camera'), ''), new Option(t('Frontkamera', 'Front camera'), FRONT)]
      : [new Option(t('Automatisch', 'Automatic'), '')]),
    ...cameras.map((c, i) => new Option(c.label || `${t('Kamera', 'Camera')} ${i + 1}`, c.deviceId)),
  );
  deviceSelect.value = selected;
  if (deviceSelect.selectedIndex < 0) deviceSelect.value = '';
}

const toggleLabel = () => (camera.running ? t('Kamera stoppen', 'Stop camera') : t('Kamera starten', 'Start camera'));

function stopCamera(message = () => t('Kamera ist aus.', 'Camera is off.')): void {
  session++;
  camera.stop();
  stage.hidden = true;
  $('camera-controls').hidden = cameraInfo.hidden = progress.hidden = true;
  void keepAwake(false);
  $('toggle-label').textContent = toggleLabel();
  showInfo(status, message);
}

/** Der Bildschirm soll beim Scannen nicht ausgehen. */
let wakeLock: WakeLockSentinel | null = null;
async function keepAwake(on: boolean): Promise<void> {
  void wakeLock?.release();
  wakeLock = null;
  if (!on) return;
  const lock = await navigator.wakeLock?.request('screen').catch(() => null);
  if (camera.running && !wakeLock) wakeLock = lock ?? null;
  else void lock?.release();
}
// Beim Wechsel in eine andere App hebt der Browser die Sperre auf.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && camera.running) void keepAwake(true);
});

function setTorch(on: boolean): void {
  torch.setAttribute('aria-pressed', String(on));
}
function showControls(info: CameraInfo): void {
  $('camera-controls').hidden = !info.torch && !info.zoom;
  torch.hidden = !info.torch;
  setTorch(false);
  $('zoom-field').hidden = !info.zoom;
  if (info.zoom) {
    zoom.min = String(info.zoom.min);
    zoom.max = String(info.zoom.max);
    zoom.step = String(info.zoom.step || 'any');
    zoom.value = String(info.zoom.value);
  }
}
torch.addEventListener('click', async () => {
  const on = torch.getAttribute('aria-pressed') !== 'true';
  if (await camera.apply({ torch: on })) setTorch(on);
});
zoom.addEventListener('input', () => void camera.apply({ zoom: zoom.valueAsNumber }));

async function startCamera(): Promise<void> {
  const current = ++session;
  toggle.disabled = true;
  showInfo(status, () => t('Kamera wird gestartet …', 'Starting camera …'));
  stage.hidden = false;
  video.hidden = false;
  overlay.getContext('2d')!.clearRect(0, 0, overlay.width, overlay.height);
  try {
    const info = await camera.start(deviceSelect.value, Number(resolutionSelect.value), () =>
      stopCamera(() => t('Die Verbindung zur Kamera ist abgebrochen.', 'The connection to the camera was lost.')),
    );
    if (current !== session) return;
    source = `${info.label} ${info.width}x${info.height}`;
    $('toggle-label').textContent = toggleLabel();
    showControls(info);
    void keepAwake(true);
    // Am PC zeigt die Auswahl, welche Webcam läuft; am Handy bleibt „Rückkamera“ stehen.
    void refreshDevices(touch.matches ? deviceSelect.value : info.deviceId);
    void scanLoop(current);
  } catch (e) {
    if (current !== session) return;
    stopCamera();
    showError(status, () => cameraError(e));
  } finally {
    toggle.disabled = false;
  }
}

async function scanLoop(current: number): Promise<void> {
  const times: number[] = [];
  while (current === session) {
    await new Promise<void>((resolve) => {
      video.requestVideoFrameCallback(() => resolve());
      // Beim Stoppen kommt kein Bild mehr, die Schleife soll trotzdem enden.
      setTimeout(resolve, 1000);
    });
    if (current !== session) return;
    if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) continue;
    try {
      const bitmap = await createImageBitmap(video);
      const { width, height } = bitmap;
      const { detections, ms } = await decoder.decode(bitmap, thorough.checked);
      if (current !== session) return;
      drawDetections(width, height, detections);
      const { ok, failed } = collect(detections);
      // Mit dem letzten nötigen Code schaltet sich die Kamera ab.
      if (current !== session) return;
      times.push(ms);
      if (times.length > 10) times.shift();
      const mean = times.reduce((a, b) => a + b, 0) / times.length;
      showInfo(status, () =>
        ok
          ? t(`Im Bild: ${ok} gelesen${failed ? `, ${failed} noch nicht lesbar` : ''}.`, `In view: ${ok} read${failed ? `, ${failed} not readable yet` : ''}.`)
          : failed
            ? t('Code erkannt, aber noch nicht lesbar. Näher herangehen und ruhig halten.', 'Code found, but not readable yet. Move closer and hold still.')
            : t('Kein Code im Bild.', 'No code in view.'),
      );
      cameraInfo.hidden = false;
      showInfo(cameraInfo, () => `${width} × ${height}, ${Math.round(mean)} ms ${t('pro Bild', 'per frame')}`);
    } catch (e) {
      if (current !== session) return;
      stopCamera();
      showError(status, () => `${t('Erkennung abgebrochen', 'Recognition stopped')}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}

toggle.addEventListener('click', () => (camera.running ? stopCamera() : void startCamera()));
for (const select of [deviceSelect, resolutionSelect]) {
  select.addEventListener('change', () => {
    if (camera.running) void startCamera();
  });
}

interface ScanImage {
  bitmap: ImageBitmap;
  name: string;
}

/** Ein Foto ergibt ein Bild, ein PDF eines pro Seite. */
async function* imagesOf(file: File): AsyncGenerator<ScanImage> {
  if (!isPdf(file)) {
    yield { bitmap: await fitBitmap(await createImageBitmap(file)), name: file.name };
    return;
  }
  for await (const { bitmap, number, count } of pdfPages(file)) {
    yield { bitmap, name: `${file.name} ${t('Seite', 'page')} ${number}/${count}` };
  }
}

for (const input of [filesInput, $<HTMLInputElement>('photo')]) {
  input.addEventListener('change', () => {
    const files = [...(input.files ?? [])];
    input.value = '';
    void scanFiles(files);
  });
}
onDrop($('scan-drop'), (files) => void scanFiles(files));

async function scanFiles(files: File[]): Promise<void> {
  if (!files.length) return;
  stopCamera(() =>
    t(`Werte ${files.length} ${files.length === 1 ? 'Datei' : 'Dateien'} aus …`, `Reading ${files.length} ${files.length === 1 ? 'file' : 'files'} …`),
  );
  const current = session;
  let total = 0;
  let images = 0;
  const broken: string[] = [];
  for (const file of files) {
    try {
      for await (const { bitmap, name } of imagesOf(file)) {
        try {
          if (current !== session) return;
          showInfo(status, () => t(`Werte ${name} aus …`, `Reading ${name} …`));
          const { width, height } = bitmap;
          const { detections } = await decoder.decode(await createImageBitmap(bitmap), thorough.checked);
          if (current !== session) return;
          source = `${name} ${width}x${height}`;
          stage.hidden = false;
          video.hidden = true;
          drawDetections(width, height, detections, bitmap);
          total += collect(detections).ok;
          images++;
        } finally {
          bitmap.close();
        }
      }
    } catch (e) {
      broken.push(isPdf(file) ? `${file.name} (${pdfError(e)})` : file.name);
    }
    if (current !== session) return;
  }
  const message = () =>
    t(
      `${total} ${total === 1 ? 'Code' : 'Codes'} in ${images} ${images === 1 ? 'Bild' : 'Bildern'} gelesen.`,
      `${total} ${total === 1 ? 'code' : 'codes'} read in ${images} ${images === 1 ? 'image' : 'images'}.`,
    );
  if (broken.length) showError(status, () => `${message()} ${t('Nicht oder nicht vollständig auswertbar', 'Not or not completely readable')}: ${broken.join(', ')}.`);
  else showInfo(status, message);
}

navigator.mediaDevices?.addEventListener('devicechange', () => void refreshDevices(deviceSelect.value));
void refreshDevices('');
updatePlanInfo();
resetResults();
remember('resolution', 'thorough', 'theme');
$('theme').addEventListener('change', () => window.dispatchEvent(new Event('themechange')));
$('insecure').hidden = window.isSecureContext;
stopCamera();
const languageSelect = $<HTMLSelectElement>('language');
languageSelect.replaceChildren(...Object.entries(LANGUAGES).map(([value, name]) => new Option(name, value)));
languageSelect.value = language();
languageSelect.addEventListener('change', () => setLanguage(languageSelect.value as Language));
onLanguage(() => {
  addChecks($('modules'), MODULES_UM, checkedValues($('modules')), formatMm);
  renderResults();
  $('toggle-label').textContent = toggleLabel();
  void refreshDevices(deviceSelect.value);
});
initSave(decoder);

// --- Navigation ------------------------------------------------------------

// Neben die Fläche gezogene Dateien soll der Browser nicht öffnen.
for (const type of ['dragover', 'drop'] as const) window.addEventListener(type, (e) => e.preventDefault());

const VIEWS = ['uebersicht', 'erstellen', 'wiederherstellen', 'einstellungen'];
function showView(): void {
  const wanted = location.hash.slice(1);
  const view = VIEWS.includes(wanted) ? wanted : 'uebersicht';
  for (const name of VIEWS) $(`view-${name}`).hidden = name !== view;
  for (const link of document.querySelectorAll('.sidebar a:not(.brand)')) {
    if (link.getAttribute('href') === `#${view}`) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  // Auch während der Frage nach der Erlaubnis, sonst liefe die Kamera unbemerkt an.
  if (view !== 'wiederherstellen' && (camera.running || toggle.disabled)) stopCamera();
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', showView);
showView();
