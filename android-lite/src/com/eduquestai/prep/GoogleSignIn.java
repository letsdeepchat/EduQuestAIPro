package com.eduquestai.prep;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.OutcomeReceiver;
import android.util.Base64;
import android.util.Log;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;

/**
 * "Continue with Google" without Google Play services libraries (the lite
 * shell has no Gradle and no AndroidX), returning a Google ID token that the
 * web app hands to Firebase (signInWithCredential).
 *
 * Android 14+: the platform Credential Manager (android.credentials) with the
 * Google ID credential type, the same request the androidx googleid library
 * builds (GetGoogleIdOption): Google Play services shows its account sheet and
 * one tap returns the ID token. The calling app is recognised by package name
 * and signing certificate (an Android OAuth client in the Firebase project).
 *
 * Android 9-13, or when Credential Manager has no Google account to offer:
 * OAuth 2.0 authorization code with PKCE in the browser (RFC 8252), redirect
 * to the app's custom scheme app.eduquestai.com:/oauth2redirect (enable
 * "custom URI scheme" on the Android client), code exchanged for the ID token.
 */
final class GoogleSignIn {
    static final String TAG = "EduQuestGoogle";
    private static final String P = "com.google.android.libraries.identity.googleid.";
    static final String TYPE_GOOGLE_ID = P + "TYPE_GOOGLE_ID_TOKEN_CREDENTIAL";
    static final String REDIRECT_SCHEME = "app.eduquestai.com"; // the application id (Google's Android OAuth clients require it)
    static final String REDIRECT_URI = REDIRECT_SCHEME + ":/oauth2redirect";
    private static final String PREFS = "google_oauth";

    interface Callback {
        void onToken(String idToken, String method);
        /** reason: "canceled", "no_credential" (fall back to the browser) or a message. */
        void onError(String reason);
    }

    private GoogleSignIn() { }

    static boolean hasCredentialManager() {
        return Build.VERSION.SDK_INT >= 34;
    }

    // ---------------------------------------------------------------- Credential Manager

    static void credentialManager(final Activity activity, String webClientId, final Callback cb) {
        if (!hasCredentialManager()) { cb.onError("no_credential"); return; }
        CredentialManagerImpl.request(activity, webClientId, cb);
    }

    /** Separate class so older Android never loads the android.credentials types. */
    private static final class CredentialManagerImpl {
        static void request(final Activity activity, String webClientId, final Callback cb) {
            try {
                android.credentials.CredentialManager cm = activity.getSystemService(android.credentials.CredentialManager.class);
                if (cm == null) { cb.onError("no_credential"); return; }
                Bundle data = new Bundle();
                data.putString(P + "BUNDLE_KEY_SERVER_CLIENT_ID", webClientId);
                data.putBoolean(P + "BUNDLE_KEY_FILTER_BY_AUTHORIZED_ACCOUNTS", false);
                data.putBoolean(P + "BUNDLE_KEY_AUTO_SELECT_ENABLED", false);
                data.putBoolean(P + "BUNDLE_KEY_REQUEST_VERIFIED_PHONE_NUMBER", false);
                data.putBoolean("androidx.credentials.BUNDLE_KEY_IS_AUTO_SELECT_ALLOWED", false);
                android.credentials.CredentialOption option = new android.credentials.CredentialOption.Builder(TYPE_GOOGLE_ID, data, data)
                    .setIsSystemProviderRequired(true)
                    .build();
                android.credentials.GetCredentialRequest request = new android.credentials.GetCredentialRequest.Builder(new Bundle())
                    .addCredentialOption(option)
                    .build();
                cm.getCredential(activity, request, new CancellationSignal(), activity.getMainExecutor(),
                    new OutcomeReceiver<android.credentials.GetCredentialResponse, android.credentials.GetCredentialException>() {
                        @Override
                        public void onResult(android.credentials.GetCredentialResponse response) {
                            android.credentials.Credential c = response.getCredential();
                            String token = c == null ? null : c.getData().getString(P + "BUNDLE_KEY_ID_TOKEN");
                            if (token != null && !token.isEmpty()) cb.onToken(token, "credential-manager");
                            else cb.onError("no_credential");
                        }

                        @Override
                        public void onError(android.credentials.GetCredentialException e) {
                            String type = e.getType();
                            Log.w(TAG, "Credential Manager: " + type + " " + e.getMessage());
                            if (android.credentials.GetCredentialException.TYPE_USER_CANCELED.equals(type)
                                || "android.credentials.GetCredentialException.TYPE_INTERRUPTED".equals(type)) {
                                cb.onError("canceled");
                            } else {
                                // No Google account offered, provider missing, or the app is not
                                // registered yet: the browser route still works.
                                cb.onError("no_credential");
                            }
                        }
                    });
            } catch (Throwable t) {
                Log.w(TAG, "Credential Manager unavailable", t);
                cb.onError("no_credential");
            }
        }
    }

