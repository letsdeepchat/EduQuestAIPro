import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { installNativeBridge, isNativeApp } from './lib/native';
import { initTheme } from './lib/theme';
import { afterFirstRender, beforeFirstRender } from './services/storage/boot';

// Android (Capacitor): polyfill browser APIs the System WebView lacks.
installNativeBridge();

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

// Puts back anything missing from WebView storage (Android durable copy);
// returns at once unless that copy has never been checked on this device.
beforeFirstRender().finally(() => {
  initTheme();
  ReactDOM.createRoot(rootElement).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
  document.documentElement.classList.remove('boot-dark'); // the skeleton's guess; the app's theme takes over
  afterFirstRender();
});

// Web: unregister the old service worker and drop its app-shell cache, so the
// newest code is served. Only app-shell caches are removed, by name; user data
// lives in localStorage and IndexedDB, which this never touches.
const APP_SHELL_CACHE = /^(eduquest-v\d+|workbox-precache|vite-)/;
if (!isNativeApp() && 'serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then((registrations) => {
    for (const registration of registrations) {
      registration.unregister().catch(() => {});
    }
  }).catch(() => {});
  if (window.caches) {
    caches.keys().then((names) => {
      for (const name of names) {
        if (APP_SHELL_CACHE.test(name)) caches.delete(name);
      }
    }).catch(() => {});
  }
}
