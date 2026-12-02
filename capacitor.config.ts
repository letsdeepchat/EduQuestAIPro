import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.eduquestai.prep',
  appName: 'EduQuestAI Prep',
  webDir: 'dist',
  android: {
    // Students on budget phones: keep the WebView lean and debuggable only in debug builds.
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    LocalNotifications: {
      iconColor: '#4f46e5',
    },
  },
};

export default config;
