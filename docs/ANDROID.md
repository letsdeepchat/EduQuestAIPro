# EduQuestAI Prep for Android

The Android app is the existing React/Vite web app packaged with
[Capacitor](https://capacitorjs.com/) (v8). One codebase serves the web and the
APK; native-only behaviour lives in `lib/native.ts`.

## Free for every student

- **No keys ship in the APK.** `npm run build:android` uses `vite build --mode android`,
  which ignores `.env` entirely. CI also greps the bundle for provider key
  patterns and fails if one is found. (An APK can be unzipped in seconds, so a
  baked-in key would be scraped and its quota drained by strangers.)
- **Bring-your-own free key.** On first launch the app opens the *AI Core*
  screen with a "100% free" guide that walks the student through getting a
  free **Google Gemini** key (AI Studio, recommended: search-grounded syllabi)
  and/or a free **Groq** key (very fast Llama / GPT-OSS). No card is needed for
  either. Keys are stored only on the device.
- Multi-key rotation (`callAI`) works unchanged, so a student can add several
  free keys and the app rolls over when one hits its daily limit.
- Progress, attempt history and analytics are stored on-device, so no account
  is required.

## What changed for native

| Web API used by the app | Android WebView status | Replacement |
| --- | --- | --- |
| `webkitSpeechRecognition` (interview voice answers) | missing | `@capacitor-community/speech-recognition` polyfill |
| `speechSynthesis` (system-voice TTS fallback) | unreliable | `@capacitor-community/text-to-speech` polyfill |
| `Notification` (48h revision reminders) | missing | `@capacitor/local-notifications` polyfill |
| `jsPDF#save`, `<a download>` (PDF report, score card) | ignored | `savePdf` / `saveImageDataUrl`: write to cache and open the share sheet |
| `navigator.share` with files | missing | `@capacitor/share` |
| `target="_blank"` links, `window.open` | opens inside app | `@capacitor/browser` (Custom Tab) |
| Firebase `signInWithPopup` | blocked in WebView | hidden on Android; app works fully offline-account |
| Hardware back button | closes app | steps back through views; confirms before leaving a test |

The polyfills are installed in `index.tsx` via `installNativeBridge()` and are a
no-op on the web.

Two pre-existing bugs fixed along the way, both of which hit free-tier users hardest:

1. After Google sign-in, the internal `EQ-AI-…` profile id was injected into the
   Gemini key pool, **replacing** the student's real Gemini key, so every AI call failed.
2. Question-illustration requests (`gemini-2.5-flash-image`, generally not in the
   free tier) went through `callAI`, so their 429 marked the student's only Gemini
   key as *exhausted* and broke text generation for the rest of the session.
   Images are now best-effort and never affect the text key.

## Build

Requirements: Node 22, JDK 21, Android SDK (platform 36).

```bash
npm ci
npm run android:apk          # build web (no keys) -> cap sync -> assembleDebug
# APK: android/app/build/outputs/apk/debug/app-debug.apk
npm run android:open         # open in Android Studio
```

## CI / distribution

`.github/workflows/android.yml` runs on every branch push:
unit tests, key-leak check, debug APK uploaded as a workflow artifact.

Pushing a tag `v*` (e.g. `v1.0.0`) also creates a GitHub Release with the APK
attached, so students can download and install it directly. If these repo
secrets are set, the release also includes a signed APK and an AAB for the Play
Store:

| Secret | Value |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | `base64 -w0 release.jks` |
| `ANDROID_KEYSTORE_PASSWORD` | keystore password |
| `ANDROID_KEY_ALIAS` | key alias |
| `ANDROID_KEY_PASSWORD` | key password |

Create a keystore once with
`keytool -genkey -v -keystore release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias eduquest`
and keep it safe: Play Store updates must be signed with the same key.

## Known limits

- Cloud exam history and Google sign-in are web-only for now (native Google
  sign-in needs a SHA-1-registered Android OAuth client in the Firebase project).
  The global percentile still works because it reads Firestore without sign-in.
- Gemini's high-quality TTS and image generation need a paid tier; the app falls
  back to the phone's TTS voice and text-only questions.
