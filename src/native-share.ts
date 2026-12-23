/** Files that other apps share with the Android app. See IncomingFilesPlugin.java. */
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { appDialog, dialogButton } from './app-dialog';
import { t } from './i18n';
import { isPdf } from './scan-pdf';

interface Received {
  files: { name: string; type: string; path: string; lastModified: number }[];
  /** Names of files that could not be copied. */
  failed: string[];
}

interface IncomingFiles {
  addListener(event: 'received', listener: (received: Received) => void): Promise<PluginListenerHandle>;
  release(options: { paths: string[] }): Promise<void>;
}

const plugin = registerPlugin<IncomingFiles>('IncomingFiles');

/** The copies are served by Capacitor from https://localhost itself, which the CSP allows. */
async function load({ files }: Received): Promise<File[]> {
  try {
    return await Promise.all(
      files.map(async ({ name, type, path, lastModified }) => {
        const response = await fetch(Capacitor.convertFileSrc(path));
        if (!response.ok) throw new Error(`${name}: ${response.status}`);
        return new File([await response.blob()], name, { type, ...(lastModified > 0 ? { lastModified } : {}) });
      }),
    );
  } finally {
    void plugin.release({ paths: files.map((f) => f.path) });
  }
}

const readable = (file: File) => isPdf(file) || file.type.startsWith('image/');

export interface ShareTargets {
  create(files: File[]): void;
  restore(files: File[]): void;
}

async function showError(message: string): Promise<void> {
  const close = dialogButton(t('Close'), 'primary');
  const { dialog, status, shown } = appDialog(t('Sharing failed'), message, [close]);
  status.className = 'error';
  close.addEventListener('click', () => dialog.close());
  await shown();
}

/** Asks whether the shared files are to be backed up or read as an archive. */
async function choose(files: File[], failed: string[], targets: ShareTargets): Promise<void> {
  const names = files.map((f) => f.name).join(', ');
  const text = [t('Create a new archive from it, or read archive codes from it?'), failed.length ? t('Could not be received: {names}', { names: failed.join(', ') }) : '']
    .filter(Boolean)
    .join(' ');
  const create = dialogButton(t('Create archive'));
  const restore = dialogButton(t('Restore archive'));
  const cancel = dialogButton(t('Cancel'));
  // Scans, photos and PDFs are most likely an archive to read.
  const likely = files.every(readable) ? restore : create;
  likely.classList.add('primary');
  (likely === restore ? create : restore).classList.add('outline');
  const { dialog, shown } = appDialog(names, text, [create, restore, cancel]);
  const picked: { choice?: 'create' | 'restore' } = {};
  create.addEventListener('click', () => ((picked.choice = 'create'), dialog.close()));
  restore.addEventListener('click', () => ((picked.choice = 'restore'), dialog.close()));
  cancel.addEventListener('click', () => dialog.close());
  await shown();
  if (picked.choice) targets[picked.choice](files);
}

export function receiveSharedFiles(targets: ShareTargets): void {
  void plugin.addListener('received', async (received) => {
    try {
      const files = await load(received);
      if (files.length) await choose(files, received.failed, targets);
      else if (received.failed.length) await showError(t('Could not be received: {names}', { names: received.failed.join(', ') }));
    } catch (e) {
      await showError(`${t('Could not be received: {names}', { names: received.files.map((f) => f.name).join(', ') })} (${e instanceof Error ? e.message : String(e)})`);
    }
  });
}
