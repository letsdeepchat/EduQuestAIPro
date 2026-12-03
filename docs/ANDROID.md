# EduQuestAI Prep for Android

The Android app is the existing React/Vite web app packaged with
[Capacitor](https://capacitorjs.com/) (v8). One codebase serves the web and the
APK; native-only behaviour lives in `lib/native.ts`.

## Free for every student

- **No keys ship in the APK.** `npm run build:android` uses `vite build --mode android`,
  which ignores `.env` entirely. CI also greps the bundle for provider key
  patterns and fails if one is found. (An APK can be unzipped in seconds, so a
  baked-in key would be scraped and its quota drained by strangers.)
- **Bring your own keys, up to four providers; one is enough.** On first launch the
  app opens the *AI Core* screen with a key guide for **Google Gemini** (free tier,
  no card, recommended primary: search-grounded syllabi), **OpenRouter** (free
  models only: `openrouter/free` and `:free` ids; paid models are never listed,
  saved or called; 20 requests/min, 50/day, 1,000/day after buying 10 credits),
  **Anthropic Claude**
  and **OpenAI**. Claude and OpenAI keys need prepaid API credit. Keys are stored
  only on the device.
- **Automatic provider switching.** `withProviderFailover()` in `services/aiService.ts`
  runs every syllabus, question and interview request on the primary provider
  first; if it fails (quota or credit exhausted, invalid key, refusal, bad
  output), the same request is retried on the next provider that has a key, in
  the order Gemini, OpenRouter, Claude, OpenAI. Inside Gemini and OpenRouter it
  first tries other free models; a quota, rate limit, timeout or unavailable
  model pauses only that model (Retry clears the pauses). Key
  rotation within a provider (`callAI`) still runs first. The interview chat is
  stateless (full transcript each turn), so it can switch provider mid-interview.
- **Failover order (AI Core).** Students can set their own order of providers
  and models (move up or down, remove, add). Every request goes to the top model
  until its tokens or free limit run out, then down the list, so the student
  chooses whose tokens are used first. A removed model is never called. The top
  model is also the primary model. "Automatic" goes back to the default order.
  Saved on the device in `edu_quest_ai_priority` (`loadAIPriority` /
  `saveAIPriority` in `services/aiService.ts`).
- **Local-first practice history.** Every attempted paper (questions with
  solutions, the student's answers, questions marked for review and which ones
  were opened) is saved on the device in IndexedDB (`services/localHistory.ts`,
  localStorage fallback). Nothing is uploaded and there is no sign-in.
- **Adaptive revision.** `services/weakAreas.ts` finds concepts the student got
  wrong, skipped after opening, or answered but marked as unsure (recent papers
  weigh more; later right answers pay it back). The next paper's prompts ask for
  about a third revision questions on those concepts for the matching section;
  they show a "Revision" chip. The syllabus screen lists them under "From your
  past mistakes".
- **Look and feel.** Warm "Cloud" theme (parchment canvas `#FAF9F6`, ivory
  cards, charcoal text, terracotta `#D97757`/`#C96442` accents, sage
  `#2E7D5B`), set by remapping Tailwind palettes in `index.css`; Inter and
  Plus Jakarta Sans; the EduQuestAI emblem (`components/BrandLogo.tsx`,
  `public/logo.svg`, launcher icons). While the syllabus or the first questions
  are being written, `GenerationProgress` shows four stages and rotating tips.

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

## Gradle-free "lite" build (`android-lite/`)

`android-lite/build.sh` produces an installable APK with **only the Android SDK**
(aapt2, javac, d8, zipalign, apksigner): no Gradle, no Google Maven, no AndroidX.
It exists for environments where `dl.google.com` is unreachable, and CI builds it
alongside the Capacitor APK.

The shell (`MainActivity.java`, ~500 lines) serves the same `dist/` bundle at
`https://localhost` and implements the subset of the **Capacitor bridge protocol**
that `lib/native.ts` uses (`window.androidBridge.postMessage` in,
`Capacitor.fromNative` out, Capacitor's own `native-bridge.js` injected), so the
web code is identical in both builds. Implemented plugin methods: App
(backButton, minimizeApp), Browser.open, Filesystem.writeFile (cache dir),
Share.share (via a small read-only `FileShareProvider`), LocalNotifications
(permissions, schedule), TextToSpeech (speak/stop), SpeechRecognition (system
recognizer dialog). Edge-to-edge insets are handled for Android 15+.

```bash
ANDROID_HOME=/path/to/sdk android-lite/build.sh   # -> build/android-lite/EduQuestAI-<ver>.apk
```

It signs with a local debug key (`~/.android/eduquest-lite-debug.jks`) unless
`LITE_KEYSTORE`/`LITE_KEYSTORE_PASS`/`LITE_KEY_ALIAS` are set. Both builds use the
application id `com.eduquestai.prep`, so switching between builds signed with
different keys needs an uninstall first.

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

## Pre-built screens (1.0.9)

Every screen is assembled from fixed components; AI replies are data only.

| Screen | Components | What the AI sends |
| --- | --- | --- |
| Syllabus dashboard | `components/syllabus/` | syllabus JSON |
| Exam / practice | `components/exam/` | question JSON |
| Result | `components/result/` | exam facts (marks, negative marking, cutoff, rank analysis) as text fields |
| Review & Solutions | `components/review/` | nothing new: the saved paper and answers |
| AI Interview | `components/interview/` | one JSON turn: `feedback` (score, summary, strengths, improve), `remark`, `question`, `topic`, `guidance`, `closing` (`services/interview.ts`) |

The interview parser also accepts a fenced or plain-text reply, so a model that
ignores the format still produces a usable question.

Phone widths: the layout column stretches every screen to its width (a centred
`mx-auto` child of a flex column was otherwise sized to its widest row, which
pushed Review & Solutions and the interview past the right edge in 1.0.7–1.0.8).
Rows wrap or shrink (`min-w-0`), two-column grids use `minmax(0, 1fr)`. Checked
at 320, 360 and 412 px.

## Interviewer voice

`services/voiceEngine.ts` speaks each reply sentence by sentence.

- **Natural**: Gemini text-to-speech with the student's Gemini key
  (`services/geminiSpeech.ts`): `gemini-3.8-flash-lite-tts` via the Interactions
  API first, then `gemini-3.8-flash-tts`, `gemini-3.1-flash-tts-preview`, and the
  older `gemini-2.5-flash-preview-tts` via `generateContent`. The next sentence
  is fetched while the current one plays. The first route that works is
  remembered. On quota or network failure the device voice takes over for 10 minutes.
- **Device**: the best voice for the language (Indian English for English):
  natural / neural / online voices first, legacy robotic ones (eSpeak, desktop
  SAPI voices, novelty voices) last, at 0.97x. In the Android shell the native
  side picks the highest-quality installed voice for the locale.
- Header waveform: pause / resume while speaking, stop listening, or replay the
  question when idle. Speaker: mute. Tapping the mic or typing pauses the
  interviewer. Hands-free mode opens the mic after each question and sends what
  was heard.

## Lite shell safety

- System-bar styling runs only after `setContentView()`: `Window.getInsetsController()`
  dereferences the decor view, so calling it earlier crashes every launch on
  Android 11+ (the 1.0.7 crash).
- `onRenderProcessGone` restarts the activity instead of letting a crashed or
  killed web renderer close the app.
- An uncaught crash is recorded on the device; on the next launch the app offers
  to copy the details so they can be sent for a fix.

## Known limits

- Cloud exam history and Google sign-in are web-only for now (native Google
  sign-in needs a SHA-1-registered Android OAuth client in the Firebase project).
  The global percentile still works because it reads Firestore without sign-in.
- Image generation needs a paid Gemini tier; questions fall back to text only.
- The natural interviewer voice uses the student's Gemini text-to-speech quota;
  when it runs out the phone's best voice is used instead.
