/** Saving and sharing in the Android app, where blob downloads do not work. See FileExportPlugin.java. */
import { registerPlugin } from '@capacitor/core';
import { t } from './i18n';

interface FileExport {
  start(options: { name: string; type: string }): Promise<void>;
  append(options: { data: string }): Promise<void>;
  save(): Promise<{ saved: boolean }>;
  share(): Promise<void>;
}

const plugin = registerPlugin<FileExport>('FileExport');

/** A multiple of 3, so that every chunk is complete Base64 without padding in between. */
const CHUNK = 3 * 1024 * 1024;

function base64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve((reader.result as string).slice((reader.result as string).indexOf(',') + 1));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** The bridge only carries text, so large files go over in chunks instead of one huge string. */
async function transfer(blob: Blob, name: string): Promise<void> {
  await plugin.start({ name, type: blob.type || 'application/octet-stream' });
  for (let i = 0; i < blob.size; i += CHUNK) await plugin.append({ data: await base64(blob.slice(i, i + CHUNK)) });
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Asks whether to save or share the file. Resolves when the dialog is closed. */
export async function exportFile(blob: Blob, name: string): Promise<void> {
  await transfer(blob, name);
  const dialog = Object.assign(document.createElement('dialog'), { className: 'export card' });
  const title = Object.assign(document.createElement('h2'), { textContent: name });
  const status = Object.assign(document.createElement('p'), { className: 'hint', textContent: t('Save the file on this device or send it to another app.'), role: 'status' });
  const button = (text: string, className: string) => Object.assign(document.createElement('button'), { type: 'button', className: `button ${className}`, textContent: text });
  const save = button(t('Save'), 'primary');
  const share = button(t('Share'), 'outline');
  const close = button(t('Close'), '');
  const actions = Object.assign(document.createElement('div'), { className: 'actions' });
  actions.append(save, share, close);
  dialog.append(title, status, actions);
  document.body.append(dialog);

  async function run(action: () => Promise<boolean>): Promise<void> {
    for (const b of [save, share, close]) b.disabled = true;
    try {
      if (await action()) dialog.close();
    } catch (e) {
      status.className = 'error';
      status.textContent = `${t('Export failed')}: ${errorText(e)}`;
    } finally {
      for (const b of [save, share, close]) b.disabled = false;
    }
  }
  save.addEventListener('click', () => void run(async () => (await plugin.save()).saved));
  share.addEventListener('click', () => void run(async () => (await plugin.share(), true)));
  close.addEventListener('click', () => dialog.close());

  await new Promise<void>((resolve) => {
    dialog.addEventListener('close', () => resolve(), { once: true });
    dialog.showModal();
  });
  dialog.remove();
}
