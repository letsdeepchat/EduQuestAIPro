# EduQuestAI for Android

The Android app is the existing React/Vite web app packaged with
[Capacitor](https://capacitorjs.com/) (v8). One codebase serves the web and the
APK; native-only behaviour lives in `lib/native.ts`.

## Free for every student

- **No keys ship in the APK.** `npm run build:android` uses `vite build --mode android`,
  which ignores `.env` entirely. CI also greps the bundle for provider key
  patterns and fails if one is found. (An APK can be unzipped in seconds, so a
  baked-in key would be scraped and its quota drained by strangers.)
- **Bring your own keys, up to four providers; one is enough.** On first launch the
  app opens *Configure AI Core*: one **Select Provider** dropdown shows only that
  provider's steps, Get key link, key field and model (`components/aicore/`).
  **OpenRouter** comes first (free models only, NVIDIA Nemotron at the top:
  `nvidia/nemotron-3.5-super-vl:free`, `nvidia/nemotron-3-ultra-550b-a55b:free`,
  `nvidia/nemotron-3.5-lightning:free`, then `openrouter/free`; paid models are
  never listed, saved or called; 20 requests/min, 50/day, 1,000/day after buying
  10 credits), then **Google Gemini** (free tier, no card), then the paid backups
  **OpenAI** (GPT-5 mini) and **Anthropic Claude** (Haiku 5.5), which need prepaid
  API credit. Keys are stored only on the device (`localStorage`), masked as
  `••••••••` with an eye toggle, and never logged. "Failover order" and "API key
  management" are collapsible sections.
- **Automatic provider switching.** `withProviderFailover()` in `services/aiService.ts`
  runs every syllabus, question and interview request on the primary provider
  first; if it fails (quota or credit exhausted, invalid key, refusal, bad
  output), the same request is retried on the next provider that has a key, in
  the order OpenRouter, Gemini, OpenAI, Claude. Inside OpenRouter it first tries
  up to 10 free models (Nemotron first), then Gemini's free models. There is no
  wait between models; a quota, rate limit, timeout or unavailable model is
  skipped for now, and if every model is resting the next request simply tries
  them all again, so the student is never locked out or shown a cooldown. Key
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
| `webkitSpeechRecognition` (interview voice answers) | missing | not used since 1.0.10: in-app recorder (`getUserMedia` + `MediaRecorder`); the shell grants the WebView microphone after the Android permission |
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
- Header waveform: pause / resume while speaking, stop recording, or replay the
  question when idle. Speaker: mute. Tapping Record or typing stops the
  interviewer at once. Hands-free mode starts recording after each question.

## Voice answers (1.0.10)

- **Recorder** (`services/voiceRecorder.ts`, `components/interview/RecorderPanel.tsx`):
  the microphone is recorded with `MediaRecorder` until the student taps Stop
  (no silence cut-off; 3 minute limit), with a live waveform from an
  `AnalyserNode`, a timer and a discard button. The recording is converted to
  16 kHz mono WAV.
- **Transcription and tidy-up** (`services/transcribe.ts`): OpenRouter's free
  audio model `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free` first, then
  Gemini, then OpenAI `gpt-4o-mini-transcribe` (plus a text clean-up). Each
  returns the exact words and a cleaned version without fillers, false starts or
  mis-hearings. The cleaned text goes into the answer box, labelled "Tidied from
  your recording", with a toggle back to the exact words. A clean-up that comes
  back empty or much longer than the transcript is ignored.
- Android: `MainActivity` grants the WebView only `RESOURCE_AUDIO_CAPTURE`, only
  for the app's own `localhost` origin, after the `RECORD_AUDIO` permission.

## Faster first screen and checked answers (1.0.10)

- **Progressive syllabus**: a small JSON syllabus (sections, topics, pattern;
  fast mode, 25 s per model) opens the dashboard first. The full researched
  syllabus (official figures, cutoffs, sources) is fetched in the background and
  merged in by `mergeSyllabusDetails`, which keeps the sections and topic ids so
  an open test is not disturbed. The first batch of questions still arrives
  before the rest.
- **Answer check**: each question also carries the correct option's text
  (`answer`). When the index and the text disagree the text wins; when the text
  matches no option, or two options are the same, the question is dropped. The
  prompt asks the model to solve each question step by step, to have exactly one
  correct option (no "None of these" / "All of these"), and to write like an
  experienced paper-setter.

## Exam screen and report (1.0.11)

- **Official pattern**: the syllabus gives each section's official question
  count, the total, the duration and the marking (`marksPerCorrect`,
  `marksPerWrong`). `planExam` uses the section counts, shares the stated total
  among sections without one, and caps a paper at 200 questions at the same
  pace. The result screen shows marks under the official scheme.
- **Batches**: 2 starter questions per section first, then 10 per request, so a
  100-question paper takes about 16 requests and a 200-question paper about 24
  (OpenRouter's free tier allows 50 a day).
- **Toolbar**: a section dropdown (with answered / planned counts) replaces the
  scrolling section tabs, next to a question-language dropdown. Switching
  language translates the question on screen and the next few in one request
  (`services/translate.ts`); translations are cached on the device, so going
  back and forth never asks again. Answers are kept by option position.
- **Per-question timer** beside the difficulty pill: the paper's time divided by
  its questions (a minute when unknown), neutral above half, yellow at half or
  less, red under 10 seconds. Time already spent on a question is kept.
  The revision badge now reads "Revision".
- **Dropdowns and popups**: every list opens in `components/ui/SelectMenu`
  (8px corners, search for long lists, keyboard support) instead of the
  native picker; sheets and dialogs float with 8px corners; the lite shell sets
  `android:dialogCornerRadius` to 8dp for system dialogs (Android 9+).
- **PDF report** (`components/review/reviewPdf.ts`): drawn page by page on a
  canvas in the app's colours (banner, score / accuracy / correct / wrong /
  skipped cards, section badges, green and red answers, solution blocks), using
  the device's fonts so every language prints. The old version captured the
  page with html2canvas, which cannot read the theme's `oklch()` colours and
  fell back to a black-and-white text PDF.

## Microphone, layout and test screen (1.0.12)

- **Microphone in the app**: both manifests now declare
  `MODIFY_AUDIO_SETTINGS`. Chromium's WebView needs it, next to
  `RECORD_AUDIO`, to open the microphone for `getUserMedia`; without it the
  capture fails with `NotReadableError` even though the permission was granted.
  The recorder asks for plain `{ audio: true }` and, if the device still says
  the microphone is busy (`NotReadableError` / `OverconstrainedError` /
  `AbortError`), tries once more with the raw microphone (no echo
  cancellation, noise suppression or gain). Before recording, the interviewer
  stops speaking (`speechSynthesis.cancel()`) and its `AudioContext` is closed
  (`InterviewVoice.releaseAudio()`); the next question opens a fresh one. The
  shell grants exactly the resources a page on `https://localhost` asks for
  (`request.grant(request.getResources())`) when that is audio capture only.
  Each failure gets its own message (permission off, no microphone, busy).
- **Centred popups**: every dropdown list, the question palette and the Submit
  and Leave dialogs open in the middle of the screen on phones too, inside the
  safe area, never anchored to the bottom.
- **One corner radius**: the theme maps `rounded-lg` to `rounded-4xl` to 8px
  (`rounded-md` stays 6px for small chips), and the few hand-written radii were
  replaced, so cards, metric boxes, pickers, provider cards and lists all have
  8px corners. Pills and circles keep `rounded-full`. The PDF uses the same
  radius.
- **Language in the test header**: a compact chip (globe and a two-letter code,
  for example HI) sits next to the timer and opens the language list. The
  section dropdown below the header appears only for papers with sections.
  Translations stay cached on the device, so switching back is instant and
  never asks again.
- **Translation first** (`services/foreground.ts`): a translation the student
  asked for runs as foreground work. While it runs the question stream starts
  no new background batch; batches already in flight finish, and the queue
  resumes as soon as the translation is back. Starter batches are never held.
- **Screen stays on** (`lib/wakeLock.ts`): during a mock test and an interview
  the browser's Screen Wake Lock is held (asked for again when the page comes
  back to the front); in the Android app the shell sets
  `FLAG_KEEP_SCREEN_ON` through the bridge (`KeepAwake.keepAwake` /
  `allowSleep`), since the WebView has no Wake Lock API. The Gradle build has
  no KeepAwake plugin, so there it relies on the web API only.

