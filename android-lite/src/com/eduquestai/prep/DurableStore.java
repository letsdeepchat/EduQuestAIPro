package com.eduquestai.prep;

import android.content.Context;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * A durable copy of the web app's user data, in the app's internal files
 * (files/userdata). Android keeps this folder across app updates, like the
 * WebView's own storage; the web app puts back anything missing from WebView
 * storage on start. Every write goes to a temporary file that is synced and
 * then renamed over the old one, so a crash mid-write never leaves half a
 * file. All file work runs on one background thread, in call order.
 */
final class DurableStore {
    interface Result {
        void ok(JSONObject data);
        void fail(String message);
    }

    private static final String DIR = "userdata";
    private static final int MAX_KEY = 160;

    private final File dir;
    private final ExecutorService io = Executors.newSingleThreadExecutor();

    DurableStore(Context context) {
        dir = new File(context.getFilesDir(), DIR);
    }

    void call(final String method, final JSONObject o, final Result result) {
        io.execute(new Runnable() {
            @Override public void run() {
                try {
                    if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("Cannot create " + dir);
                    result.ok(handle(method, o));
                } catch (Throwable e) {
                    result.fail(e.getMessage() == null ? e.toString() : e.getMessage());
                }
            }
        });
    }

    private JSONObject handle(String method, JSONObject o) throws Exception {
        JSONObject out = new JSONObject();
        if ("putMany".equals(method)) {
            JSONObject entries = o.optJSONObject("entries");
            int n = 0;
            if (entries != null) {
                Iterator<String> it = entries.keys();
                while (it.hasNext()) {
                    String key = it.next();
                    write(key, entries.getString(key));
                    n++;
                }
            }
            return out.put("written", n);
        }
        if ("getMany".equals(method)) {
            JSONArray keys = o.optJSONArray("keys");
            JSONObject entries = new JSONObject();
            if (keys != null) {
                for (int i = 0; i < keys.length(); i++) {
                    String key = keys.getString(i);
                    String value = read(key);
                    entries.put(key, value == null ? JSONObject.NULL : value);
                }
            }
            return out.put("entries", entries);
        }
        if ("keys".equals(method)) {
            String prefix = o.optString("prefix", "");
            JSONArray keys = new JSONArray();
            File[] files = dir.listFiles();
            if (files != null) {
                for (File f : files) {
                    String key = keyOf(f.getName());
                    if (key != null && key.startsWith(prefix)) keys.put(key);
                }
            }
            return out.put("keys", keys);
        }
        if ("removeMany".equals(method)) {
            JSONArray keys = o.optJSONArray("keys");
            int n = 0;
            if (keys != null) {
                for (int i = 0; i < keys.length(); i++) {
                    if (file(keys.getString(i)).delete()) n++;
                }
            }
            return out.put("removed", n);
        }
        if ("info".equals(method)) {
            long bytes = 0;
            int count = 0;
            File[] files = dir.listFiles();
            if (files != null) {
                for (File f : files) {
                    if (keyOf(f.getName()) == null) continue;
                    bytes += f.length();
                    count++;
                }
            }
            return out.put("count", count).put("bytes", bytes);
        }
        throw new IllegalArgumentException("DurableStore." + method + " is not implemented");
    }

    private File file(String key) {
        if (key.isEmpty() || key.length() > MAX_KEY) throw new IllegalArgumentException("Bad key");
        String name = Base64.encodeToString(key.getBytes(StandardCharsets.UTF_8), Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
        return new File(dir, "k_" + name);
    }

    private static String keyOf(String fileName) {
        if (!fileName.startsWith("k_")) return null; // also skips leftover .tmp files
        if (fileName.endsWith(".tmp")) return null;
        try {
            return new String(Base64.decode(fileName.substring(2), Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING), StandardCharsets.UTF_8);
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    private void write(String key, String value) throws IOException {
        File target = file(key);
        File tmp = new File(dir, target.getName() + ".tmp");
        FileOutputStream out = new FileOutputStream(tmp);
        try {
            out.write(value.getBytes(StandardCharsets.UTF_8));
            out.flush();
            out.getFD().sync();
        } finally {
            out.close();
        }
        if (!tmp.renameTo(target)) {
            tmp.delete();
            throw new IOException("Could not save " + key);
        }
    }

    private String read(String key) throws IOException {
        File f = file(key);
        if (!f.isFile()) return null;
        InputStream in = new FileInputStream(f);
        try {
            ByteArrayOutputStream buf = new ByteArrayOutputStream((int) Math.max(16, f.length()));
            byte[] chunk = new byte[16384];
            int n;
            while ((n = in.read(chunk)) > 0) buf.write(chunk, 0, n);
            return new String(buf.toByteArray(), StandardCharsets.UTF_8);
        } finally {
            in.close();
        }
    }
}
