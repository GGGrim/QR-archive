/** Interface for backing up and restoring files. */
import { Capacitor } from '@capacitor/core';
import { isTauri } from '@tauri-apps/api/core';
import { Collection, DEFAULT_QR, REPAIR_PERCENT, createArchive, type Archive, type Part, type QrType, type Restored } from './archive';
import { DEFAULT_MODULE_UM, PAPER, createArchivePdf, pageCapacity, pageCount, type PageOptions, type PaperName } from './archive-pdf';
import { decimal, language, locale, onLanguage, percentage, plural, t, translate, type Language } from './i18n';
import { formatMm } from './pdf';
import { loadPrintFonts } from './print-font';
import { EC_LEVELS, modulesPerSide, type EcLevel } from './qr-spec';
import type { Decoder } from './decoder';
import { setPngDpi, zip } from './png-zip';
import { pdfPages } from './scan-pdf';

export const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Messages are functions so that they follow when the language is switched. */
type Message = () => string;
const messages = new Map<HTMLElement, Message>();
onLanguage(() => {
  for (const [el, message] of messages) {
    if (el.isConnected) el.textContent = message();
    else messages.delete(el);
  }
});

function show(el: HTMLElement, message: Message, error: boolean): void {
  messages.set(el, message);
  const text = message();
  // Do not set unchanged messages again, a screen reader would keep announcing them.
  if (el.textContent !== text) el.textContent = text;
  el.classList.toggle('error', error);
}
export const showError = (el: HTMLElement, message: Message) => show(el, message, true);
export const showInfo = (el: HTMLElement, message: Message) => show(el, message, false);
/** In the Android and Tauri apps, resolves only once the dialog is closed, with false if the file was not saved or shared. */
export async function download(data: BlobPart, type: string, name: string): Promise<boolean> {
  const blob = new Blob([data], { type });
  if (Capacitor.isNativePlatform()) return (await import('./native-export')).exportFile(blob, name);
  if (isTauri()) return (await import('./desktop')).saveFile(blob, name);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  return true;
}

// --- Backing up ------------------------------------------------------------

const pages = (n: number) => plural(n, 'page', 'pages');

/** Reads the finished pages back. An archive must never be incomplete without anyone noticing. */
class SelfTest {
  private collection: Collection | null = null;
  constructor(
    private decoder: Decoder,
    private archive: Archive,
  ) {}

  /** Consumes the image. */
  async read(bitmap: ImageBitmap): Promise<void> {
    const { detections } = await this.decoder.decode(bitmap, true);
    for (const { part } of detections) {
      if (!part || part.id !== this.archive.id) continue;
      if (this.collection) this.collection.add(part);
      else this.collection = new Collection(part);
    }
  }

  async finish(): Promise<void> {
    const c = this.collection;
    const lost = this.archive.codes.length - (c ? c.data.size + c.repair.size : 0);
    if (lost || !c) {
      const total = this.archive.codes.length;
      throw new Error(t('Self-test: {lost} of {total} codes were not readable. Nothing was saved.', { lost, total }));
    }
    if ((await c.restore()).sha256 !== this.archive.sha256) {
      throw new Error(t('Self-test: the file came back changed. Nothing was saved.'));
    }
  }
}

async function pdfToPngs(pdf: Uint8Array<ArrayBuffer>, lang: Language, test: SelfTest, onPage: (n: number, count: number) => void) {
  const files: { name: string; data: Uint8Array<ArrayBuffer> }[] = [];
  const canvas = document.createElement('canvas');
  try {
    for await (const { bitmap, number, count, dpi } of pdfPages(new Blob([pdf]))) {
      onPage(number, count);
      try {
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
      } finally {
        bitmap.close();
      }
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error(t('Page {number} could not be saved as PNG.', { number }));
      await test.read(await createImageBitmap(blob));
      const digits = String(count).length;
      files.push({
        name: `${translate(lang, 'Page {number} of {count}', { number: String(number).padStart(digits, '0'), count })}.png`,
        data: setPngDpi(new Uint8Array(await blob.arrayBuffer()), dpi),
      });
    }
  } finally {
    canvas.width = canvas.height = 0;
  }
  return files;
}

