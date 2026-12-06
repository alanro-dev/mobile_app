import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.yourcompany.zzzapp',
  appName: 'frontend',
  webDir: 'www',
  server: {
    cleartext: true
  },
  android: {
    allowMixedContent: true,
  },
};

export default config;
