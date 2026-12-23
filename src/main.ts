import wasmUrl from 'zxing-wasm/writer/zxing_writer.wasm?url';
import { prepareZXingModule } from 'zxing-wasm/writer';
import { Capacitor } from '@capacitor/core';
import '@fontsource-variable/inter/wght.css';
import './style.css';
import { $, RestorePanel, download, initSave, onDrop, remember, showError, showInfo } from './archive-ui';
import { Camera, FRONT, cameraError, listCameras, type CameraInfo } from './camera';
import { fitBitmap } from './canvas-limit';
import type { Detection } from './decode';
import { Decoder } from './decoder';
import { LANGUAGES, decimal, initLanguage, language, onLanguage, plural, setLanguage, t, type Language } from './i18n';
import { bytesPerPage, layoutPlan, type TestPlan } from './layout';
import { createTestPdf, formatMm } from './pdf';
import { loadPrintFonts } from './print-font';
import { EC_LEVELS, byteCapacity } from './qr-spec';
import { Results } from './results';
import { isPdf, pdfError, pdfPages } from './scan-pdf';

// Without this line, zxing-wasm loads the file from a CDN.
prepareZXingModule({ overrides: { locateFile: () => wasmUrl } });

initLanguage();

const VERSIONS = [10, 15, 20, 25, 30, 35, 40];
const MODULES_UM = [250, 300, 400, 500, 600, 800, 1000];
const DEFAULT_PLAN: TestPlan = { versions: [10, 15, 20, 25, 30, 40], modulesUm: [300, 400, 500, 800], ec: 'M', copies: 1 };
const PLAN_KEY = 'testplan';

// --- Test pages -------------------------------------------------------

const ecSelect = $<HTMLSelectElement>('ec');
const copiesInput = $<HTMLInputElement>('copies');
const planInfo = $('plan-info');
const pdfButton = $<HTMLButtonElement>('make-pdf');

