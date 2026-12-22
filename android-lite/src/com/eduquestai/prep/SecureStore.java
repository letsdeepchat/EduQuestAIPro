package com.eduquestai.prep;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Small secrets (the student's AI keys), encrypted with AES-GCM under a key
 * that never leaves the phone's Keystore. Only the ciphertext is stored, in
 * the app's private preferences. The entry's name is authenticated with it,
 * so one entry can't be passed off as another. Runs on one background thread.
 */
final class SecureStore {
    interface Result {
        void ok(JSONObject data);
        void fail(String message);
    }

    private static final String PREFS = "secure_store";
    private static final String KEY_ALIAS = "eduquest_secrets";
    private static final String KEYSTORE = "AndroidKeyStore";
    private static final String TRANSFORMATION = "AES/GCM/NoPadding";
    private static final int TAG_BITS = 128;

    private final SharedPreferences prefs;
    private final ExecutorService io = Executors.newSingleThreadExecutor();

    SecureStore(Context context) {
        prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    void call(final String method, final JSONObject o, final Result result) {
        io.execute(new Runnable() {
            @Override public void run() {
                try {
                    String key = o.getString("key");
                    if ("get".equals(method)) {
                        String value = get(key);
                        result.ok(new JSONObject().put("value", value == null ? JSONObject.NULL : value));
                    } else if ("set".equals(method)) {
                        set(key, o.getString("value"));
                        result.ok(null);
                    } else {
                        throw new IllegalArgumentException("SecureStore." + method + " is not implemented");
                    }
                } catch (Throwable e) {
                    // Never includes the value.
                    result.fail(e.getClass().getSimpleName());
                }
            }
        });
    }

    private String get(String name) throws Exception {
        String stored = prefs.getString(name, null);
        if (stored == null) return null;
        String[] parts = stored.split(":", 2);
        SecretKey key = existingKey();
        if (key == null || parts.length != 2) return null;
        Cipher cipher = Cipher.getInstance(TRANSFORMATION);
        cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, Base64.decode(parts[0], Base64.NO_WRAP)));
        cipher.updateAAD(name.getBytes(StandardCharsets.UTF_8));
        return new String(cipher.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), StandardCharsets.UTF_8);
    }

    private void set(String name, String value) throws Exception {
        SecretKey key = existingKey();
        if (key == null) key = createKey();
        Cipher cipher = Cipher.getInstance(TRANSFORMATION);
        cipher.init(Cipher.ENCRYPT_MODE, key); // the Keystore picks a fresh IV each time
        cipher.updateAAD(name.getBytes(StandardCharsets.UTF_8));
        byte[] sealed = cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
        String stored = Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP) + ":" + Base64.encodeToString(sealed, Base64.NO_WRAP);
        if (!prefs.edit().putString(name, stored).commit()) throw new IllegalStateException("Not saved");
    }

    private static SecretKey existingKey() throws Exception {
        KeyStore ks = KeyStore.getInstance(KEYSTORE);
        ks.load(null);
        return (SecretKey) ks.getKey(KEY_ALIAS, null);
    }

    private static SecretKey createKey() throws Exception {
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE);
        generator.init(new KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build());
        return generator.generateKey();
    }
}
