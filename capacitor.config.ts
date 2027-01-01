import { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'sv.cercasv.app',
  appName: 'CercaSV',
  webDir: 'www',
  server: {
    url: 'https://cercasv.pages.dev',
    cleartext: false,
    allowNavigation: ['cercasv.pages.dev']
  },
  android: {
    allowMixedContent: false
  }
};

export default config;