## BrowserStack fixes (1.0.13)

From the 1.0.12 run on 8 real devices (`browserstack-1.0.12/REPORT.md`):

- **Unverified keys are no longer let through silently.** When the key check
  cannot reach any provider (network error, not a refusal), AI Core retries
  once and then says so: "Couldn't verify your key ... Try again / Continue
  anyway". Continuing marks the core unverified (`edu_quest_core_unverified`)
  and the setup screen shows an amber **Key not verified** badge (tap opens
  AI Core) instead of the green **Live Core**. The first successful syllabus
  research clears it.
- The "Add at least one API key" message clears as soon as a key is typed.
- On wide screens (tablets in landscape) the header's Dashboard / Exam History /
  Current Review links are hidden during first-run AI Core setup, and the logo
  does not leave the setup screen, until a key is added.
- The 1.0.13 APK reuses the 1.0.12 lite shell unchanged (no Java changes) with
  the new web bundle, version code 14. It is signed with a new debug key, so
  1.0.12 must be uninstalled before installing it.

## Study plan, revision, streaks and cloud backup (1.0.14)

A **Study plan** screen (header flame chip, the strip above setup and the
dashboard, or *Study plan* in the desktop header) with five tabs: Today,
Timetable, Mistakes, Badges, Backup. Everything is local-first: the device
store (`services/study/store.ts`, small JSON documents in localStorage) is
what the UI reads, so it is instant and works offline; cloud sync runs behind
the `SyncBackend` interface (`services/sync/types.ts`).