const formatSize = (n: number) =>
  n < 1000 ? `${n} ${t('bytes')}` : `${(n < 1e6 ? n / 1e3 : n / 1e6).toLocaleString(locale(), { maximumFractionDigits: n < 1e6 ? 0 : 2 })} ${n < 1e6 ? 'kB' : 'MB'}`;

function icon(name: string): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}

/** Remembers the selection until the next start. */
export function remember(...ids: string[]): void {
  for (const id of ids) {
    const el = $<HTMLSelectElement | HTMLInputElement>(id);
    const key = `setting:${id}`;
    const box = el instanceof HTMLInputElement && el.type === 'checkbox' ? el : null;
    const saved = localStorage.getItem(key);
    if (saved !== null) {
      if (box) box.checked = saved === 'true';
      else if (el instanceof HTMLSelectElement && [...el.options].some((o) => o.value === saved)) el.value = saved;
    }
    el.addEventListener('change', () => localStorage.setItem(key, box ? String(box.checked) : el.value));
  }
}

/** Drop zone for files. */
export function onDrop(zone: HTMLElement, take: (files: File[]) => void): void {
  for (const type of ['dragenter', 'dragover']) zone.addEventListener(type, () => zone.classList.add('over'));
  zone.addEventListener('dragleave', (e) => {
    if (!zone.contains(e.relatedTarget as Node | null)) zone.classList.remove('over');
  });
  zone.addEventListener('drop', (e) => {
    zone.classList.remove('over');
    const files = [...(e.dataTransfer?.files ?? [])];
    if (files.length) take(files);
  });
}

const repairName = (percent: number) =>
  `${{ 15: t('Medium'), 30: t('High'), 50: t('Very high'), 100: t('Maximum') }[percent]} (${percentage(percent)})`;

/** Exactly as fine as the preview is displayed. Scaling down afterwards makes QR codes grainy. */
function previewDpi(paper: PaperName): number {
  const height = Math.max(420, window.innerHeight - 370) * window.devicePixelRatio;
  return (height / PAPER[paper].height) * 25.4;
}

/** Shows the real pages exactly as they will be printed. */
class Preview {
  private pages: { archive: Archive; page: number; count: number }[] = [];
  private index = 0;
  private run = 0;
  private canvas = $<HTMLCanvasElement>('preview');
  constructor(private options: () => PageOptions) {
    $('prev').addEventListener('click', () => this.go(-1));
    $('next').addEventListener('click', () => this.go(1));
    // When drawn in a hidden view, the image can stay blank.
    window.addEventListener('hashchange', () => {
      if (location.hash === '#create') void this.render();
    });
    let timer = 0;
    let width = window.innerWidth;
    window.addEventListener('resize', () => {
      // On phones, the address bar alone changes the height while scrolling.
      if (window.innerWidth === width) return;
      width = window.innerWidth;
      clearTimeout(timer);
      timer = window.setTimeout(() => void this.render(), 250);
    });
  }

  show(archives: Archive[]): void {
    const cover = this.options().cover;
    this.pages = archives.flatMap((archive) => {
      const count = pageCount(archive, this.options());
      return Array.from({ length: count }, (_, i) => ({ archive, page: i + 1, count }));
    });
    // A page with codes says more than the cover sheet.
    this.index = cover && this.pages.length > 1 ? 1 : 0;
    void this.render();
  }

  private go(step: number): void {
    this.index = Math.min(this.pages.length - 1, Math.max(0, this.index + step));
    void this.render();
  }

