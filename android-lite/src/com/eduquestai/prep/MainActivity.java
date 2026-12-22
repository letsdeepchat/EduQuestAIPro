package com.eduquestai.prep;

import android.Manifest;
import android.app.Activity;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.util.Base64;
import android.util.Log;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.app.Notification;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

/**
 * EduQuestAI "lite" Android shell.
 *
 * A dependency-free (no AndroidX, no Gradle) host for the web bundle. It serves
 * the bundle from assets at https://localhost (same origin as the Capacitor
 * build, so localStorage is shared semantics) and implements the small subset of
 * the Capacitor bridge protocol that lib/native.ts uses:
 *
 *   JS -> native: window.androidBridge.postMessage(JSON {callbackId, pluginId, methodName, options})
 *   native -> JS: window.Capacitor.fromNative({callbackId, pluginId, methodName, success, data|error, save})
 *
 * Plugins: App, Browser, Filesystem, Share, LocalNotifications, TextToSpeech,
 * SpeechRecognition. The Capacitor project in /android remains the primary
 * build; this exists so an APK can be produced with only the Android SDK.
 */
public class MainActivity extends Activity {
    private static final String TAG = "EduQuestLite";
    private static final String ORIGIN = "https://localhost";
    private static final int REQ_NOTIFICATIONS = 101;
    private static final int REQ_AUDIO = 102;
    private static final int REQ_SPEECH = 103;
    private static final int REQ_WEB_AUDIO = 104;
    private static final int REQ_TONE = 105;
    private static final int REQ_FILES = 106;
    /** <input type="file"> waiting for the system picker (Custom Exam attach, Lens). */
    private android.webkit.ValueCallback<Uri[]> pendingFiles;
    private JSONObject pendingTone;
    private static final String CHANNEL_ID = "revision_reminders";

    private WebView webView;
    private final Handler main = new Handler(Looper.getMainLooper());
    private String injectedJs;

    private TextToSpeech tts;
    private boolean ttsReady = false;
    private final Map<String, JSONObject> pendingTts = new HashMap<>();

    private JSONObject pendingNotificationPerm;
    private static final int CANVAS = Color.parseColor("#FAF9F6");
    private static final String CRASH_PREFS = "crash";
    private long lastRendererRestart;
    private int rendererRestarts;
    private JSONObject pendingAudioPerm;
    private PermissionRequest pendingWebAudio;
    private JSONObject pendingSpeech;
    private final ArrayList<JSONObject> backButtonListeners = new ArrayList<>();
    /** StudyAlarms 'alarmAction' listeners from the web app. */
    private final ArrayList<JSONObject> alarmListeners = new ArrayList<>();
    /** A reminder that opened the app before the web app was listening. */
    private JSONObject pendingAlarmAction;
    /** Google sign-in in progress (GoogleAuth.signIn) and a result that arrived with no caller. */
    private JSONObject pendingGoogleCall;
    private JSONObject pendingGoogleResult;
    private boolean googleBrowserOpen;
    private boolean googleExchanging;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        installCrashRecorder();
        installBackCallback();
        Window w = getWindow();
        w.setStatusBarColor(CANVAS);
        w.setNavigationBarColor(CANVAS);

        injectedJs = buildInjectedJs();