**Mistake Repository and revision** (`services/study/mistakes.ts`, `srs.ts`)

- Every submitted paper logs each wrong answer and each question the student
  opened but skipped (never-opened questions are ignored), with the question,
  solution, concept, section, paper and day. The same question in a later paper
  maps to the same item (hash of text and options).
- Pattern analysis groups items by concept: misses, distinct papers and days,
  lapses, trend (last 14 days vs the 14 before) and a recency-weighted severity.
  A concept missed in 2+ papers on 2+ days and not yet fixed is **persistent**.
- Adaptive spaced repetition (SM-2 variant, per-item ease): wrong or skipped =
  lapse (back tomorrow, ease -0.2); right but marked for review = hard
  (x1.2, ease -0.15); right = good (2, 6, then x ease days). Persistent
  weaknesses come back 30% sooner. Three right in a row at 21+ days = mastered.
  A right answer to a known mistake inside a normal paper also counts as a review.
- **Daily set**: items due today, ranked by overdue days, lapses, persistence and
  ease, interleaved across concepts (size 15, topped up from persistent concepts
  on light days). **Weekly review**: this week's misses plus the worst concepts'
  open items (up to 30). Sets run on the normal exam screen in practice mode
  with the stored solutions, so they need no AI key and work offline.

**Timetable and alarms** (`services/study/timetable.ts`, `alarms.ts`,
`android-lite/.../StudyAlarms.java`)

- Slots: time, repeat (every day, chosen weekdays, every N days from a date),
  length, and what to do (a syllabus topic or section, a revision set, or a mock).
- The whole timetable goes to the native `StudyAlarms` plugin, stored in
  SharedPreferences; each slot's next occurrence is set with
  `setExactAndAllowWhileIdle` when *Alarms & reminders* is allowed (Android 12+
  asks; the Timetable tab links to the setting), otherwise
  `setAndAllowWhileIdle`. On fire the receiver shows a high-priority reminder
  and arms the following occurrence. `StudyAlarmRearmReceiver` re-arms after
  reboot, app update, clock or time-zone change and when exact alarms are
  allowed.
- The reminder has **Start practice / Start revision / Start mock test** and
  **Snooze N min** (5 to 60, Timetable tab). Start (or tapping the reminder)
  opens the app straight into that session: practice finds the topic or section
  in the cached syllabus (researching it first after a cold start), revision
  starts today's set. A running test is never interrupted.
- The Capacitor (Gradle) build has no StudyAlarms plugin and falls back to
  `@capacitor/local-notifications` (next 6 occurrences per slot); the web app
  reminds only while the tab is open.

**Streaks and badges** (`services/study/gamification.ts`)

- A day counts when a practice paper, mock or revision set is finished that day.
  Every 7-day milestone earns a streak freeze (max 2) that bridges one missed day.
- XP: session base (practice 10, revision 15, mock 25) + 1 per right answer + 2
  per mastered mistake + 10 for a scheduled session done on time (started from
  the reminder or within an hour of the slot) + a streak bonus. 20 badges
  (streaks, revision sets, mistakes mastered, on-time sessions, questions,
  mocks, a perfect paper). The result screen shows the streak, XP, new badges and
  what went into the revision deck.

**Cloud backup and sync** (`services/sync/syncEngine.ts`, `firestoreBackend.ts`)

- Firebase Auth email/password (works inside the WebView, unlike popup Google
  sign-in) and Firestore, owner-only rules (`firestore.rules`):
  `users/{uid}/sync/state` (profile, exam setup, timetable, streaks, badges,
  settings, topic progress, attempt list, paper index),
  `users/{uid}/mistakes/b0..b15` (repository in 16 hash buckets) and
  `users/{uid}/papers/{id}`. AI keys are never uploaded.
- Writes mark what changed; one batched commit carries the state doc plus only
  the dirty buckets and new papers, debounced 20 s, at most one a minute, flushed
  when the app goes to the background. Start-up reads 1 document, then only the
  buckets whose revision changed and papers the device lacks. Merges: newest
  item wins (with tombstones), streak days and badges are unions, progress keeps
  the best.
- After "Clear storage" or on a new phone the student signs in (the password
  field supports autofill) and history, mistakes, timetable (alarms re-armed),
  streak, badges, progress and exam setup come back.
- Budget: about 5 reads and 15-20 writes per student per study day, so the
  Spark free tier (50k reads / 20k writes a day) covers roughly 1,000 daily
  students. A per-device cap (300 reads, 400 writes, 60 commits a day) stops a
  runaway client. The global percentile now uses two count queries (1 read per
  1,000 scores each) cached for 6 hours, instead of downloading up to 1,000
  score documents per result screen.

### Building the lite APK without Google's servers

When `dl.google.com` is unreachable the SDK pieces can come from Ubuntu
(`aapt`/`aapt2`, `apksigner`, `zipalign`, `dalvik-exchange`) and Maven Central
(Robolectric `android-all` jars for the API 35 classes and API 29 framework
resources). `build.sh` accepts `LITE_JAVAC_RELEASE=1` (compile with
`--release 8` against a jar without `java.*`) and `LITE_RES_JAR` (framework
resources to link against). The shell's Java therefore avoids lambdas: Debian's
`dx` cannot dex `invokedynamic` below API 26.

