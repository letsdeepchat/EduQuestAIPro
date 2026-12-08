package com.eduquestai.prep;

import android.content.Context;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.util.Log;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Plays the timetable alarm sound: one of the built-in tones (WAV files in the
 * web bundle, assets/public/tones) or a file the student picked from the
 * phone, looped on the alarm stream for the chosen length (10 to 15 seconds),
 * with vibration. Only one sound plays at a time.
 */
final class AlarmTone {
    static final String[] BUILT_IN = {"classic", "digital", "chime", "rising", "marimba"};
    static final int DEFAULT_SECONDS = 15;

    private static MediaPlayer player;
    private static Vibrator vibrator;
    private static Runnable stopper;
    private static Runnable onDone;
    private static final Handler HANDLER = new Handler(Looper.getMainLooper());

    private AlarmTone() { }

    static void saveChoice(Context ctx, String tone, String uri, int seconds) {
        ctx.getSharedPreferences(StudyAlarms.PREFS, Context.MODE_PRIVATE).edit()
            .putString("tone", tone == null || tone.length() == 0 ? "classic" : tone)
            .putString("toneUri", uri == null ? "" : uri)
            .putInt("ringSeconds", clampSeconds(seconds))
            .apply();
    }

    static int clampSeconds(int s) {
        return s <= 0 ? DEFAULT_SECONDS : Math.max(5, Math.min(30, s));
    }

    static String tone(Context ctx) {
        return ctx.getSharedPreferences(StudyAlarms.PREFS, Context.MODE_PRIVATE).getString("tone", "classic");
    }

    static String toneUri(Context ctx) {
        return ctx.getSharedPreferences(StudyAlarms.PREFS, Context.MODE_PRIVATE).getString("toneUri", "");
    }

    static int seconds(Context ctx) {
        return clampSeconds(ctx.getSharedPreferences(StudyAlarms.PREFS, Context.MODE_PRIVATE).getInt("ringSeconds", DEFAULT_SECONDS));
    }

    /** Rings with the student's saved choice. */
    static void ringSaved(Context ctx, Runnable done) {
        play(ctx, tone(ctx), toneUri(ctx), seconds(ctx), true, done);
    }

    /** Plays a tone for {@code seconds}, then calls {@code done} (on the main thread). */
    static synchronized void play(Context ctx, String tone, String uri, int seconds, boolean vibrate, Runnable done) {
        final Context app = ctx.getApplicationContext();
        cancel(app);
        onDone = done;
        MediaPlayer mp = null;
        if ("custom".equals(tone) && uri != null && uri.length() > 0) mp = open(app, Uri.parse(uri));
        if (mp == null) {
            File f = builtIn(app, "custom".equals(tone) ? "classic" : tone);
            if (f != null) mp = open(app, Uri.fromFile(f));
        }
        if (mp == null) {
            Uri fallback = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
            if (fallback != null) mp = open(app, fallback);
        }
        if (mp != null) {
            player = mp;
            try {
                mp.setLooping(true);
                mp.start();
            } catch (Throwable t) {
                Log.w(StudyAlarms.TAG, "Alarm sound failed", t);
            }
        }
        if (vibrate) vibrate(app);
        stopper = new Runnable() {
            @Override public void run() { stop(app); }
        };
        HANDLER.postDelayed(stopper, clampSeconds(seconds) * 1000L);
    }

    static synchronized boolean isPlaying() {
        return player != null;
    }

    /** Stops the sound and runs the pending "done" callback. */
    static void stop(Context ctx) {
        halt(true);
    }

    /** Stops the sound and drops the pending callback. */
    static void cancel(Context ctx) {
        halt(false);
    }

    private static synchronized void halt(boolean runDone) {
        if (stopper != null) HANDLER.removeCallbacks(stopper);
        stopper = null;
        if (player != null) {
            try { player.stop(); } catch (Throwable ignored) { }
            try { player.release(); } catch (Throwable ignored) { }
            player = null;
        }
        if (vibrator != null) {
            try { vibrator.cancel(); } catch (Throwable ignored) { }
            vibrator = null;
        }
        Runnable done = onDone;
        onDone = null;
        if (done != null && runDone) HANDLER.post(done);
    }

    private static MediaPlayer open(Context ctx, Uri uri) {
        MediaPlayer mp = new MediaPlayer();
        try {
            mp.setAudioAttributes(new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build());
            mp.setDataSource(ctx, uri);
            mp.prepare();
            return mp;
        } catch (Throwable t) {
            Log.w(StudyAlarms.TAG, "Cannot play " + uri, t);
            try { mp.release(); } catch (Throwable ignored) { }
            return null;
        }
    }

    /** Copies a built-in tone out of the APK's assets (they may be compressed) and returns the file. */
    private static File builtIn(Context ctx, String tone) {
        String name = "classic";
        for (String t : BUILT_IN) if (t.equals(tone)) name = t;
        File dir = new File(ctx.getCacheDir(), "tones");
        File f = new File(dir, name + "-" + appVersion(ctx) + ".wav");
        if (f.exists() && f.length() > 0) return f;
        if (!dir.exists() && !dir.mkdirs()) return null;
        InputStream in = null;
        OutputStream out = null;
        try {
            in = ctx.getAssets().open("public/tones/" + name + ".wav");
            out = new FileOutputStream(f);
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return f;
        } catch (Throwable t) {
            Log.w(StudyAlarms.TAG, "Built-in tone missing: " + name, t);
            return null;
        } finally {
            try { if (in != null) in.close(); } catch (Throwable ignored) { }
            try { if (out != null) out.close(); } catch (Throwable ignored) { }
        }
    }

    private static long appVersion(Context ctx) {
        try {
            return ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0).versionCode;
        } catch (Throwable t) {
            return 0;
        }
    }

    private static void vibrate(Context ctx) {
        try {
            Vibrator v = (Vibrator) ctx.getSystemService(Context.VIBRATOR_SERVICE);
            if (v == null || !v.hasVibrator()) return;
            long[] pattern = {0, 700, 500};
            if (Build.VERSION.SDK_INT >= 26) {
                v.vibrate(VibrationEffect.createWaveform(pattern, 0),
                    new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build());
            } else {
                v.vibrate(pattern, 0);
            }
            vibrator = v;
        } catch (Throwable t) {
            Log.w(StudyAlarms.TAG, "Vibration failed", t);
        }
    }
}