        webView = new WebView(this);
        webView.setBackgroundColor(CANVAS);
        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0);

        webView.addJavascriptInterface(new Bridge(), "androidBridge");
        webView.setWebViewClient(new LocalAssetClient());
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(new Runnable() { @Override public void run() { grantMicrophone(request); } });
            }

            @Override
            public void onPermissionRequestCanceled(PermissionRequest request) {
                if (request == pendingWebAudio) pendingWebAudio = null;
            }

            @Override
            public boolean onShowFileChooser(WebView view, android.webkit.ValueCallback<Uri[]> callback, FileChooserParams params) {
                return showFilePicker(callback, params);
            }

            // Plain in-app dialogs: never the WebView's "localhost says" title.
            @Override
            public boolean onJsConfirm(WebView view, String url, String message, final android.webkit.JsResult result) {
                new android.app.AlertDialog.Builder(MainActivity.this)
                    .setMessage(message)
                    .setPositiveButton("OK", new android.content.DialogInterface.OnClickListener() {
                        @Override public void onClick(android.content.DialogInterface d, int w) { result.confirm(); } })
                    .setNegativeButton("Cancel", new android.content.DialogInterface.OnClickListener() {
                        @Override public void onClick(android.content.DialogInterface d, int w) { result.cancel(); } })
                    .setOnCancelListener(new android.content.DialogInterface.OnCancelListener() {
                        @Override public void onCancel(android.content.DialogInterface d) { result.cancel(); } })
                    .show();
                return true;
            }

            @Override
            public boolean onJsAlert(WebView view, String url, String message, final android.webkit.JsResult result) {
                new android.app.AlertDialog.Builder(MainActivity.this)
                    .setMessage(message)
                    .setPositiveButton("OK", new android.content.DialogInterface.OnClickListener() {
                        @Override public void onClick(android.content.DialogInterface d, int w) { result.confirm(); } })
                    .setOnCancelListener(new android.content.DialogInterface.OnCancelListener() {
                        @Override public void onCancel(android.content.DialogInterface d) { result.confirm(); } })
                    .show();
                return true;
            }
        });
        // Android 15+ enforces edge-to-edge for targetSdk 35: pad the WebView by
        // the system bar / cutout / keyboard insets so content isn't hidden.
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(CANVAS);
        root.addView(webView, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        if (Build.VERSION.SDK_INT >= 30) {
            w.setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener(new android.view.View.OnApplyWindowInsetsListener() {
                @Override
                public WindowInsets onApplyWindowInsets(android.view.View v, WindowInsets insets) {
                    android.graphics.Insets i = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                    v.setPadding(i.left, i.top, i.right, i.bottom);
                    return WindowInsets.CONSUMED;
                }
            });
        }
        setContentView(root);
        // Only now does the window have a decor view: Window.getInsetsController()
        // dereferences it, so calling it earlier crashes on Android 11+ (1.0.7).
        styleSystemBars(w);
        showLastCrashIfAny();

        tts = new TextToSpeech(this, new TextToSpeech.OnInitListener() {
            @Override public void onInit(int status) { ttsReady = status == TextToSpeech.SUCCESS; }
        });
        tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override public void onStart(String id) { }
            @Override public void onDone(String id) { finishTts(id, true, null); }
            @Override public void onError(String id) { finishTts(id, false, "Text-to-speech failed"); }
            // tts.stop() (pause, mute, a new question) ends queued sentences here, not in onDone.
            @Override public void onStop(String id, boolean interrupted) { finishTts(id, true, null); }
        });

        if (GoogleSignIn.isRedirect(getIntent())) handleGoogleRedirect(getIntent());
        if (savedInstanceState == null) {
            captureAlarmAction(getIntent());
            webView.loadUrl(ORIGIN + "/");
        } else {
            webView.restoreState(savedInstanceState);
        }
    }

    /** Light system bars with dark icons. Never allowed to stop the app. */
    private void styleSystemBars(Window w) {
        try {
            if (Build.VERSION.SDK_INT >= 30) {
                w.getDecorView();
                android.view.WindowInsetsController c = w.getInsetsController();
                if (c != null) {
                    int light = android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                            | android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                    c.setSystemBarsAppearance(light, light);
                }
            } else {
                int flags = android.view.View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                if (Build.VERSION.SDK_INT >= 26) flags |= android.view.View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                w.getDecorView().setSystemUiVisibility(flags);
            }
        } catch (Throwable t) {
            Log.w(TAG, "Could not style system bars", t);
        }
    }

    /** Keeps the stack trace of a crash so it can be copied on the next launch. */
    private void installCrashRecorder() {
        try {
            final Thread.UncaughtExceptionHandler previous = Thread.getDefaultUncaughtExceptionHandler();
            if (previous != null && previous.getClass().getName().startsWith(MainActivity.class.getPackage().getName())) return;
            Thread.setDefaultUncaughtExceptionHandler(new Thread.UncaughtExceptionHandler() {
              @Override
              public void uncaughtException(Thread thread, Throwable e) {
                try {
                    java.io.StringWriter sw = new java.io.StringWriter();
                    e.printStackTrace(new java.io.PrintWriter(sw));
                    String trace = sw.toString();
                    if (trace.length() > 6000) trace = trace.substring(0, 6000);
                    getSharedPreferences(CRASH_PREFS, MODE_PRIVATE).edit()
                        .putString("trace", "EduQuestAI " + appVersion() + ", Android " + Build.VERSION.RELEASE
                            + " (SDK " + Build.VERSION.SDK_INT + "), " + Build.MANUFACTURER + " " + Build.MODEL + "\n" + trace)
                        .commit();
                } catch (Throwable ignored) { }
                if (previous != null) previous.uncaughtException(thread, e);
              }
            });
        } catch (Throwable ignored) { }
    }

    private String appVersion() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (Throwable t) {
            return "?";
        }
    }

    /** After a crash, offer the details once so they can be sent for a fix. */
    private void showLastCrashIfAny() {
        try {
            final android.content.SharedPreferences prefs = getSharedPreferences(CRASH_PREFS, MODE_PRIVATE);
            final String trace = prefs.getString("trace", null);
            if (trace == null) return;
            prefs.edit().remove("trace").apply();
            new android.app.AlertDialog.Builder(this)
                .setTitle("EduQuestAI closed unexpectedly last time")
                .setMessage("Copy the details and send them to the developer so it can be fixed.")
                .setPositiveButton("Copy details", new android.content.DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(android.content.DialogInterface d, int which) {
                        android.content.ClipboardManager cm = (android.content.ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                        if (cm != null) cm.setPrimaryClip(android.content.ClipData.newPlainText("EduQuestAI crash", trace));
                        android.widget.Toast.makeText(MainActivity.this, "Details copied", android.widget.Toast.LENGTH_SHORT).show();
                    }
                })
                .setNegativeButton("Close", null)
                .show();
        } catch (Throwable t) {
            Log.w(TAG, "Could not show the last crash", t);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (GoogleSignIn.isRedirect(intent)) { handleGoogleRedirect(intent); return; }
        captureAlarmAction(intent);
    }

    /** "Start practice" (or the reminder itself) was tapped: tell the web app which slot. */
    private void captureAlarmAction(Intent intent) {
        if (intent == null || !StudyAlarms.ACTION_START.equals(intent.getAction())) return;
        try {
            AlarmRingService.stopRinging(this);
            String slotId = intent.getStringExtra(StudyAlarms.EXTRA_SLOT_ID);
            JSONObject slot = slotId == null ? null : StudyAlarms.findSlot(this, slotId);
            StudyAlarms.dismiss(this, slot != null ? slot : new JSONObject().put("alarmId", 0));
            JSONObject action = new JSONObject()
                .put("action", "start")
                .put("slotId", slotId == null ? "" : slotId)
                .put("topic", intent.getStringExtra("topic"))
                .put("mode", intent.getStringExtra("mode"));
            setIntent(new Intent(this, MainActivity.class)); // a recreate must not start it again
            if (alarmListeners.isEmpty()) {
                pendingAlarmAction = action;
            } else {
                for (JSONObject call : alarmListeners) resolve(call, action, true);
            }
        } catch (JSONException e) {
            Log.w(TAG, "Bad alarm intent", e);
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        webView.saveState(outState);
    }

    @Override
    protected void onDestroy() {
        if (tts != null) tts.shutdown();
        super.onDestroy();
    }

    /**
     * Back on Android 12 and older, and on 13 to 15 (no predictive-back
     * opt-in). From Android 16, apps targeting API 36 no longer get this call;
     * the OnBackInvokedCallback below handles back there.
     */
    @Override
    public void onBackPressed() {
        if (!handleBack()) super.onBackPressed();
    }

    /** The app's back: the web app first (dialogs, screens), then WebView history. False: leave the app. */
    private boolean handleBack() {
        if (!backButtonListeners.isEmpty()) {
            JSONObject data = new JSONObject();
            try { data.put("canGoBack", webView.canGoBack()); } catch (JSONException ignored) { }
            for (JSONObject call : backButtonListeners) resolve(call, data, true);
            return true;
        }
        if (webView.canGoBack()) { webView.goBack(); return true; }
        return false;
    }

    /**
     * Android 16+ with targetSdk 36: back arrives through OnBackInvokedDispatcher
     * (onBackPressed and KEYCODE_BACK are no longer sent). Same behaviour as
     * onBackPressed; at the root the app goes to the background like Android's
     * default back for a launcher activity. On 13 to 15 the system keeps using
     * onBackPressed (this callback is ignored without the manifest opt-in).
     */
    private void installBackCallback() {
        if (Build.VERSION.SDK_INT < 33) return;
        getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
            android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT,
            new android.window.OnBackInvokedCallback() {
                @Override public void onBackInvoked() {
                    if (!handleBack()) moveTaskToBack(true);
                }
            });
    }

    // ------------------------------------------------------------------ assets

    private String readAsset(String path) {
        try (InputStream in = getAssets().open(path)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        } catch (IOException e) {
            Log.e(TAG, "Missing asset " + path, e);
            return "";
        }
    }

    private String buildInjectedJs() {
        JSONArray headers = new JSONArray();
        addHeader(headers, "App", "minimizeApp", "exitApp", "getInfo");
        addHeader(headers, "Browser", "open", "close");
        addHeader(headers, "Filesystem", "writeFile", "getUri");
        addHeader(headers, "Share", "share", "canShare");
        addHeader(headers, "LocalNotifications", "schedule", "checkPermissions", "requestPermissions");
        addHeader(headers, "TextToSpeech", "speak", "stop", "isLanguageSupported");
        addHeader(headers, "SpeechRecognition", "available", "start", "stop", "checkPermissions", "requestPermissions");
        addHeader(headers, "KeepAwake", "keepAwake", "allowSleep", "isSupported");
        addHeader(headers, "GoogleAuth", "signIn", "getPendingResult", "isAvailable");
        addHeader(headers, "Theme", "set", "getSystem");
        addHeader(headers, "DurableStore", "putMany", "getMany", "keys", "removeMany", "info");
        addHeader(headers, "SecureStore", "get", "set");
        addHeader(headers, "StudyAlarms", "sync", "status", "openExactAlarmSettings", "getLaunchAction", "test", "pickTone", "previewTone", "stopTone");
        boolean debug = (getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        return "window.Capacitor = { DEBUG: " + debug + ", isLoggingEnabled: false, Plugins: {} };\n" +
            "window.WEBVIEW_SERVER_URL = '" + ORIGIN + "';\n" +
            readAsset("native-bridge.js") + "\n" +
            "window.Capacitor.PluginHeaders = " + headers + ";\n";
    }

    private static void addHeader(JSONArray headers, String plugin, String... promiseMethods) {
        try {
            JSONArray methods = new JSONArray();
            for (String m : promiseMethods) methods.put(new JSONObject().put("name", m).put("rtype", "promise"));
            methods.put(new JSONObject().put("name", "addListener").put("rtype", "none"));
            methods.put(new JSONObject().put("name", "removeListener").put("rtype", "none"));
            methods.put(new JSONObject().put("name", "removeAllListeners").put("rtype", "promise"));
            headers.put(new JSONObject().put("name", plugin).put("methods", methods));
        } catch (JSONException ignored) { }
    }

    private class LocalAssetClient extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            if (!"localhost".equals(url.getHost())) return null;
            String path = url.getPath() == null || url.getPath().equals("/") ? "/index.html" : url.getPath();
            String asset = "public" + path;
            String mime = mimeFor(path);
            try {
                if (path.equals("/index.html")) return html(asset);
                InputStream in = getAssets().open(asset);
                WebResourceResponse r = new WebResourceResponse(mime, mime.startsWith("text/") || mime.endsWith("javascript") || mime.endsWith("json") ? "UTF-8" : null, in);
                Map<String, String> h = new HashMap<>();
                h.put("Cache-Control", "no-cache");
                r.setResponseHeaders(h);
                return r;
            } catch (IOException e) {
                // SPA fallback: unknown paths without an extension serve index.html
                if (!path.substring(path.lastIndexOf('/') + 1).contains(".")) {
                    try { return html("public/index.html"); } catch (IOException ignored) { }
                }
                return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", null, new ByteArrayInputStream(new byte[0]));
            }
        }

        private WebResourceResponse html(String asset) throws IOException {
            String page = readAsset(asset);
            if (page.isEmpty()) throw new IOException("empty");
            String script = "<script>" + injectedJs + "</script>";
            int head = page.indexOf("<head>");
            page = head >= 0 ? page.substring(0, head + 6) + "\n" + script + page.substring(head + 6) : script + page;
            return new WebResourceResponse("text/html", "UTF-8", new ByteArrayInputStream(page.getBytes(StandardCharsets.UTF_8)));
        }

        @Override
        public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail detail) {
            // Without this, a crashed or killed web renderer closes the whole app.
            Log.e(TAG, "WebView renderer gone, crashed=" + detail.didCrash());
            long now = System.currentTimeMillis();
            if (now - lastRendererRestart < 15000) {
                rendererRestarts++;
            } else {
                rendererRestarts = 0;
            }
            lastRendererRestart = now;
            if (rendererRestarts < 2) {
                runOnUiThread(new Runnable() { @Override public void run() { recreate(); } });
            } else {
                runOnUiThread(new Runnable() { @Override public void run() {
                    android.widget.TextView t = new android.widget.TextView(MainActivity.this);
                    t.setText("EduQuestAI could not display its screen. Close the app and open it again.");
                    t.setTextColor(Color.parseColor("#1F1E1D"));
                    t.setTextSize(16);
                    t.setPadding(48, 96, 48, 48);
                    t.setBackgroundColor(CANVAS);
                    setContentView(t);
                } });
            }
            return true;
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            if ("localhost".equals(url.getHost())) return false;
            openExternal(url.toString());
            return true;
        }
    }

    private static String mimeFor(String path) {
        String p = path.toLowerCase(Locale.ROOT);
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js") || p.endsWith(".mjs")) return "application/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".webp")) return "image/webp";
        if (p.endsWith(".ico")) return "image/x-icon";
        if (p.endsWith(".woff2")) return "font/woff2";
        if (p.endsWith(".woff")) return "font/woff";
        if (p.endsWith(".wasm")) return "application/wasm";
        return "application/octet-stream";
    }

    // ------------------------------------------------------------------ bridge

    private class Bridge {
        @JavascriptInterface
        public void postMessage(final String json) {
            // The durable data copy can send megabytes: parse and hand it to its own
            // thread here (the bridge's thread), never on the UI thread.
            if (json.indexOf("\"DurableStore\"") > 0) {
                try {
                    JSONObject call = new JSONObject(json);
                    if ("DurableStore".equals(call.optString("pluginId"))) {
                        JSONObject o = call.optJSONObject("options");
                        durableCall(call, call.optString("methodName"), o == null ? new JSONObject() : o);
                        return;
                    }
                } catch (Exception e) {
                    Log.e(TAG, "Bad bridge message", e);
                    return;
                }
            }
            main.post(new Runnable() { @Override public void run() {
                try {
                    JSONObject call = new JSONObject(json);
                    if (!call.has("pluginId")) return; // logging / js.error messages
                    dispatch(call);
                } catch (Exception e) {
                    Log.e(TAG, "Bad bridge message", e);
                }
            } });
        }
    }

    private void dispatch(JSONObject call) {
        String plugin = call.optString("pluginId");
        String method = call.optString("methodName");
        JSONObject o = call.optJSONObject("options");
        if (o == null) o = new JSONObject();
        try {
            if (method.equals("addListener")) { addListener(call, plugin, o.optString("eventName")); return; }
            if (method.equals("removeListener") || method.equals("removeAllListeners")) { removeListeners(call, plugin, o); return; }
            if (plugin.equals("DurableStore")) { durableCall(call, method, o); return; }
            if (plugin.equals("SecureStore")) { secureCall(call, method, o); return; }
            switch (plugin + "." + method) {
                case "App.minimizeApp": moveTaskToBack(true); resolve(call, null, false); break;
                case "App.exitApp": finish(); resolve(call, null, false); break;
                case "App.getInfo": resolve(call, new JSONObject().put("id", getPackageName()).put("name", "EduQuestAI"), false); break;
                case "Browser.open": openExternal(o.getString("url")); resolve(call, null, false); break;
                case "Browser.close": resolve(call, null, false); break;
                case "Filesystem.writeFile": writeFile(call, o); break;
                case "Filesystem.getUri": resolve(call, new JSONObject().put("uri", Uri.fromFile(new File(getCacheDir(), o.optString("path"))).toString()), false); break;
                case "Share.canShare": resolve(call, new JSONObject().put("value", true), false); break;
                case "Share.share": share(call, o); break;
                case "LocalNotifications.checkPermissions": resolve(call, new JSONObject().put("display", notificationPermission()), false); break;
                case "LocalNotifications.requestPermissions": requestNotificationPermission(call); break;
                case "LocalNotifications.schedule": scheduleNotifications(call, o); break;
                case "TextToSpeech.speak": speak(call, o); break;
                case "TextToSpeech.stop": if (tts != null) tts.stop(); resolve(call, null, false); break;
                case "TextToSpeech.isLanguageSupported": resolve(call, new JSONObject().put("supported", ttsReady && tts.isLanguageAvailable(Locale.forLanguageTag(o.optString("lang", "en-US"))) >= 0), false); break;
                case "SpeechRecognition.available": resolve(call, new JSONObject().put("available", SpeechRecognizer.isRecognitionAvailable(this)), false); break;
                case "SpeechRecognition.checkPermissions": resolve(call, new JSONObject().put("speechRecognition", audioPermission()), false); break;
                case "SpeechRecognition.requestPermissions": requestAudioPermission(call); break;
                case "SpeechRecognition.start": startSpeech(call, o); break;
                case "SpeechRecognition.stop": resolve(call, null, false); break;
                case "KeepAwake.keepAwake": getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); resolve(call, null, false); break;
                case "KeepAwake.allowSleep": getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); resolve(call, null, false); break;
                case "KeepAwake.isSupported": resolve(call, new JSONObject().put("isSupported", true), false); break;
                case "GoogleAuth.isAvailable": resolve(call, new JSONObject().put("credentialManager", GoogleSignIn.hasCredentialManager()).put("browser", true), false); break;
                case "GoogleAuth.signIn": googleSignIn(call, o); break;
                case "GoogleAuth.getPendingResult": {
                    JSONObject r = new JSONObject();
                    if (pendingGoogleResult != null) r.put("result", pendingGoogleResult);
                    pendingGoogleResult = null;
                    resolve(call, r, false);
                    break;
                }
                case "Theme.set": applyTheme(o.optBoolean("dark", false)); resolve(call, null, false); break;
                case "Theme.getSystem": resolve(call, new JSONObject().put("dark", systemDark()), false); break;
                case "StudyAlarms.sync": syncAlarms(call, o); break;
                case "StudyAlarms.status": alarmStatus(call); break;
                case "StudyAlarms.openExactAlarmSettings": openExactAlarmSettings(); resolve(call, null, false); break;
                case "StudyAlarms.getLaunchAction": {
                    JSONObject r = new JSONObject();
                    if (pendingAlarmAction != null) r.put("action", pendingAlarmAction);
                    pendingAlarmAction = null;
                    resolve(call, r, false);
                    break;
                }
                case "StudyAlarms.test": {
                    StudyAlarms.ensureChannel(this);
                    StudyAlarms.test(this, o.getJSONObject("slot"), o.optInt("delaySeconds", 5));
                    resolve(call, null, false);
                    break;
                }
                case "StudyAlarms.pickTone": pickTone(call); break;
                case "StudyAlarms.previewTone":
                    AlarmTone.play(this, o.optString("tone", "classic"), o.optString("uri", ""), o.optInt("seconds", 5), false, null);
                    resolve(call, null, false);
                    break;
                case "StudyAlarms.stopTone": AlarmTone.cancel(this); resolve(call, null, false); break;
                default: reject(call, plugin + "." + method + " is not implemented in the lite shell");
            }
        } catch (Throwable e) {
            reject(call, e.getMessage() == null ? e.toString() : e.getMessage());
        }
    }

    private void addListener(JSONObject call, String plugin, String event) {
        if (plugin.equals("App") && event.equals("backButton")) backButtonListeners.add(call);
        if (plugin.equals("StudyAlarms") && event.equals("alarmAction")) alarmListeners.add(call);
        // Other events are never emitted by the lite shell; keep the call silently.
    }

    private void removeListeners(JSONObject call, String plugin, JSONObject o) {
        if (plugin.equals("App")) {
            String id = o.optString("callbackId", null);
            if (id == null) backButtonListeners.clear();
            else removeById(backButtonListeners, id);
        }
        if (plugin.equals("StudyAlarms")) {
            String id = o.optString("callbackId", null);
            if (id == null) alarmListeners.clear();
            else removeById(alarmListeners, id);
        }
        resolve(call, null, false);
    }

    private static void removeById(ArrayList<JSONObject> list, String callbackId) {
        for (int i = list.size() - 1; i >= 0; i--) {
            if (callbackId.equals(list.get(i).optString("callbackId"))) list.remove(i);
        }
    }

    // ------------------------------------------------------------------ google sign-in

    private void googleSignIn(JSONObject call, JSONObject o) {
        if (pendingGoogleCall != null) reject(pendingGoogleCall, "canceled");
        pendingGoogleCall = call;
        googleBrowserOpen = false;
        googleExchanging = false;
        final String web = o.optString("webClientId", "");
        final String androidClient = o.optString("androidClientId", "");
        if (!o.optBoolean("preferBrowser", false) && GoogleSignIn.hasCredentialManager() && !web.isEmpty()) {
            GoogleSignIn.credentialManager(this, web, new GoogleSignIn.Callback() {
                @Override public void onToken(String idToken, String method) { deliverGoogle(idToken, method, null); }
                @Override public void onError(String reason) {
                    if ("no_credential".equals(reason) && !androidClient.isEmpty()) startGoogleBrowser(androidClient);
                    else deliverGoogle(null, null, "no_credential".equals(reason) ? "Google sign-in is not set up for this app yet." : reason);
                }
            });
        } else if (!androidClient.isEmpty()) {
            startGoogleBrowser(androidClient);
        } else {
            deliverGoogle(null, null, "Google sign-in is not set up for this app yet.");
        }
    }

    private void startGoogleBrowser(String androidClientId) {
        try {
            String url = GoogleSignIn.browserAuthUrl(this, androidClientId);
            googleBrowserOpen = true;
            openExternal(url);
        } catch (Exception e) {
            deliverGoogle(null, null, "Could not open the browser.");
        }
    }

    private void handleGoogleRedirect(Intent intent) {
        googleExchanging = true;
        Uri data = intent.getData();
        setIntent(new Intent(this, MainActivity.class));
        GoogleSignIn.finishBrowser(this, data, new GoogleSignIn.Callback() {
            @Override public void onToken(String idToken, String method) { deliverGoogle(idToken, method, null); }
            @Override public void onError(String reason) { deliverGoogle(null, null, reason); }
        });
    }

    private void deliverGoogle(final String idToken, final String method, final String error) {
        main.post(new Runnable() { @Override public void run() {
            googleBrowserOpen = false;
            googleExchanging = false;
            JSONObject call = pendingGoogleCall;
            pendingGoogleCall = null;
            try {
                if (idToken != null) {
                    JSONObject r = new JSONObject().put("idToken", idToken).put("method", method);
                    if (call != null) resolve(call, r, false); else pendingGoogleResult = r;
                } else if (call != null) {
                    reject(call, error == null ? "canceled" : error);
                }
            } catch (JSONException ignored) { }
        } });
    }

    @Override
    protected void onResume() {
        super.onResume();
        // Back from the browser without finishing: the redirect (onNewIntent) comes
        // before onResume, so a still-open browser flow after a moment was abandoned.
        if (googleBrowserOpen && pendingGoogleCall != null) {
            main.postDelayed(new Runnable() { @Override public void run() {
                if (googleBrowserOpen && !googleExchanging && pendingGoogleCall != null) deliverGoogle(null, null, "canceled");
            } }, 2500);
        }
        if (webView != null) emitThemeChange();
    }

    // ------------------------------------------------------------------ theme

    private boolean darkTheme = false;
    private Boolean lastSystemDark = null;

    private boolean systemDark() {
        return (getResources().getConfiguration().uiMode & android.content.res.Configuration.UI_MODE_NIGHT_MASK)
            == android.content.res.Configuration.UI_MODE_NIGHT_YES;
    }

    /** Bars and window background follow the web app's theme. */
    private void applyTheme(boolean dark) {
        darkTheme = dark;
        int bg = dark ? Color.parseColor("#1A1918") : CANVAS;
        Window w = getWindow();
        w.setStatusBarColor(bg);
        w.setNavigationBarColor(bg);
        if (webView != null) webView.setBackgroundColor(bg);
        View root = webView == null ? null : (View) webView.getParent();
        if (root != null) root.setBackgroundColor(bg);
        try {
            if (Build.VERSION.SDK_INT >= 30) {
                android.view.WindowInsetsController c = w.getInsetsController();
                if (c != null) {
                    int light = android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                            | android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                    c.setSystemBarsAppearance(dark ? 0 : light, light);
                }
            } else {
                int flags = dark ? 0 : android.view.View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                if (!dark && Build.VERSION.SDK_INT >= 26) flags |= android.view.View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                w.getDecorView().setSystemUiVisibility(flags);
            }
        } catch (Throwable t) {
            Log.w(TAG, "Could not style system bars", t);
        }
    }

    /** Tells the page when the phone's dark mode changed (it may follow the system). */
    private void emitThemeChange() {
        boolean dark = systemDark();
        if (lastSystemDark != null && lastSystemDark == dark) return;
        lastSystemDark = dark;
        webView.evaluateJavascript("window.dispatchEvent(new CustomEvent('eq-system-theme',{detail:{dark:" + dark + "}}))", null);
    }

    @Override
    public void onConfigurationChanged(android.content.res.Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        if (webView != null) emitThemeChange();
    }

    // ------------------------------------------------------------------ study alarms

    private void syncAlarms(JSONObject call, JSONObject o) throws JSONException {
        JSONArray previous = StudyAlarms.slots(this);
        JSONArray slots = o.optJSONArray("slots");
        StudyAlarms.save(this, slots == null ? new JSONArray() : slots, o.optInt("snoozeMinutes", 10));
        AlarmTone.saveChoice(this, o.optString("tone", "classic"), o.optString("toneUri", ""), o.optInt("ringSeconds", AlarmTone.DEFAULT_SECONDS));
        StudyAlarms.ensureChannel(this);
        int armed = StudyAlarms.scheduleAll(this, previous);
        resolve(call, new JSONObject().put("scheduled", armed).put("exact", StudyAlarms.canExact(this)), false);
    }

    private void alarmStatus(JSONObject call) throws JSONException {
        JSONObject r = new JSONObject()
            .put("exact", StudyAlarms.canExact(this))
            .put("notifications", notificationPermission());
        long next = StudyAlarms.nextAt(this);
        if (next > 0) r.put("nextAt", next);
        resolve(call, r, false);
    }

    private void openExactAlarmSettings() {
        if (Build.VERSION.SDK_INT < 31) return;
        try {
            startActivity(new Intent(android.provider.Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + getPackageName())));
        } catch (ActivityNotFoundException e) {
            try {
                startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())));
            } catch (ActivityNotFoundException ignored) { }
        }
    }

    private void send(JSONObject call, boolean success, JSONObject data, String error, boolean keep) {
        try {
            JSONObject r = new JSONObject();
            r.put("callbackId", call.optString("callbackId"));
            r.put("pluginId", call.optString("pluginId"));
            r.put("methodName", call.optString("methodName"));
            r.put("success", success);
            if (success) r.put("data", data == null ? new JSONObject() : data);
            else r.put("error", new JSONObject().put("message", error));
            if (!keep) r.put("save", false);
            String js = "window.Capacitor && window.Capacitor.fromNative(" + r + ")";
            main.post(new Runnable() { @Override public void run() { webView.evaluateJavascript(js, null); } });
        } catch (JSONException e) {
            Log.e(TAG, "send failed", e);
        }
    }

    private void resolve(JSONObject call, JSONObject data, boolean keep) { send(call, true, data, null, keep); }

    // Durable copy of user data (files/userdata), on its own background thread.
    private DurableStore durableStore;

    private synchronized void durableCall(final JSONObject call, String method, JSONObject o) {
        if (durableStore == null) durableStore = new DurableStore(getApplicationContext());
        durableStore.call(method, o, new DurableStore.Result() {
            @Override public void ok(JSONObject data) { resolve(call, data, false); }
            @Override public void fail(String message) { reject(call, message); }
        });
    }

    // AI keys, encrypted with the phone's Keystore, on its own background thread.
    private SecureStore secureStore;

    private synchronized void secureCall(final JSONObject call, String method, JSONObject o) {
        if (secureStore == null) secureStore = new SecureStore(getApplicationContext());
        secureStore.call(method, o, new SecureStore.Result() {
            @Override public void ok(JSONObject data) { resolve(call, data, false); }
            @Override public void fail(String message) { reject(call, message); }
        });
    }

    private void reject(JSONObject call, String message) { send(call, false, null, message, false); }

    // ------------------------------------------------------------------ plugins

    private void openExternal(String url) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (ActivityNotFoundException e) {
            Log.w(TAG, "No browser for " + url);
        }
    }

    private void writeFile(JSONObject call, JSONObject o) throws IOException, JSONException {
        String name = new File(o.getString("path")).getName(); // cache dir only, no traversal
        File file = new File(getCacheDir(), name);
        byte[] bytes = o.has("encoding")
            ? o.getString("data").getBytes(StandardCharsets.UTF_8)
            : Base64.decode(o.getString("data"), Base64.DEFAULT);
        try (FileOutputStream out = new FileOutputStream(file)) { out.write(bytes); }
        resolve(call, new JSONObject().put("uri", Uri.fromFile(file).toString()), false);
    }

    private void share(JSONObject call, JSONObject o) throws JSONException {
        JSONArray files = o.optJSONArray("files");
        Intent send = new Intent(files != null && files.length() > 1 ? Intent.ACTION_SEND_MULTIPLE : Intent.ACTION_SEND);
        String text = o.optString("text", "");
        if (!o.optString("url", "").isEmpty()) text = (text + " " + o.optString("url")).trim();
        if (!text.isEmpty()) send.putExtra(Intent.EXTRA_TEXT, text);
        if (!o.optString("title", "").isEmpty()) send.putExtra(Intent.EXTRA_SUBJECT, o.optString("title"));
        String type = "text/plain";
        if (files != null && files.length() > 0) {
            ArrayList<Uri> uris = new ArrayList<>();
            for (int i = 0; i < files.length(); i++) {
                String name = new File(Uri.parse(files.getString(i)).getPath()).getName();
                uris.add(Uri.parse("content://" + getPackageName() + ".files/" + Uri.encode(name)));
                type = mimeFor(name);
            }
            if (uris.size() == 1) send.putExtra(Intent.EXTRA_STREAM, uris.get(0));
            else send.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        }
        send.setType(type);
        Intent chooser = Intent.createChooser(send, o.optString("dialogTitle", "Share"));
        chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        startActivity(chooser);
        resolve(call, new JSONObject().put("activityType", ""), false);
    }

    private String notificationPermission() {
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return "prompt";
        return nm.areNotificationsEnabled() ? "granted" : "denied";
    }

    private void requestNotificationPermission(JSONObject call) throws JSONException {
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            pendingNotificationPerm = call;
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIFICATIONS);
        } else {
            resolve(call, new JSONObject().put("display", notificationPermission()), false);
        }
    }

    private void scheduleNotifications(JSONObject call, JSONObject o) throws JSONException {
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL_ID) == null) {
            nm.createNotificationChannel(new NotificationChannel(CHANNEL_ID, "Revision reminders", NotificationManager.IMPORTANCE_DEFAULT));
        }
        JSONArray list = o.optJSONArray("notifications");
        JSONArray ids = new JSONArray();
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        android.app.PendingIntent pi = android.app.PendingIntent.getActivity(this, 0, open, android.app.PendingIntent.FLAG_IMMUTABLE);
        for (int i = 0; list != null && i < list.length(); i++) {
            JSONObject n = list.getJSONObject(i);
            int id = n.optInt("id", (int) (System.currentTimeMillis() & 0xffffff));
            Notification.Builder builder = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(this, CHANNEL_ID)
                : new Notification.Builder(this);
            Notification notification = builder
                .setSmallIcon(R.drawable.ic_stat_notify)
                .setColor(Color.parseColor("#C96442"))
                .setContentTitle(n.optString("title"))
                .setContentText(n.optString("body"))
                .setStyle(new Notification.BigTextStyle().bigText(n.optString("body")))
                .setContentIntent(pi)
                .setAutoCancel(true)
                .build();
            try { nm.notify(id, notification); } catch (SecurityException ignored) { }
            ids.put(new JSONObject().put("id", id));
        }
        resolve(call, new JSONObject().put("notifications", ids), false);
    }

    private String ttsLang = null;

    private void speak(JSONObject call, JSONObject o) {
        if (tts == null || !ttsReady) { reject(call, "Text-to-speech is not ready"); return; }
        String lang = o.optString("lang", "en-US");
        if (!lang.equals(ttsLang)) {
            useBestVoice(Locale.forLanguageTag(lang));
            ttsLang = lang;
        }
        tts.setSpeechRate((float) o.optDouble("rate", 1.0));
        tts.setPitch((float) o.optDouble("pitch", 1.0));
        String id = UUID.randomUUID().toString();
        pendingTts.put(id, call);
        Bundle params = new Bundle();
        params.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, (float) o.optDouble("volume", 1.0));
        int queue = o.optInt("queueStrategy", 0) == 1 ? TextToSpeech.QUEUE_ADD : TextToSpeech.QUEUE_FLUSH;
        if (tts.speak(o.optString("text"), queue, params, id) != TextToSpeech.SUCCESS) {
            finishTts(id, false, "Text-to-speech failed");
        }
    }

    /**
     * The most natural installed voice for the language: highest quality
     * (neural voices report HIGH or VERY_HIGH), same country first, offline
     * voices before network ones so speech never waits on the connection.
     */
    private void useBestVoice(Locale want) {
        try {
            android.speech.tts.Voice best = null;
            int bestScore = Integer.MIN_VALUE;
            java.util.Set<android.speech.tts.Voice> voices = tts.getVoices();
            if (voices != null) {
                for (android.speech.tts.Voice v : voices) {
                    Locale l = v.getLocale();
                    if (l == null || !l.getLanguage().equals(want.getLanguage())) continue;
                    java.util.Set<String> f = v.getFeatures();
                    if (f != null && f.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) continue;
                    int score = v.getQuality();
                    if (!want.getCountry().isEmpty() && want.getCountry().equalsIgnoreCase(l.getCountry())) score += 200;
                    else if ("en".equals(want.getLanguage()) && "GB".equalsIgnoreCase(l.getCountry())) score += 60;
                    else if ("en".equals(want.getLanguage()) && "US".equalsIgnoreCase(l.getCountry())) score += 50;
                    if (v.isNetworkConnectionRequired()) score -= 40;
                    score -= v.getLatency() / 20;
                    if (score > bestScore) { bestScore = score; best = v; }
                }
            }
            if (best != null && tts.setVoice(best) == TextToSpeech.SUCCESS) {
                Log.i(TAG, "TTS voice " + best.getName() + " q=" + best.getQuality());
                return;
            }
            if (tts.setLanguage(want) < 0) tts.setLanguage(Locale.US);
        } catch (Throwable t) {
            Log.w(TAG, "Could not choose a voice", t);
            try { tts.setLanguage(want); } catch (Throwable ignored) { }
        }
    }

    private void finishTts(final String id, final boolean ok, final String error) {
        main.post(new Runnable() { @Override public void run() {
            JSONObject call = pendingTts.remove(id);
            if (call == null) return;
            if (ok) resolve(call, null, false); else reject(call, error);
        } });
    }

    /**
     * The in-app answer recorder (getUserMedia) may use the microphone; nothing
     * else is granted. A request from the app's own page that asks for audio
     * capture is granted exactly the resources it asked for, once Android has
     * given the app RECORD_AUDIO.
     */
    private void grantMicrophone(PermissionRequest request) {
        String[] res = request.getResources();
        Uri origin = request.getOrigin();
        boolean ok = res != null && res.length > 0;
        ArrayList<String> needed = new ArrayList<>();
        if (ok) for (String r : res) {
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) needed.add(Manifest.permission.RECORD_AUDIO);
            else if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) needed.add(Manifest.permission.CAMERA);
            else ok = false;
        }
        if (!ok || origin == null || !"localhost".equals(origin.getHost())) {
            request.deny();
            return;
        }
        ArrayList<String> missing = new ArrayList<>();
        for (String p : needed) if (checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) missing.add(p);
        if (missing.isEmpty()) {
            request.grant(request.getResources());
        } else {
            if (pendingWebAudio != null) pendingWebAudio.deny();
            pendingWebAudio = request;
            requestPermissions(missing.toArray(new String[0]), REQ_WEB_AUDIO);
        }
    }

    private static final String[][] EXT_MIME = {
        {".jpg", "image/jpeg"}, {".jpeg", "image/jpeg"}, {".png", "image/png"}, {".webp", "image/webp"}, {".heic", "image/heic"},
        {".pdf", "application/pdf"}, {".doc", "application/msword"},
        {".docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"},
        {".rtf", "application/rtf"}, {".txt", "text/plain"}, {".md", "text/markdown"}, {".csv", "text/csv"},
        {".ppt", "application/vnd.ms-powerpoint"},
        {".pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"},
        {".xls", "application/vnd.ms-excel"},
        {".xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"},
    };

    /**
     * <input type="file">: the system picker, several files at once when the
     * input allows it. Images only (Lens gallery) opens the gallery picker; any
     * other accept list opens the document picker filtered to those types
     * (phones label .md and .heic inconsistently, so text/* and image/* are
     * always included alongside).
     */
    private boolean showFilePicker(android.webkit.ValueCallback<Uri[]> callback, WebChromeClient.FileChooserParams params) {
        if (pendingFiles != null) pendingFiles.onReceiveValue(null);
        pendingFiles = callback;
        java.util.LinkedHashSet<String> mimes = new java.util.LinkedHashSet<>();
        boolean imagesOnly = true;
        String[] accept = params.getAcceptTypes();
        if (accept != null) for (String raw : accept) for (String a : raw.split(",")) {
            String t = a.trim().toLowerCase(Locale.ROOT);
            if (t.isEmpty()) continue;
            if (t.startsWith(".")) {
                for (String[] em : EXT_MIME) if (em[0].equals(t)) mimes.add(em[1]);
                if (!t.matches("\\.(jpe?g|png|webp|heic|heif)")) imagesOnly = false;
            } else {
                mimes.add(t);
                if (!t.startsWith("image/")) imagesOnly = false;
            }
        }
        if (mimes.isEmpty()) { imagesOnly = false; mimes.add("*/*"); }
        boolean multiple = params.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE;
        Intent i;
        if (imagesOnly) {
            i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*");
        } else {
            mimes.add("text/*");
            mimes.add("image/*");
            i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                .putExtra(Intent.EXTRA_MIME_TYPES, mimes.toArray(new String[0]));
        }
        i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple);
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            startActivityForResult(i, REQ_FILES);
            return true;
        } catch (ActivityNotFoundException e) {
            pendingFiles = null;
            callback.onReceiveValue(null);
            return true;
        }
    }

    private void finishFileChooser(int resultCode, Intent data) {
        android.webkit.ValueCallback<Uri[]> cb = pendingFiles;
        pendingFiles = null;
        if (cb == null) return;
        if (resultCode != RESULT_OK || data == null) { cb.onReceiveValue(null); return; }
        ArrayList<Uri> uris = new ArrayList<>();
        android.content.ClipData clip = data.getClipData();
        if (clip != null) for (int k = 0; k < clip.getItemCount(); k++) {
            Uri u = clip.getItemAt(k).getUri();
            if (u != null) uris.add(u);
        }
        if (uris.isEmpty() && data.getData() != null) uris.add(data.getData());
        cb.onReceiveValue(uris.isEmpty() ? null : uris.toArray(new Uri[0]));
    }

    private String audioPermission() {
        return checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED ? "granted" : "prompt";
    }

    private void requestAudioPermission(JSONObject call) throws JSONException {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            resolve(call, new JSONObject().put("speechRecognition", "granted"), false);
        } else {
            pendingAudioPerm = call;
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_AUDIO);
        }
    }

    private void startSpeech(JSONObject call, JSONObject o) {
        Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, o.optString("language", "en-US"));
        i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, o.optInt("maxResults", 1));
        if (!o.optString("prompt", "").isEmpty()) i.putExtra(RecognizerIntent.EXTRA_PROMPT, o.optString("prompt"));
        try {
            pendingSpeech = call;
            startActivityForResult(i, REQ_SPEECH);
        } catch (ActivityNotFoundException e) {
            pendingSpeech = null;
            reject(call, "Speech recognition is not available on this device");
        }
    }

    /** Lets the student pick an audio file for the alarm; keeps read access across restarts. */
    private void pickTone(JSONObject call) {
        if (pendingTone != null) reject(pendingTone, "canceled");
        pendingTone = call;
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("audio/*")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        try {
            startActivityForResult(i, REQ_TONE);
        } catch (ActivityNotFoundException e) {
            pendingTone = null;
            reject(call, "No file picker on this phone");
        }
    }

    private void finishPickTone(int resultCode, Intent data) {
        JSONObject call = pendingTone;
        pendingTone = null;
        if (call == null) return;
        if (resultCode != RESULT_OK || data == null || data.getData() == null) { reject(call, "canceled"); return; }
        Uri uri = data.getData();
        try {
            getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (Throwable t) {
            Log.w(TAG, "No persistable permission for " + uri, t);
        }
        String name = "Custom sound";
        android.database.Cursor c = null;
        try {
            c = getContentResolver().query(uri, new String[]{android.provider.OpenableColumns.DISPLAY_NAME}, null, null, null);
            if (c != null && c.moveToFirst() && !c.isNull(0)) name = c.getString(0);
        } catch (Throwable ignored) {
        } finally {
            if (c != null) c.close();
        }
        try {
            resolve(call, new JSONObject().put("uri", uri.toString()).put("name", name), false);
        } catch (JSONException e) {
            reject(call, e.getMessage());
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_TONE) { finishPickTone(resultCode, data); return; }
        if (requestCode == REQ_FILES) { finishFileChooser(resultCode, data); return; }
        if (requestCode != REQ_SPEECH || pendingSpeech == null) return;
        JSONObject call = pendingSpeech;
        pendingSpeech = null;
        if (resultCode != RESULT_OK || data == null) { reject(call, "No speech input"); return; }
        ArrayList<String> matches = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
        try {
            resolve(call, new JSONObject().put("matches", new JSONArray(matches == null ? new ArrayList<String>() : matches)), false);
        } catch (JSONException e) {
            reject(call, e.getMessage());
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
        try {
            if (requestCode == REQ_NOTIFICATIONS && pendingNotificationPerm != null) {
                resolve(pendingNotificationPerm, new JSONObject().put("display", granted ? "granted" : "denied"), false);
                pendingNotificationPerm = null;
            } else if (requestCode == REQ_WEB_AUDIO && pendingWebAudio != null) {
                boolean all = grantResults.length > 0;
                for (int g : grantResults) if (g != PackageManager.PERMISSION_GRANTED) all = false;
                if (all) pendingWebAudio.grant(pendingWebAudio.getResources()); else pendingWebAudio.deny();
                pendingWebAudio = null;
            } else if (requestCode == REQ_AUDIO && pendingAudioPerm != null) {
                resolve(pendingAudioPerm, new JSONObject().put("speechRecognition", granted ? "granted" : "denied"), false);
                pendingAudioPerm = null;
            }
        } catch (JSONException ignored) { }
    }
}