## Google sign-in, profile, dark mode and today's plan (1.0.15)

**One-tap Google sign-in.** "Continue with Google" on Profile & settings (and Study plan, Backup).
- Android 14+: the platform Credential Manager (`android.credentials.CredentialManager`) shows Google's account sheet and returns an ID token for the Firebase **web** client (`oAuthClientId` in `firebase-applet-config.json`). Firebase then signs in with `GoogleAuthProvider.credential(idToken)`. No Play Services library is bundled (`android-lite/src/.../GoogleSignIn.java`).
- Android 9 to 13, or when no account is offered: OAuth with PKCE in the browser, back to `com.eduquestai.prep:/oauth2redirect`. It needs the **Android** OAuth client id in `GOOGLE_ANDROID_CLIENT_ID` (`services/sync/googleSignIn.ts`) with "custom URI scheme" enabled on that client in Google Cloud.
- Web: Firebase popup.
- Setup: add the signing SHA-1 `8F:1B:04:7B:A8:30:3B:FF:8C:3F:26:04:0A:97:1E:DA:B4:86:CC:C5` to the Android app in Firebase, and publish the OAuth consent screen (Testing mode only lets listed test users in).

**Profile & settings** (avatar in the header): name (also the Firebase display name), exam, test history and today's plan links, theme, revision size, snooze length, reminder permissions, account and backup, AI keys.

**Dark mode.** Light, Dark or System. `html.dark` remaps the Tailwind palette variables and the hex classes the app uses (end of `index.css`); the native `Theme` plugin colours the status and navigation bars and reports the phone's night mode. The choice syncs with the rest of the settings.

**Today's plan** (Study plan, Today). Every timetable slot that runs today is a task. Finishing the scheduled session ticks it ("done on schedule"); students can also tick, skip or re-open by hand and add their own tasks. A 7-day strip shows planned against done. Manual ticks do not change the streak or XP. Ticks are kept 60 days in `eq_tasks_v1` and synced in the state document (`tasks`, newer wins).

**Test history.** Revision sets are now saved to history with the practice and mock papers, and history opens from Study plan and Profile.

## New navigation, welcome screen and loud alarms (1.0.16)

**Name.** The app is called EduQuestAI everywhere (launcher label, title, manifest). The package id stays `com.eduquestai.prep` and the signing key is unchanged, so 1.0.16 installs over earlier versions and keeps all data.

**Welcome screen.** On first start: Continue with Google, Continue with Email, or Play as Guest (`components/WelcomeScreen.tsx`, flag `eq_onboarded_v1`). A saved sign-in skips it. Guests can sign in later under Settings, Account & backup.

**Bottom navigation.** Home, Study Plan, Timetable, History, Settings (`components/BottomNav.tsx`), hidden during tests and first-run AI setup. The hardware back button steps back from a settings page to the settings menu, then home.

**Home.** Level, streak and badge cards, then Today's revision, Weak spots and Today's plan cards, then the exam paper form (live syllabus research or a custom exam).

**Settings** is a menu of pages (`components/settings/SettingsHub.tsx`): Profile (name, target exam, avatar), Account & backup, Activity history, Study plan & timetable (revision loop counts, revision size, snooze), Achievements & badges, Reminders & alarms, AI keys & appearance.

**Alarms ring.** When a timetable alarm fires, `AlarmRingService` (a foreground service, type mediaPlayback) shows the reminder with a "Stop sound" button and `AlarmTone` loops the chosen sound on the alarm stream for the ring length (10, 12 or 15 s, default 15) with vibration. Then the reminder stays with Start and Snooze. Start, Snooze, Stop sound or swiping the reminder away stop the sound. If Android refuses the service (exact alarms not allowed on Android 12+), the receiver rings itself while it is kept alive. The notification channel is now `study_alarms_v2` and silent, because the app plays the sound; the old channel is deleted.

**Tones.** Five built-in tones (`public/tones/*.wav`, generated, about 80 KB each): Classic beeps, Digital, Chime, Rising, Marimba. "Choose audio from my phone" opens Android's file picker (`ACTION_OPEN_DOCUMENT`, `audio/*`) and keeps read access to the file. The custom file stays on the device (`eq_alarm_custom_v1`); if it can't be opened, the alarm falls back to Classic beeps, then the phone's default alarm. Alarms use the alarm volume, so they ring on silent.

## Speed, exact alarms and cloud sync fixes (1.0.17)

**Faster start.** The first syllabus and the first questions of every paper try each provider's fastest model first (`fastFirst` in `services/aiService.ts`): NVIDIA Nemotron Lightning on OpenRouter, then lite/nano/mini models, then Flash, then the rest. Provider order is unchanged. A cached syllabus still opens at once. When the syllabus is on screen and its background research is done, the mock test's starter questions are written ahead, one small request at a time (`services/mockPrefetch.ts`, kept 12 hours, used once), so "Start mock test" opens a paper straight away.

