import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'io.github.gggrim.qrarchive',
  appName: 'QR-archive',
  webDir: 'dist',
  android: {
    // Everything is served from the app itself; plain HTTP is never needed.
    allowMixedContent: false,
  },
};

export default config;