  private async render(): Promise<void> {
    const current = ++this.run;
    const entry = this.pages[this.index];
    $('preview-empty').hidden = !!entry;
    $('pager').hidden = !entry;
    if (!entry) {
      this.canvas.hidden = true;
      $('preview-name').textContent = '';
      return;
    }
    $('page-number').textContent = `${this.index + 1} / ${this.pages.length}`;
    $<HTMLButtonElement>('prev').disabled = this.index === 0;
    $<HTMLButtonElement>('next').disabled = this.index === this.pages.length - 1;
    this.canvas.classList.add('stale');
    const label = () => t('{name}, page {page} of {count}', { name: entry.archive.name, page: entry.page, count: entry.count });
    try {
      const pdf = await createArchivePdf(entry.archive, { ...this.options(), onlyPage: entry.page }, await loadPrintFonts());
      if (current !== this.run) return;
      for await (const { bitmap } of pdfPages(new Blob([pdf]), previewDpi(this.options().paper))) {
        if (current === this.run) {
          this.canvas.width = bitmap.width;
          this.canvas.height = bitmap.height;
          this.canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
          this.canvas.style.width = `${bitmap.width / window.devicePixelRatio}px`;
          this.canvas.hidden = false;
          this.canvas.classList.remove('stale');
          this.canvas.setAttribute('aria-label', `${t('Preview')}: ${label()}`);
          showInfo($('preview-name'), label);
        }
        bitmap.close();
      }
    } catch (e) {
      if (current === this.run) showError($('preview-name'), () => `${t('No preview available')}: ${errorText(e)}`);
    }
  }
}

interface Entry {
  file: File;
  /** Finished archives per repair share and code type, to avoid recalculating after every change. */
  cache: Map<string, Archive>;
  error: string;
}

const QR_VERSIONS = [10, 15, 20, 25, 30, 35, 40];
const QR_MODULES_UM = [300, 400, 500, 600, 800];
const EC_PERCENT: Record<EcLevel, number> = { L: 7, M: 15, Q: 25, H: 30 };
const markDefault = (option: string, isDefault: boolean) => (isDefault ? t('{option} – default', { option }) : option);