function loadPlan(): TestPlan {
  try {
    const p = JSON.parse(localStorage.getItem(PLAN_KEY) ?? '') as TestPlan;
    if (Array.isArray(p.versions) && Array.isArray(p.modulesUm) && EC_LEVELS.includes(p.ec) && p.copies >= 1) return p;
  } catch {
    // nothing or something unusable was stored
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
  const skipped = () => [...new Set(tooLarge.map((c) => t('V{version} at {size} mm', { version: c.version, size: formatMm(c.moduleUm) })))].join(', ');
  pdfButton.disabled = count === 0;
  showInfo(
    planInfo,
    () =>
      (count === 0
        ? t('Please choose at least one version and one module size that fit on A4.')
        : t(pages.length === 1 ? '{count} codes on {pages} A4 page.' : '{count} codes on {pages} A4 pages.', { count, pages: pages.length })) + (tooLarge.length ? ` ${t('Too large for A4, will be skipped')}: ${skipped()}.` : ''),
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
  // As long as nothing has been read, the list of results follows the selection.
  if (results.list().every((r) => r.hits === 0)) resetResults();
});
$('plan').addEventListener('submit', async (e) => {
  e.preventDefault();
  pdfButton.disabled = true;
  try {
    const pdf = await createTestPdf(readPlan(), await loadPrintFonts(), (done, total) => showInfo(planInfo, () => t('Creating code {done} of {total} …', { done, total })));
    await download(pdf, 'application/pdf', t('qr-test-pages.pdf'));
    updatePlanInfo();
  } catch (err) {
    showError(planInfo, () => `${t('The PDF could not be created')}: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    pdfButton.disabled = false;
  }
});

// --- Results --------------------------------------------------------------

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
        r.copies === 1 ? (r.read.size ? t('yes') : t('missing')) : t('{n} of {total}', { n: r.read.size, total: r.copies }),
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
    t('{read} of {total} combinations read.', { read: read.length, total: rows.length }) +
    (best
      ? ` ${t('Highest density read')}: ${t('V{version} at {size} mm', { version: best.r.version, size: formatMm(best.r.moduleUm) })}, ${decimal(best.bytes / 1000, 1)} ${t('kB per page')}.`
      : '');
  $<HTMLButtonElement>('csv').disabled = read.length === 0;
}

$('reset').addEventListener('click', resetResults);
$('csv').addEventListener('click', () =>
  download('\ufeff' + results.toCsv(source), 'text/csv;charset=utf-8', t('qr-camera-test.csv')).catch((e) =>
    showError($('summary'), () => `${t('Saving failed')}: ${e instanceof Error ? e.message : String(e)}`),
  ),
);

// --- Reading ----------------------------------------------------------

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
  stopCamera(() => t('All codes needed have been read, the camera is off.'));
  $('archives').scrollIntoView({ block: 'center' });
});
$('archives-clear').addEventListener('click', () => restore.clear());
/** Goes up with every start and stop; older loops then end themselves. */
let session = 0;
/** The camera was running when the page went into the background. */
let resumeCamera = false;

const COLORS = { ok: '#2ee6a6', foreign: '#5aa9ff', failed: '#ff6b5e' } as const;

/** Enough for display; a whole scan would take up too much memory on a phone. */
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
        ? `${d.part.repair ? t('Repair') : t('Data')} ${d.part.number}`
        : d.kind === 'foreign'
          ? t('other QR code')
          : t('unreadable');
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
      ? [new Option(t('Rear camera'), ''), new Option(t('Front camera'), FRONT)]
      : [new Option(t('Automatic'), '')]),
    ...cameras.map((c, i) => new Option(c.label || `${t('Camera')} ${i + 1}`, c.deviceId)),
  );
  deviceSelect.value = selected;
  if (deviceSelect.selectedIndex < 0) deviceSelect.value = '';
}

const toggleLabel = () => (camera.running ? t('Stop camera') : t('Start camera'));

function stopCamera(message = () => t('Camera is off.')): void {
  session++;
  if (!document.hidden) resumeCamera = false;
  camera.stop();
  stage.hidden = true;
  $('camera-controls').hidden = cameraInfo.hidden = progress.hidden = true;
  void keepAwake(false);
  $('toggle-label').textContent = toggleLabel();
  showInfo(status, message);
}

/** The screen should not turn off while scanning. */
let wakeLock: WakeLockSentinel | null = null;
async function keepAwake(on: boolean): Promise<void> {
  void wakeLock?.release();
  wakeLock = null;
  if (!on) return;
  const lock = await navigator.wakeLock?.request('screen').catch(() => null);
  if (camera.running && !wakeLock) wakeLock = lock ?? null;
  else void lock?.release();
}
/**
 * In the background, Android takes the camera away from the app anyway, and nobody should be filmed
 * unnoticed. So the camera stops with the switch to another app or tab and starts again on return.
 */
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    resumeCamera = camera.running;
    if (resumeCamera) stopCamera(() => t('Camera paused while the app was in the background.'));
  } else if (resumeCamera) {
    resumeCamera = false;
    if (location.hash === '#restore') void startCamera();
  }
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
  showInfo(status, () => t('Starting camera …'));
  stage.hidden = false;
  video.hidden = false;
  overlay.getContext('2d')!.clearRect(0, 0, overlay.width, overlay.height);
  try {
    const info = await camera.start(deviceSelect.value, Number(resolutionSelect.value), () =>
      stopCamera(() => t('The connection to the camera was lost.')),
    );
    if (current !== session) return;
    source = `${info.label} ${info.width}x${info.height}`;
    $('toggle-label').textContent = toggleLabel();
    showControls(info);
    void keepAwake(true);
    // On a PC, the selection shows which webcam is running; on a phone it stays at “Rear camera”.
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
      // After stopping there are no more frames, but the loop still has to end.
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
      // The camera turns itself off with the last code needed.
      if (current !== session) return;
      times.push(ms);
      if (times.length > 10) times.shift();
      const mean = times.reduce((a, b) => a + b, 0) / times.length;
      showInfo(status, () =>
        ok
          ? t(failed ? 'In view: {ok} read, {failed} not readable yet.' : 'In view: {ok} read.', { ok, failed })
          : failed
            ? t('Code found, but not readable yet. Move closer and hold still.')
            : t('No code in view.'),
      );
      cameraInfo.hidden = false;
      showInfo(cameraInfo, () => t('{width} × {height}, {ms} ms per frame', { width, height, ms: Math.round(mean) }));
    } catch (e) {
      if (current !== session) return;
      stopCamera();
      showError(status, () => `${t('Recognition stopped')}: ${e instanceof Error ? e.message : String(e)}`);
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

/** A photo yields one image, a PDF one per page. */
async function* imagesOf(file: File): AsyncGenerator<ScanImage> {
  if (!isPdf(file)) {
    yield { bitmap: await fitBitmap(await createImageBitmap(file)), name: file.name };
    return;
  }
  for await (const { bitmap, number, count } of pdfPages(file)) {
    yield { bitmap, name: t('{name} page {number}/{count}', { name: file.name, number, count }) };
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
  stopCamera(() => t('Reading {name} …', { name: plural(files.length, 'file', 'files') }));
  const current = session;
  let total = 0;
  let images = 0;
  const broken: string[] = [];
  for (const file of files) {
    try {
      for await (const { bitmap, name } of imagesOf(file)) {
        try {
          if (current !== session) return;
          showInfo(status, () => t('Reading {name} …', { name }));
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
  const message = () => t('{codes} read in {images}.', { codes: plural(total, 'code', 'codes'), images: plural(images, 'image', 'images') });
  if (broken.length) showError(status, () => `${message()} ${t('Not or not completely readable')}: ${broken.join(', ')}.`);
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
const addToArchive = initSave(decoder);

// --- Navigation ------------------------------------------------------------

// The browser should not open files dropped outside the drop zone.
for (const type of ['dragover', 'drop'] as const) window.addEventListener(type, (e) => e.preventDefault());

const VIEWS = ['overview', 'create', 'restore', 'settings'];
function showView(): void {
  const wanted = location.hash.slice(1);
  const view = VIEWS.includes(wanted) ? wanted : 'overview';
  for (const name of VIEWS) $(`view-${name}`).hidden = name !== view;
  for (const link of document.querySelectorAll('.sidebar a:not(.brand)')) {
    if (link.getAttribute('href') === `#${view}`) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  // Also while the permission prompt is open, otherwise the camera would start unnoticed.
  if (view !== 'restore' && (camera.running || toggle.disabled)) stopCamera();
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', showView);
showView();

if (Capacitor.isNativePlatform()) {
  /**
   * Called by MainActivity for the back button. Returns false when the app should go into the
   * background: an open dialog closes first, every other view leads back to the overview.
   */
  (window as Window & { qrArchiveBack?: () => boolean }).qrArchiveBack = () => {
    const dialog = document.querySelector<HTMLDialogElement>('dialog[open]');
    if (dialog) dialog.close();
    else if (VIEWS.includes(location.hash.slice(1)) && location.hash !== '#overview') location.replace('#overview');
    else return false;
    return true;
  };
  void import('./native-share').then(({ receiveSharedFiles }) =>
    receiveSharedFiles({
      create: (files) => {
        location.hash = '#create';
        addToArchive(files);
      },
      restore: (files) => {
        location.hash = '#restore';
        void scanFiles(files);
      },
    }),
  );
}
