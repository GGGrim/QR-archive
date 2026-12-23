/** Saving and sharing in the Android app, where blob downloads do not work. See FileExportPlugin.java. */
import { registerPlugin } from '@capacitor/core';
import { appDialog, dialogButton } from './app-dialog';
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

/**
 * Asks whether to save or share the file. Resolves when the dialog is closed, with false if the file was
 * neither saved nor shared. Android does not tell whether an app was chosen in the share sheet.
 */
export async function exportFile(blob: Blob, name: string): Promise<boolean> {
  await transfer(blob, name);
  const save = dialogButton(t('Save'), 'primary');
  const share = dialogButton(t('Share'), 'outline');
  const close = dialogButton(t('Close'));
  const { dialog, status, shown } = appDialog(name, t('Save the file on this device or send it to another app.'), [save, share, close]);

  let exported = false;
  let running = Promise.resolve();
  async function run(action: () => Promise<boolean>): Promise<void> {
    for (const b of [save, share, close]) b.disabled = true;
    try {
      if (await action()) {
        exported = true;
        dialog.close();
      }
    } catch (e) {
      status.className = 'error';
      status.textContent = `${t('Export failed')}: ${errorText(e)}`;
    } finally {
      for (const b of [save, share, close]) b.disabled = false;
    }
  }
  save.addEventListener('click', () => (running = run(async () => (await plugin.save()).saved)));
  share.addEventListener('click', () => (running = run(async () => (await plugin.share(), true))));
  close.addEventListener('click', () => dialog.close());
  await shown();
  // The back button can close the dialog while the file is still being written.
  await running;
  return exported;
}