/** Returns the function that adds files, for files shared from other apps. */
export function initSave(decoder: Decoder): (files: File[]) => void {
  const input = $<HTMLInputElement>('save-files');
  const paper = $<HTMLSelectElement>('paper');
  const output = $<HTMLSelectElement>('output');
  const repair = $<HTMLSelectElement>('repair');
  const cover = $<HTMLInputElement>('cover');
  const archiveLanguage = $<HTMLSelectElement>('archive-language');
  const version = $<HTMLSelectElement>('qr-version');
  const moduleSize = $<HTMLSelectElement>('qr-module');
  const ec = $<HTMLSelectElement>('qr-ec');
  const button = $<HTMLButtonElement>('save');
  const list = $('selection-list');
  const info = $('save-info');
  repair.replaceChildren(...REPAIR_PERCENT.map((p) => new Option(repairName(p), String(p))));
  paper.replaceChildren(...Object.keys(PAPER).map((p) => new Option(p, p)));
  version.replaceChildren(...QR_VERSIONS.map((v) => new Option('', String(v))));
  moduleSize.replaceChildren(...QR_MODULES_UM.map((m) => new Option('', String(m))));
  ec.replaceChildren(...EC_LEVELS.map((l) => new Option('', l)));
  version.value = String(DEFAULT_QR.version);
  moduleSize.value = String(DEFAULT_MODULE_UM);
  ec.value = DEFAULT_QR.ec;
  function nameQrOptions(): void {
    for (const o of version.options) o.text = markDefault(`${o.value} (${modulesPerSide(Number(o.value))} × ${modulesPerSide(Number(o.value))})`, Number(o.value) === DEFAULT_QR.version);
    for (const o of moduleSize.options) o.text = markDefault(`${formatMm(Number(o.value))} mm`, Number(o.value) === DEFAULT_MODULE_UM);
    for (const o of ec.options) o.text = markDefault(`${o.value} (${percentage(EC_PERCENT[o.value as EcLevel])})`, o.value === DEFAULT_QR.ec);
  }
  nameQrOptions();
  // Follows the language of the interface until someone chooses otherwise.
  archiveLanguage.value = language();
  remember('paper', 'output', 'repair', 'cover', 'archive-language', 'qr-version', 'qr-module', 'qr-ec');

  let entries: Entry[] = [];
  let archives: Archive[] = [];
  let busy = false;
  /** Goes up with every change; older calculations discard their result. */
  let run = 0;
  const options = (): PageOptions => ({ paper: paper.value as PaperName, cover: cover.checked, date: new Date(), language: archiveLanguage.value as Language, moduleUm: Number(moduleSize.value) });
  const qr = (): QrType => ({ version: Number(version.value), ec: ec.value as EcLevel });

  function showCapacity(): void {
    const percent = Number(repair.value);
    const { codes, perCode, data } = pageCapacity(paper.value as PaperName, qr(), Number(moduleSize.value), percent);
    $('capacity').textContent = `${decimal(data / 1000, 1)} ${t('kB per page')}`;
    $('capacity-detail').textContent = t('{paper}: {codes} of {bytes} bytes, minus {percent} for repair codes', {
      paper: paper.value,
      codes: plural(codes, 'code', 'codes'),
      bytes: perCode.toLocaleString(locale()),
      percent: percentage(percent),
    });
    $('qr-warning').hidden = Number(moduleSize.value) >= DEFAULT_MODULE_UM;
  }
  showCapacity();
  const preview = new Preview(options);

  function renderList(): void {
    $('selection').hidden = !entries.length;
    $('selection-title').textContent = `${t('Selected files')} (${entries.length})`;
    list.replaceChildren(
      ...entries.map((entry) => {
        const { file, error } = entry;
        const li = document.createElement('li');
        const type = Object.assign(document.createElement('span'), { className: 'filetype', ariaHidden: 'true' });
        const extension = /\.([^.]{1,4})$/.exec(file.name)?.[1] ?? '';
        type.append(icon('file'), Object.assign(document.createElement('b'), { textContent: extension.toUpperCase() }));
        const text = document.createElement('div');
        text.append(
          Object.assign(document.createElement('div'), { className: 'name', textContent: file.name, title: file.name }),
          Object.assign(document.createElement('small'), { className: error ? 'error' : '', textContent: error || formatSize(file.size) }),
        );
        const remove = Object.assign(document.createElement('button'), { type: 'button', className: 'icon', ariaLabel: t('Remove {name}', { name: file.name }), disabled: busy });
        remove.append(icon('trash'));
        remove.addEventListener('click', () => {
          entries = entries.filter((e) => e !== entry);
          void prepare();
        });
        li.append(type, text, remove);
        return li;
      }),
    );
  }

  function describe(status = true): void {
    const o = options();
    const count = archives.reduce((n, a) => n + pageCount(a, o), 0);
    const codes = archives.reduce((n, a) => n + a.codes.length, 0);
    const size = archives.reduce((n, a) => n + a.size, 0);
    $('totals').hidden = !archives.length;
    $('total-files').textContent = plural(archives.length, 'file', 'files');
    $('total-size').textContent = `${t('Total size')}: ${formatSize(size)}`;
    $('total-pages').textContent = pages(count);
    $('total-codes').textContent = `${o.paper}, ${plural(codes, 'code', 'codes')}`;
    const one = archives.length < 2;
    const format = output.value.toUpperCase();
    $('save-label').textContent = one ? t('Create archive as {format}', { format }) : t('Create {count} archives as {format}', { count: archives.length, format });
    button.disabled = busy || !archives.length;
    if (!status) return;
    const some = archives.length > 0;
    showInfo(info, () =>
      some
        ? `${pages(count)} · ${o.paper}${one ? '' : ` · ${t('one document per file')}`}`
        : t('No file selected yet.'),
    );
  }

  async function prepare(): Promise<void> {
    const current = ++run;
    const percent = Number(repair.value);
    const type = qr();
    const key = `${percent}/${type.version}/${type.ec}`;
    button.disabled = true;
    renderList();
    if (entries.length) showInfo(info, () => t('Preparing files …'));
    const ready: Archive[] = [];
    for (const entry of entries) {
      let archive = entry.cache.get(key);
      if (!archive) {
        const { file } = entry;
        entry.error = '';
        try {
          const data = new Uint8Array(await file.arrayBuffer());
          archive = await createArchive({ name: file.name, mtime: Math.floor(file.lastModified / 1000), data }, percent, type);
          entry.cache.set(key, archive);
        } catch (e) {
          // Folders and files deleted in the meantime cannot be read.
          entry.error = e instanceof DOMException ? t('Not readable, will be skipped.') : errorText(e);
        }
        if (current !== run) return;
      }
      if (archive) ready.push(archive);
    }
    archives = ready;
    renderList();
    describe();
    preview.show(archives);
  }

  function add(files: File[]): void {
    if (busy) return;
    const same = (a: File, b: File) => a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;
    for (const file of files) if (!entries.some((e) => same(e.file, file))) entries.push({ file, cache: new Map(), error: '' });
    void prepare();
  }

  input.addEventListener('change', () => {
    const files = [...(input.files ?? [])];
    input.value = '';
    add(files);
  });
  onDrop($('save-drop'), add);
  for (const el of [paper, repair, version, moduleSize, ec]) el.addEventListener('change', showCapacity);
  for (const el of [repair, version, ec]) el.addEventListener('change', () => void prepare());
  output.addEventListener('change', () => describe());
  for (const el of [paper, cover, archiveLanguage, moduleSize]) {
    el.addEventListener('change', () => {
      describe();
      preview.show(archives);
    });
  }

  onLanguage(() => {
    [...repair.options].forEach((o) => (o.text = repairName(Number(o.value))));
    nameQrOptions();
    showCapacity();
    renderList();
    describe(false);
    if (localStorage.getItem('setting:archive-language') === null && !busy) {
      archiveLanguage.value = language();
      preview.show(archives);
    }
  });

  function setBusy(value: boolean): void {
    busy = value;
    for (const c of [input, paper, output, repair, cover, archiveLanguage, version, moduleSize, ec, button]) c.disabled = value;
    renderList();
  }

  $('save-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy || !archives.length) return;
    const o = options();
    const png = output.value === 'png';
    setBusy(true);
    const skipped: string[] = [];
    try {
      const fonts = await loadPrintFonts();
      for (const a of archives) {
        const pdf = await createArchivePdf(a, o, fonts, (done, total) => showInfo(info, () => t('{name}: Code {done} of {total} …', { name: a.name, done, total })));
        const test = new SelfTest(decoder, a);
        if (!png) {
          for await (const { bitmap, number, count } of pdfPages(new Blob([pdf]))) {
            showInfo(info, () => t('{name}: Checking page {number} of {count} …', { name: a.name, number, count }));
            await test.read(bitmap);
          }
          await test.finish();
          if (!(await download(pdf, 'application/pdf', `${a.name}.qr.pdf`))) skipped.push(a.name);
          continue;
        }
        const images = await pdfToPngs(pdf, o.language, test, (number, count) =>
          showInfo(info, () => t('{name}: Image {number} of {count} …', { name: a.name, number, count })),
        );
        await test.finish();
        const exported =
          images.length === 1
            ? await download(images[0]!.data, 'image/png', `${a.name}.qr.png`)
            : await download(zip(images, o.date), 'application/zip', `${a.name}.qr.zip`);
        if (!exported) skipped.push(a.name);
      }
      if (skipped.length) showInfo(info, () => t('Not saved or shared: {files}.', { files: skipped.join(', ') }));
      else showInfo(info, () => t('Export finished, all codes were read back as a check. Choose “Actual size” or 100% when printing.'));
    } catch (err) {
      showError(info, () => `${t('Export failed')}: ${errorText(err)}`);
    } finally {
      setBusy(false);
    }
  });
  void prepare();
  return add;
}

