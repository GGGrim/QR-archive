import basicSsl from '@vitejs/plugin-basic-ssl';
import { defineConfig } from 'vitest/config';

export default defineConfig(({ mode }) => ({
  // Ohne HTTPS geben Handybrowser die Kamera im WLAN nicht frei. Zertifikat selbst signiert.
  plugins: mode === 'handy' ? [basicSsl()] : [],
  base: './',
  worker: { format: 'es' },
  // Vite findet diese Pakete sonst erst beim ersten Einlesen und lädt dann die Seite neu.
  optimizeDeps: { include: ['zxing-wasm/reader', 'pdfjs-dist'] },
  // Feste Adresse: Die Kamerafreigabe im Browser hängt an Host und Port.
  server: { host: 'localhost', port: 5173, strictPort: true },
  preview: { host: 'localhost', port: 4173, strictPort: true },
  test: { testTimeout: 60_000 },
}));