**Exact offline alarms.** The APK declares `USE_EXACT_ALARM` (granted at install on Android 13+; `SCHEDULE_EXACT_ALARM` for 12 and older) and sets each alarm with `AlarmManager.setAlarmClock`, which rings on the minute even in Doze and needs no network. The web version sets a timer for the next alarm instead of checking every 30 seconds.

**Cloud sync.**
- Rules: everything under `users/{uid}` is readable and writable only by that signed-in user, and synced documents carry `ownerUid`, which must equal the uid (`firestore.rules`). `firebase.json` points the rules at the named database, so `firebase deploy --only firestore:rules` publishes to the right one.
- Accounts are kept apart: the device remembers which account its data belongs to (`boundUid`). Guest data is uploaded to the first account that signs in. If a different account signs in, this device's copy of the previous account is cleared and the new account's data is restored; the previous account's data stays in its own cloud space.
- A paper the cloud refuses (over 1 MB, or invalid) no longer blocks the whole backup: the rest is saved and that paper is set aside. Generated images are stripped from mistakes as well as papers.

## Lens, file attachments, navigation and saved papers (1.0.18)

**Navigation.** The header shows a Settings gear (it replaced the avatar); Settings opens with a Profile section at the top (name, account, target exam, level, "View & edit profile"). The bottom bar is Home, Study Plan, Timetable, History, **Lens**.

**Header.** "Exam AI Platform" is fitted to the exact width of the EduQuestAI wordmark (`FitLine` in `components/BrandLogo.tsx`): it never widens the logo, shrinks at large system font sizes and spaces out so both edges line up.

**Harder questions.** Every paper prompt (mock, practice, custom) carries `DIFFICULTY_RUBRIC` (`services/aiService.ts`): Easy is a normal paper's Medium (no one-line recall), Medium is competitive standard, Hard is the exam's toughest; every wrong option is the result of a common mistake.

**Custom exam attachments.** An Attach button sits beside Clear. Camera comes first (in-app camera, several pages in a row), then Gallery / Browse files (one picker, any mix). 16 formats: jpg jpeg png webp heic pdf doc docx rtf txt md ppt pptx csv xls xlsx (`services/fileReader.ts`). Documents are read on the device (pdf.js, Office Open XML via fflate, RTF, best-effort text from old binary Office files); photos and scanned PDF pages are transcribed by an image-reading model. The text (up to 12k characters) goes into the syllabus and question prompts as `customContext`, is cached by exam name on the device, and changes the syllabus cache key. Limits: 20 files, 25 MB each, 80 MB in all, 40 scanned pages.