// --- Restoring ---------------------------------------------------------------

/** File name without path and control characters; the content of the paper is not trustworthy. */
export function safeName(name: string, fallback: string): string {
  const clean = name.replace(/^.*[/\\]/, '').replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '').trim();
  return clean === '' || clean === '.' || clean === '..' ? fallback : clean;
}

export class RestorePanel {
  private items = new Map<string, { collection: Collection; el: HTMLElement; done: boolean }>();
  /** With every new code, onProgress learns how many of the codes needed have been read. */
  constructor(
    private root: HTMLElement,
    private onProgress: (read: number, total: number, allDone: boolean) => void,
  ) {
    this.clear();
  }

  clear(): void {
    this.items.clear();
    const hint = Object.assign(document.createElement('p'), { className: 'hint' });
    this.root.replaceChildren(hint);
    showInfo(hint, () => t('No archive codes read yet. As soon as codes are recognised, this shows what is still missing.'));
  }

  add(part: Part): void {
    const key = Collection.key(part);
    let item = this.items.get(key);
    if (!item) {
      if (!this.items.size) this.root.replaceChildren();
      const el = document.createElement('div');
      el.className = 'archive';
      this.root.append(el);
      item = { collection: new Collection(part), el, done: false };
      this.items.set(key, item);
    } else if (!item.collection.add(part)) return;
    if (item.done) return;
    this.render(item);
    const { dataCount } = part;
    this.onProgress(dataCount - Math.min(dataCount, item.collection.needed), dataCount, [...this.items.values()].every((i) => i.done));
  }

