import basicSsl from '@vitejs/plugin-basic-ssl';
import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';

/** The Tauri app talks to its native part through these addresses. They never leave the computer. */
const allowTauri: Plugin = {
  name: 'allow-tauri',
  transformIndexHtml: (html) => {
    const changed = html.replace("default-src 'self';", "default-src 'self'; connect-src 'self' ipc: http://ipc.localhost;");
    if (changed === html) throw new Error('Content Security Policy not found in index.html');
    return changed;
  },
};

export default defineConfig(({ mode }) => ({
  // Without HTTPS, phone browsers do not allow camera access over Wi-Fi. Self-signed certificate.
  plugins: mode === 'phone' ? [basicSsl()] : mode === 'tauri' ? [allowTauri] : [],
  build: mode === 'tauri' ? { outDir: 'desktop/tauri/web', emptyOutDir: true } : {},
  base: './',
  worker: { format: 'es' },
  // Otherwise Vite only discovers these packages on the first read and then reloads the page.
  optimizeDeps: { include: ['zxing-wasm/reader', 'pdfjs-dist'] },
  // Fixed address: the browser ties camera permission to host and port.
  server: { host: 'localhost', port: 5173, strictPort: true },
  preview: { host: 'localhost', port: 4173, strictPort: true },
  test: { testTimeout: 60_000 },
}));
