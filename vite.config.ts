import basicSsl from '@vitejs/plugin-basic-ssl';
import { defineConfig } from 'vitest/config';

export default defineConfig(({ mode }) => ({
  // Without HTTPS, phone browsers do not allow camera access over Wi-Fi. Self-signed certificate.
  plugins: mode === 'phone' ? [basicSsl()] : [],
  base: './',
  worker: { format: 'es' },
  // Otherwise Vite only discovers these packages on the first read and then reloads the page.
  optimizeDeps: { include: ['zxing-wasm/reader', 'pdfjs-dist'] },
  // Fixed address: the browser ties camera permission to host and port.
  server: { host: 'localhost', port: 5173, strictPort: true },
  preview: { host: 'localhost', port: 4173, strictPort: true },
  test: { testTimeout: 60_000 },
}));