  private render(item: { collection: Collection; el: HTMLElement; done: boolean }): void {
    const { collection: c, el } = item;
    const { id, dataCount, repairCount } = c.first;
    const title = Object.assign(document.createElement('strong'), { textContent: `Backup ${id}` });
    const state = document.createElement('p');
    const progress = Object.assign(document.createElement('progress'), {
      max: dataCount,
      value: dataCount - Math.min(dataCount, c.needed),
      ariaLabel: t('Progress'),
    });
    el.replaceChildren(title, progress, state);
    const [data, repair] = [c.data.size, c.repair.size];
    const read = () => t('{data} of {dataCount} data codes and {repair} of {repairCount} repair codes read.', { data, dataCount, repair, repairCount });
    if (c.needed) {
      const missing = c.missing;
      const { needed } = c;
      const rest = missing.length - 12;
      const start = missing.slice(0, 12).join(', ');
      const list = () => (rest > 0 ? t('{list} and {count} more', { list: start, count: rest }) : start);
      showInfo(state, () => `${read()} ${t('At least {needed} more needed. Unread data codes: {list}.', { needed, list: list() })}`);
      return;
    }
    item.done = true;
    showInfo(state, () => `${read()} ${t('Assembling the file …')}`);
    c.restore().then(
      (file) => this.finish(el, state, file, id, c.missing.length),
      (e) => showError(state, () => `${t('Restoring failed')}: ${errorText(e)}`),
    );
  }

  private finish(el: HTMLElement, state: HTMLElement, file: Restored, id: string, repaired: number): void {
    const name = safeName(file.name, id);
    showInfo(
      state,
      () =>
        t('{name}, {size} bytes, complete and verified.', { name, size: file.data.length.toLocaleString(locale()) }) +
        (repaired ? ` ${t('{codes} recalculated.', { codes: plural(repaired, 'missing code was', 'missing codes were') })}` : '') +
        ` SHA-256: ${file.sha256}`,
    );
    const button = Object.assign(document.createElement('button'), { type: 'button', className: 'button primary' });
    showInfo(button, () => t('Save file'));
    button.addEventListener('click', () =>
      download(file.data, 'application/octet-stream', name).catch((e) => showError(state, () => `${t('Saving failed')}: ${errorText(e)}`)),
    );
    el.append(button);
  }
}
