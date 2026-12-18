/**
 * "Continue with Google". In the Android app (lite shell) the native
 * GoogleAuth plugin returns a Google ID token: Android 14+ through the
 * platform Credential Manager (one-tap account sheet), older phones through
 * the browser with PKCE. Firebase then signs in with that token. On the web
 * Firebase's own popup is used.
 */
import { registerPlugin } from '@capacitor/core';
import { isNativeApp } from '../../lib/native';
import firebaseConfig from '../../firebase-applet-config.json';

/**
 * OAuth clients of the Firebase project (gen-lang-client-0547070915).
 * WEB: Authentication > Sign-in method > Google > Web SDK configuration.
 * ANDROID: the Android client for com.eduquestai.prep + the signing SHA-1,
 * with "custom URI scheme" enabled (browser route on Android 9-13).
 */
export const GOOGLE_WEB_CLIENT_ID: string = (firebaseConfig as any).oAuthClientId || '';
export const GOOGLE_ANDROID_CLIENT_ID: string = (firebaseConfig as any).androidOAuthClientId || '';

interface GoogleAuthPlugin {
  isAvailable(): Promise<{ credentialManager: boolean; browser: boolean }>;
  signIn(o: { webClientId: string; androidClientId: string; preferBrowser?: boolean }): Promise<{ idToken: string; method: string }>;
  getPendingResult(): Promise<{ result?: { idToken: string; method: string } }>;
}

const GoogleAuth = registerPlugin<GoogleAuthPlugin>('GoogleAuth');

export const hasNativeGoogle = (): boolean => {
  if (!isNativeApp()) return false;
  try {
    return !!((window as any).Capacitor?.PluginHeaders as { name: string }[] | undefined)?.some(h => h.name === 'GoogleAuth');
  } catch {
    return false;
  }
};

/** Whether the Google button can work here at all. */
export const googleSignInAvailable = (): boolean =>
  !isNativeApp() || (hasNativeGoogle() && !!(GOOGLE_WEB_CLIENT_ID || GOOGLE_ANDROID_CLIENT_ID));

export async function nativeGoogleIdToken(): Promise<string> {
  const r = await GoogleAuth.signIn({ webClientId: GOOGLE_WEB_CLIENT_ID, androidClientId: GOOGLE_ANDROID_CLIENT_ID });
  return r.idToken;
}

/** A browser sign-in that finished after Android had closed the app. */
export async function pendingNativeGoogleIdToken(): Promise<string | null> {
  if (!hasNativeGoogle()) return null;
  try {
    return (await GoogleAuth.getPendingResult()).result?.idToken || null;
  } catch {
    return null;
  }
}