**Lens** (`components/lens`, `services/lens.ts`, `services/lensSession.ts`): Camera (crop box after the shot), QR scanner (BarcodeDetector or jsQR), Gallery and PDF / documents. A photo is solved in one request. A paper is read, split by its numbering (only markers that continue 1, 2, 3...; the AI splits when there is none), then solved 3 questions a request, 2 requests at a time, with "Solving question 12 of 50…", a question strip and Retry for failures. Solving continues while the student uses other tabs; the last result is kept on the device. Each answer shows Step-by-step solution, Short trick, and a One-liner memory note with Save. Saved notes (`eq_memory_notes_v1`, newest 300) have search and topic/exam filters and sync in the state document (`notes`). Image requests use `visionComplete`: the same provider order, only models that read images (OpenRouter's free vision models, Gemini, Claude, OpenAI).

**Back button in a test.** The hardware back button and back gesture open the exam's own Stay / Leave sheet (`services/examExit.ts`); in browsers a history guard does the same. The lite shell shows any remaining `confirm()`/`alert()` as plain Android dialogs, never "localhost says".

**Saved papers** (`services/paperCache.ts`, IndexedDB `eduquest-papercache`, newest 30). Every paper is saved as its batches arrive, with the student's answers, flags and time. Starting the same mock test or practice topic again offers "Open / Resume saved paper" (no AI calls; only missing questions are written) or "Generate new paper". "Try again" on the result screen retakes the same questions. Revision sets were already built from the on-device Mistake Repository with no AI.

**Section priority.** Two starter questions per section go first, top-down; the starter of the section the student is in jumps ahead, then that section's remaining questions, then the rest.

**Android shell.** `CAMERA` permission; `getUserMedia` video is granted to the app's own page once Android grants the camera; `<input type="file">` opens the gallery (images) or the document picker (several files, mixed types).

## One-request Lens, courses and camera back button (1.0.19)

**Lens solves a paper in one request.** All extracted questions (up to 50) go to the model in ONE structured request at temperature 0 (`solveItems` in `services/lens.ts`). Requests are strictly one at a time: whatever the reply missed (a reply cut off at the model's output limit is salvaged up to the cut by `salvageObjects`, or a solution that only restated the question) goes in a follow-up request after a 4 s gap; a failed request is retried quietly with half the batch (20 s wait after a rate limit), and only after three requests in a row solve nothing are the rest marked failed with one Retry. No per-question or parallel requests. Every solution is saved on the device as it arrives (`eq_lens_last_v1`), so moving between questions or reopening the app never calls the AI. Temperature 0 is sent to Gemini, Mistral, OpenRouter open models and non-reasoning OpenAI models; current Claude models and OpenAI's reasoning models reject a temperature, so it is left out there (`acceptsTemperature` in `services/aiService.ts`).

**Real worked solutions.** The solver prompt forbids restating the question, describing its format and placeholders; `validateSolution` drops steps that copy the question (90% of their three-word runs) or describe it ("the question asks", "this is a multiple choice question"), and rejects a solution with no working left, a stub final answer, trick or memory note. Rejected ones are asked again with a firmer note. The reply fields are `steps`, `finalAnswer`, `shortTrick`, `memoryNote` (older names still parse).

**Fixed template.** The question card and the three sections (Step-by-step with the answer, Short trick, One-liner memory note with Save) stay mounted and only their text changes, so Q1 to Q50 is instant; unsolved questions show placeholders in the same layout. The question strip has room for the selected pill's ring (no clipped corners).

**Header.** The wordmark is one block exactly as tall as the 36 px emblem: the top of the title's tallest letter lines up with the emblem's top and the subtitle's baseline with its bottom (measured with the font in use, `inkInsets` in `components/BrandLogo.tsx`), leaving a tight gap; the subtitle still never exceeds the title's width.

**Study Plan courses** (`services/study/courses.ts`, `components/study/CoursePanel.tsx`). Add, edit, delete (in-app confirm) and switch courses; the active course is the exam set up last. Revision, weak spots, mistakes and today's plan show only the active course. Renaming moves its mistakes and timetable slots; deleting archives its mistakes (out of every view, back if the course is added again) and turns its slots off; test history stays. Switching to a course whose syllabus is saved stays in the Study Plan with no AI call. Courses sync in the state document (`courses`).

**Camera.** The preview stays hidden behind a "Starting camera…" state until frames play, with a transparent poster, so the WebView's own stretched placeholder never shows; the stream is shown with `object-fit: cover` at its own aspect ratio. The back button and back gesture close only the camera (same as Cancel: the camera is released at once), in Custom Exam and in Lens. Overlays register with `services/backStack.ts`, which the app's back handler asks first on every screen; sheets (attach, QR result, courses) use it too.

## Speed and upgrade-safe storage (1.0.20)

**Package name.** The application id stays `com.eduquestai.prep` (`APP_ID` in `build.sh` can set another at link time; the Java classes stay in `com.eduquestai.prep`). If Google sign-in is not registered for the installed package and signing key, the app now says which package and SHA-1 to add (read from the install at run time), and the Android OAuth client id for the browser route on Android 9 to 13 can be set as `androidOAuthClientId` in `firebase-applet-config.json`.

**Data survives every update.** Updates keep the package (`com.eduquestai.prep`), the signing key and the WebView origin (`https://localhost`, served from the APK by `shouldInterceptRequest`); a unit test fails if `ORIGIN` or the package changes, or if the shell gains `clearCache`/`WebStorage.deleteAllData`. Android never clears an app's internal storage on update, and nothing in the app clears it: no `localStorage.clear()`, no `indexedDB.deleteDatabase()`, and on the web only the old service worker's app-shell caches are removed, by name. Store and key names never contain the app version.

**Durable copy** (`services/storage/durable.ts`, `android-lite/.../DurableStore.java`). A second copy of the student's data lives in the app's own files (`files/userdata`): every app localStorage key except caches, the History papers and the generated papers kept for reopening. Writes run on a background thread, each to a temporary file that is synced and renamed (no half-written files). Only what changed is copied (a hash index, `eq_durable_index`): once when the app is idle after start, after each saved or deleted paper, and when the app goes to the background. If WebView data is ever lost, the next start puts back whatever is missing before the first screen, never overwriting a value that is present. `allowBackup` stays false: WebView storage holds the student's own AI keys, which must not go into a cloud backup; the opt-in cloud sync is the backup.

**Migrations** (`services/storage/schema.ts`). `eq_schema_version` (now 2) records which forward-only migrations ran; before the first one on a device with data, a snapshot of the app's localStorage goes into IndexedDB (`backups`, newest 3). v2: the paper database gains a light index, built inside its own upgrade transaction; papers kept in the old localStorage fallback are copied in; old Lens sessions get the fields 1.0.19 added. Readers still accept older shapes. `navigator.storage.persist()` is requested after start.

**Light paper index** (`services/localHistory.ts`). Home, History, Study Plan and weak spots read `paper_meta` (scores, dates and a per-question concept digest), never the questions; a paper is read in full only when opened for review, and the last 5 opened stay in memory. Saving and pruning never read all papers. The generated-paper cache reads by id and by exam key instead of loading every paper on each progress save.

**Cold start.** Start-up JavaScript went from 3.8 MB to 0.57 MB: the AI SDKs (`services/sdk.ts`), Firestore and Firebase Auth, charts, PDF, QR and Office readers, and every screen other than Home load on demand and are prefetched when the phone is idle; cloud sync starts after the first screen. A skeleton is drawn with the HTML, in the student's theme, and web fonts no longer block the first paint. `hardwareAccelerated` is set explicitly.

**Smoothness.** The exam countdown and per-question timer update only themselves (the question card is memoised and not redrawn by ticks); History rows off screen are not laid out (`content-visibility`); the header and navigation bar no longer use a backdrop blur.

**Network and media.** Identical AI requests already running are shared (a double tap costs one call; `services/inflight.ts`), with cancelled requests never joined. Photos go to the AI at most 1800 px a side at 80% JPEG, and decoded bitmaps are released at once. Settings has "Clear temporary cache (keeps saved tests & notes)": it removes only the syllabus, translation and model-list caches.

**App Bundle.** `BUNDLETOOL=/path/to/bundletool-all.jar android-lite/build.sh` also builds `EduQuestAI-<version>.aab` (proto resources from `aapt2 link --proto-format`, base module, `bundletool build-bundle`, signed with the same key by `jarsigner`, then `bundletool validate`).

## Faster test opening (1.0.21)

**Screens open at once again.** 1.0.20 loaded screens on demand through `React.lazy`; even after a screen was preloaded, its first render suspended and React held it back about 300 ms per step, so opening a mock test took ~0.85 s (0.07 s in 1.0.19). `lazyView` now renders a preloaded screen directly (0.06 s). Idle preloading runs one item at a time (AI SDK first, then the test screen). The AI requests for a mock paper are unchanged from 1.0.19 (same order, models and thinking level).

**Durable copy off the UI thread.** Bridge messages for `DurableStore` are parsed on the bridge's own thread and handed to its file thread; they never touch the Android UI thread.

## Shorter waits and safer keys (1.0.26)

**Hung models** (`withProviderFailover` in `services/aiService.ts`, `services/modelHealth.ts`). For the first syllabus and the first questions, another model is asked after 8 s of silence (three at once at most); the first to start writing keeps the request and the others are cancelled. A model that hung goes to the end of the line for 10 minutes, across restarts. One limit covers the whole request: 45 s for the quick syllabus, 60 s for first questions. Waiting for the per-minute limit no longer uses up a request's time limit. A daily limit stays in force until it resets or the student taps Retry. When nothing answers, the error screen offers a saved paper of the same exam.

**Questions as they are written.** First questions stream from OpenAI-compatible providers (OpenRouter included) with short thinking, and each one is shown when it is complete (`services/jsonStream.ts`). With OpenRouter first in line, up to four sections share one starter request (`combineStarters`). The rest of the paper starts once the first question is on screen. A paper keeps the syllabus it was started with; before, the detailed research finishing in the background planned it again and dropped its questions.

**Papers ahead of time** (`services/paperPrep.ts`). While the app is open and no test is running, it writes, one request at a time: the practice papers behind alarms of the next 48 hours (up to 3), the mock test's first questions, and the next set of the chapter practised last. They are written for the student's own syllabus and kept on the phone. Nothing runs with the app closed. A syllabus older than 7 days opens at once and is researched again in the background.

**Free daily allowance** (`services/aiBudget.ts`). Free OpenRouter requests are counted per key and day and corrected from OpenRouter's own figure (at most hourly). Background work stops when 40% of the day is left; no extra model is started when 5 requests or fewer are left.

**AI keys** (`services/storage/keyVault.ts`, `SecureStore.java`) are encrypted with AES-GCM under an Android Keystore key. On the first start of 1.0.26 the old plain copy is removed only after the encrypted one has been read back; if the Keystore fails, the keys stay where they were. Keys are no longer in the durable copy, and schema version 3 takes them out of older backups. The web version still keeps them in localStorage.

**Attached files.** Office and RTF files are read in a worker with a 30 s limit and at most 60 MB unpacked (`services/officeText.ts`, `office.worker.ts`); opening a PDF and each of its pages have a 30 s limit too. fflate 0.8.4 and jsPDF 4.2.1 fix published advisories.

**Firestore rules** (publish with `firebase deploy --only firestore:rules`). Scores need a sign-in, have one exact shape with range checks, and new ones carry no user id; guests see an estimated percentile. An exam paper can't be reassigned to another account. Check them with `tests/rules/firestore.rules.mjs` in the emulator.

## A phone shared by two students (1.0.27)

**Account switch** (`services/sync/lastStudent.ts`, called from `bindAccount` in `syncEngine.ts`). When a different account signs in, the last student's AI keys, the model saved with them, the text of their attached files, syllabuses built from those files and their Lens session are cleared from the phone, along with the study data that was already cleared before. The app then opens AI Core with a note, as on a first launch. The keys take effect as cleared at once: an empty list hides the encrypted copy until that is overwritten, so a crash or a failing Keystore can't bring them back. None of this is in the cloud, so a student who comes back adds their key and files again. Nothing is cleared for the same account, a first sign-in after guest use, a sign-out or an app update. Generated papers kept for reopening are not cleared.

**Same exam after a restart.** A listed exam name typed into the prompt box (for example "SSC CGL") was reopened as the listed exam with a subject filled in, so its saved syllabus and half-done papers were not found and were generated again. It now reopens as it was saved (`wasPicked` in `components/SetupScreen.tsx`).

## Fixes from a full walk through the app (1.2.0)

**Back closes the popup, not the screen.** Lists, yes/no dialogs, the submit sheet, the question palette, the saved-paper sheet and the share dialog now register with the back stack (`useOverlayBack(open, close, true)`). Before, back left the app while a list was open on Home. The third argument means "Android back only": nothing is added to the browser history.

**Screens open at their top.** `Layout` scrolls its page to the top when `screenKey` changes. Home, research and the syllabus share one key, so creating a paper keeps the student's place.

**A failed Refresh keeps the syllabus** that was on screen and says why it failed; the next successful one removes the notice.

**Smaller fixes.** Home counts revision questions and weak spots of the current exam only. Back from a review opened in History returns to History. A finished interview offers New interview or Done, and "Finish" is no longer counted as an answer. The recording clock starts at 0:00 (it could flash a negative time), and finishing while recording drops the recording. An unreadable AI reply is explained in plain words. Timetable rows show the whole topic on a phone.

**Dark theme.** Cards that are dark or terracotta in both themes carry `always-dark`, which keeps the light theme's palette inside them; the share dialog, the syllabus card and the review summary had pale text on pale. Use that class for any new card of this kind.

**Testing on an emulator without KVM.** Android 14 runs in software emulation (`ANDROID_I_WANT_MY_TCG=yes`, `-accel off`) at about one CPU core, so allow a minute per step. Its emulated SSSE3 breaks zlib's adler32 in WebView 113, which stops the web renderer at start; that is the emulator, not the app. Raise `ro.hw_timeout_multiplier` so Android's watchdog does not restart the system.

## Practice flow, offline sets and full backup (1.3.0)

**Order of practice** (`services/study/progression.ts`). A topic is completed ("green") at 80% (`COMPLETED_AT`). A section alarm, a "Next topic in syllabus" alarm, or an alarm for a topic that has since been completed opens the first topic that is not completed, in syllabus order. An alarm set for one unfinished topic keeps that topic until it is completed. Completed topics come back only when every topic is completed, or when the student chooses revision. Progress records now carry the topic's name and exam; schema migration 4 names the old ones from the test history and removes nothing.

**Five sets ready offline** (`services/paperPrep.ts`, `services/paperCache.ts`). While the app is open and online, it keeps one practice set for each of the next five topics. Sets are written one at a time, and opening one starts its replacement. A failure or a used-up quota pauses the work quietly and tries again later (60 s, growing to 30 min, with jitter, and when the network returns). Nothing is written while the app is closed. A set is generated live only when no open topic has one.

**Full backup** (`services/sync/`). Besides the state document (progress, scores, settings), the backup holds the library: every researched syllabus and every generated paper, attempted or not, including the prepared sets. They are extra documents in `users/{uid}/papers` (`lib-index`, `lib-set-*`, `lib-syl-*`), a place the published rules already allow. The syllabus copy includes the text of files the student attached. After sign-in everything is restored without an AI call. A library written by a newer app version is read but never overwritten. Offline, changes wait and go up later; a library failure never blocks the state backup. AI keys are never backed up.

**Interview start screen.** Compact header, details folded away, voice choice and Begin interview fixed at the bottom (56 dp or more); side by side when the phone is held sideways. The interview itself is unchanged.

**Revision Alert.** Title and count, the "48h+ inactive" label and the buttons each have their own space and wrap instead of overlapping.

## Lite shell safety

- System-bar styling runs only after `setContentView()`: `Window.getInsetsController()`
  dereferences the decor view, so calling it earlier crashes every launch on
  Android 11+ (the 1.0.7 crash).
- `onRenderProcessGone` restarts the activity instead of letting a crashed or
  killed web renderer close the app.
- An uncaught crash is recorded on the device; on the next launch the app offers
  to copy the details so they can be sent for a fix.

## Known limits

- Google sign-in is web-only (native Google sign-in needs a SHA-1-registered
  Android OAuth client and Play Services); the Android app backs up with an
  email/password account instead. The Firebase project must have the
  Email/Password provider enabled and the `firestore.rules` in this repo published.
- Image generation needs a paid Gemini tier; questions fall back to text only.
- The natural interviewer voice uses the student's Gemini text-to-speech quota;
  when it runs out the phone's best voice is used instead.
- Voice answers need an OpenRouter, Gemini or OpenAI key; with only a Claude key
  the student types.
- OpenRouter's `openrouter/free` router picks a free model itself and cannot be
  told to prefer Nemotron, so the app calls the Nemotron models directly first.