    // ---------------------------------------------------------------- browser (PKCE)

    private static String b64url(byte[] bytes) {
        return Base64.encodeToString(bytes, Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP);
    }

    private static String enc(String s) {
        try { return URLEncoder.encode(s, "UTF-8"); } catch (Exception e) { return s; }
    }

    /** Builds the authorization URL and remembers the verifier and state (the app may be killed meanwhile). */
    static String browserAuthUrl(Context ctx, String androidClientId) throws Exception {
        SecureRandom rnd = new SecureRandom();
        byte[] v = new byte[48];
        rnd.nextBytes(v);
        String verifier = b64url(v);
        byte[] s = new byte[16];
        rnd.nextBytes(s);
        String state = b64url(s);
        String challenge = b64url(MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(StandardCharsets.US_ASCII)));
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString("verifier", verifier)
            .putString("state", state)
            .putString("client", androidClientId)
            .putLong("at", System.currentTimeMillis())
            .commit();
        return "https://accounts.google.com/o/oauth2/v2/auth"
            + "?client_id=" + enc(androidClientId)
            + "&redirect_uri=" + enc(REDIRECT_URI)
            + "&response_type=code"
            + "&scope=" + enc("openid email profile")
            + "&code_challenge=" + challenge
            + "&code_challenge_method=S256"
            + "&state=" + state
            + "&prompt=select_account";
    }

    static boolean isRedirect(Intent intent) {
        Uri u = intent == null ? null : intent.getData();
        return u != null && REDIRECT_SCHEME.equals(u.getScheme());
    }

    /** Handles app.eduquestai.com:/oauth2redirect?code=...&state=... on a background thread. */
    static void finishBrowser(final Context ctx, Uri redirect, final Callback cb) {
        final SharedPreferences prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        final String verifier = prefs.getString("verifier", null);
        final String state = prefs.getString("state", null);
        final String client = prefs.getString("client", null);
        prefs.edit().clear().apply(); // single use
        String error = redirect.getQueryParameter("error");
        final String code = redirect.getQueryParameter("code");
        if (error != null) { cb.onError("access_denied".equals(error) ? "canceled" : error); return; }
        if (code == null || verifier == null || state == null || !state.equals(redirect.getQueryParameter("state"))) {
            cb.onError("Sign-in expired. Try again.");
            return;
        }
        new Thread(new Runnable() {
            @Override
            public void run() {
                HttpURLConnection conn = null;
                try {
                    String body = "code=" + enc(code)
                        + "&client_id=" + enc(client)
                        + "&redirect_uri=" + enc(REDIRECT_URI)
                        + "&code_verifier=" + enc(verifier)
                        + "&grant_type=authorization_code";
                    conn = (HttpURLConnection) new URL("https://oauth2.googleapis.com/token").openConnection();
                    conn.setRequestMethod("POST");
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(15000);
                    conn.setDoOutput(true);
                    conn.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
                    try (OutputStream out = conn.getOutputStream()) { out.write(body.getBytes(StandardCharsets.UTF_8)); }
                    int status = conn.getResponseCode();
                    InputStream in = status < 400 ? conn.getInputStream() : conn.getErrorStream();
                    ByteArrayOutputStream buf = new ByteArrayOutputStream();
                    byte[] b = new byte[4096];
                    int n;
                    while (in != null && (n = in.read(b)) > 0) buf.write(b, 0, n);
                    JSONObject json = new JSONObject(new String(buf.toByteArray(), StandardCharsets.UTF_8));
                    String token = json.optString("id_token", "");
                    if (status < 400 && !token.isEmpty()) cb.onToken(token, "browser");
                    else cb.onError("Google refused the sign-in (" + json.optString("error", "HTTP " + status) + ").");
                } catch (Exception e) {
                    Log.w(TAG, "Token exchange failed", e);
                    cb.onError("No connection. Try again.");
                } finally {
                    if (conn != null) conn.disconnect();
                }
            }
        }).start();
    }
}
