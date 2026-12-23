import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'io.github.gggrim.qrarchive',
  appName: 'QR-archive',
  webDir: 'dist',
  plugins: {
    SystemBars: {
      // The top and bottom bars of the app are dark in every colour scheme, so the status bar icons are light.
      style: 'DARK',
    },
  },
  android: {
    // Everything is served from the app itself; plain HTTP is never needed.
    allowMixedContent: false,
  },
};

export default config;
