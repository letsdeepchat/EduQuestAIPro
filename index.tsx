
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { installNativeBridge, isNativeApp } from './lib/native';
import { initTheme } from './lib/theme';

// Android (Capacitor): polyfill browser APIs the System WebView lacks.
installNativeBridge();
initTheme();

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// Unregister Service Workers to bypass stale local cache and guarantee live updates
if (!isNativeApp() && 'serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then((registrations) => {
    for (const registration of registrations) {
      registration.unregister().then(() => {
        console.log('Stale service worker successfully unregistered.');
      });
    }
  });
  
  // Also clear caches to ensure fresh visual code serves instantly
  if (window.caches) {
    caches.keys().then((names) => {
      for (const name of names) {
        caches.delete(name);
      }
    });
  }
}
