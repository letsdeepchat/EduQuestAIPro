/**
 * Native (Android) bridge for the Capacitor build.
 *
 * The web app relies on several browser APIs that the Android System WebView
 * does not implement (Web Speech API, Notification API, `<a download>`,
 * `navigator.share` with files, popup-based OAuth). Rather than forking every
 * component, we expose a few small helpers and install drop-in polyfills for
 * the APIs the components already call. On the web every helper falls back to
 * the original browser behaviour, so the same bundle works in both places.
 */
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { LocalNotifications } from '@capacitor/local-notifications';
import { TextToSpeech } from '@capacitor-community/text-to-speech';
import { SpeechRecognition } from '@capacitor-community/speech-recognition';

export const isNativeApp = (): boolean => {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
};

/** Public URL used in share messages (window.location is https://localhost inside the app). */
export const PUBLIC_APP_URL = 'https://ais-pre-j5hune7abfaypcbqb2do6y-416772042558.asia-east1.run.app';

export const getShareUrl = (): string =>
  isNativeApp() ? PUBLIC_APP_URL : (typeof window !== 'undefined' ? window.location.href : PUBLIC_APP_URL);

/** Open an external link in the system browser (Chrome Custom Tab on Android). */
export async function openExternal(url: string): Promise<void> {
  if (isNativeApp()) {
    await Browser.open({ url });
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

const stripDataUrl = (dataUrl: string) => dataUrl.substring(dataUrl.indexOf(',') + 1);

/**
 * Save a base64 payload to the app cache and open the Android share sheet,
 * which lets the student save to Files/Drive or send via WhatsApp, etc.
 */
async function writeAndShare(base64: string, filename: string, title: string, text?: string): Promise<void> {
  const { uri } = await Filesystem.writeFile({
    path: filename,
    data: base64,
    directory: Directory.Cache,
  });
  await Share.share({ title, text, files: [uri], dialogTitle: title });
}

/** Cross-platform replacement for `jsPDF#save`. */
export async function savePdf(pdf: { save: (name: string) => unknown; output: (type: 'datauristring') => string }, filename: string): Promise<void> {
  if (!isNativeApp()) {
    pdf.save(filename);
    return;
  }
  await writeAndShare(stripDataUrl(pdf.output('datauristring')), filename, 'EduQuestAI Report');
}

/** Cross-platform image download/share for data URLs. Returns true if handled natively. */
export async function saveImageDataUrl(dataUrl: string, filename: string, text?: string): Promise<boolean> {
  if (!isNativeApp()) return false;
  await writeAndShare(stripDataUrl(dataUrl), filename, 'EduQuestAI Score Card', text);
  return true;
}

// ---------------------------------------------------------------------------
// Polyfills
// ---------------------------------------------------------------------------

/** window.Notification backed by Android local notifications. */
function installNotificationPolyfill() {
  let permission: NotificationPermission = 'default';
  let nextId = 1;

  LocalNotifications.checkPermissions()
    .then(p => { permission = p.display === 'granted' ? 'granted' : p.display === 'denied' ? 'denied' : 'default'; })
    .catch(() => {});

  class NativeNotification {
    static get permission() { return permission; }
    static async requestPermission(): Promise<NotificationPermission> {
      try {
        const p = await LocalNotifications.requestPermissions();
        permission = p.display === 'granted' ? 'granted' : 'denied';
      } catch {
        permission = 'denied';
      }
      return permission;
    }
    onclick: (() => void) | null = null;
    constructor(title: string, options: NotificationOptions = {}) {
      LocalNotifications.schedule({
        notifications: [{ id: nextId++, title, body: options.body || '' }],
      }).catch(err => console.warn('[native] local notification failed', err));
    }
    close() { /* no-op */ }
  }

  (window as any).Notification = NativeNotification;
}

/** speechSynthesis / SpeechSynthesisUtterance backed by Android TTS. */
export function installSpeechSynthesisPolyfill() {
  class NativeUtterance {
    text: string;
    lang = 'en-US';
    rate = 1;
    pitch = 1;
    volume = 1;
    onend: (() => void) | null = null;
    onerror: ((e: unknown) => void) | null = null;
    constructor(text = '') { this.text = text; }
  }

  // Like the browser, utterances queue behind the one being spoken; the
  // Android side picks the most natural installed voice for the language.
  let pending = 0;
  let generation = 0;
  const synth = {
    speaking: false,
    speak(u: NativeUtterance) {
      const queueStrategy = pending > 0 ? 1 : 0;
      const gen = generation;
      pending++;
      synth.speaking = true;
      // Utterances flushed by cancel() settle later; they must not count against new ones.
      const settle = () => { if (gen === generation) { pending = Math.max(0, pending - 1); synth.speaking = pending > 0; } };
      TextToSpeech.speak({ text: u.text, lang: u.lang, rate: u.rate, pitch: u.pitch, volume: u.volume, queueStrategy } as any)
        .then(() => { settle(); u.onend?.(); })
        .catch(err => { settle(); u.onerror?.(err); u.onend?.(); });
    },
    cancel() { generation++; pending = 0; synth.speaking = false; TextToSpeech.stop().catch(() => {}); },
    pause() {},
    resume() {},
    getVoices() { return []; },
  };

  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
  (window as any).SpeechSynthesisUtterance = NativeUtterance;
}

/** (webkit)SpeechRecognition backed by Android's on-device recogniser. */
function installSpeechRecognitionPolyfill() {
  class NativeRecognition {
    lang = 'en-US';
    continuous = false;
    interimResults = false;
    onresult: ((e: any) => void) | null = null;
    onerror: ((e: any) => void) | null = null;
    onend: (() => void) | null = null;

    async start() {
      try {
        const { available } = await SpeechRecognition.available();
        if (!available) throw new Error('not-available');
        const perm = await SpeechRecognition.requestPermissions();
        if (perm.speechRecognition !== 'granted') throw new Error('not-allowed');
        const res = await SpeechRecognition.start({
          language: this.lang,
          maxResults: 1,
          partialResults: false,
          popup: true,
        });
        const transcript = res?.matches?.[0];
        if (transcript) {
          this.onresult?.({ results: [[{ transcript, confidence: 1 }]] });
        }
      } catch (err: any) {
        this.onerror?.({ error: err?.message || 'native-error' });
      } finally {
        this.onend?.();
      }
    }
    stop() { SpeechRecognition.stop().catch(() => {}); }
    abort() { this.stop(); }
  }

  (window as any).SpeechRecognition = NativeRecognition;
  (window as any).webkitSpeechRecognition = NativeRecognition;
}

/** Route external links (target=_blank, other origins) to the system browser. */
function installExternalLinkHandler() {
  document.addEventListener('click', (e) => {
    const anchor = (e.target as HTMLElement | null)?.closest?.('a') as HTMLAnchorElement | null;
    if (!anchor || !anchor.href || anchor.hasAttribute('download')) return;
    let url: URL;
    try { url = new URL(anchor.href); } catch { return; }
    if (url.origin === window.location.origin || !/^https?:$/.test(url.protocol)) return;
    e.preventDefault();
    Browser.open({ url: anchor.href }).catch(() => {});
  }, true);

  const originalOpen = window.open.bind(window);
  window.open = ((url?: string | URL, target?: string, features?: string) => {
    if (url && /^https?:/i.test(String(url))) {
      Browser.open({ url: String(url) }).catch(() => {});
      return null;
    }
    return originalOpen(url as any, target, features);
  }) as typeof window.open;
}

/**
 * Hardware back button: let the app handle it first (via the registered
 * handler, e.g. "go to dashboard"), otherwise minimise like a native app.
 */
let backHandler: (() => boolean) | null = null;
export const setBackButtonHandler = (fn: (() => boolean) | null) => { backHandler = fn; };

function installBackButton() {
  App.addListener('backButton', () => {
    if (backHandler && backHandler()) return;
    App.minimizeApp().catch(() => {});
  });
}

export function installNativeBridge(): void {
  if (!isNativeApp()) return;
  document.documentElement.classList.add('native-app');
  installNotificationPolyfill();
  installSpeechSynthesisPolyfill();
  installSpeechRecognitionPolyfill();
  installExternalLinkHandler();
  installBackButton();
}
