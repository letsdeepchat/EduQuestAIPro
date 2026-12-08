package com.eduquestai.prep;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Build;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.Calendar;

/**
 * The study timetable's alarms, kept natively so they ring with the app closed.
 *
 * The web app hands over the whole timetable (StudyAlarms.sync); it is stored
 * in SharedPreferences and each enabled slot's next occurrence is set with
 * AlarmManager: setExactAndAllowWhileIdle when the student allowed exact
 * alarms, otherwise setAndAllowWhileIdle (may drift a few minutes in Doze).
 * When an alarm fires, StudyAlarmReceiver shows the reminder and arms the
 * slot's following occurrence. Reboots, app updates and clock or time-zone
 * changes re-arm everything (see the receiver's intent filters).
 *
 * The recurrence rule mirrors services/study/timetable.ts.
 */
final class StudyAlarms {
    static final String TAG = "EduQuestAlarms";
    static final String PREFS = "study_alarms";
    /** v2: silent channel; the alarm sound is played by AlarmTone (10 to 15 s, chosen tone). */
    static final String CHANNEL_ID = "study_alarms_v2";
    static final String OLD_CHANNEL_ID = "study_alarms";

    static final String ACTION_FIRE = "com.eduquestai.prep.STUDY_ALARM_FIRE";
    static final String ACTION_SNOOZE = "com.eduquestai.prep.STUDY_ALARM_SNOOZE";
    static final String ACTION_START = "com.eduquestai.prep.STUDY_START";
    static final String ACTION_STOP_SOUND = "com.eduquestai.prep.STUDY_ALARM_STOP_SOUND";

    static final String EXTRA_SLOT_ID = "slotId";
    static final String EXTRA_SLOT_JSON = "slotJson";
    static final String EXTRA_KIND = "kind"; // "scheduled" | "snooze" | "test"

    private static final long DAY_MS = 86400000L;

    private StudyAlarms() { }

    // ---------------------------------------------------------------- storage

    static void save(Context ctx, JSONArray slots, int snoozeMinutes) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString("slots", slots.toString())
            .putInt("snooze", Math.max(1, Math.min(240, snoozeMinutes)))
            .apply();
    }

    static JSONArray slots(Context ctx) {
        try {
            return new JSONArray(ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("slots", "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    static int snoozeMinutes(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getInt("snooze", 10);
    }

    static JSONObject findSlot(Context ctx, String id) {
        JSONArray all = slots(ctx);
        for (int i = 0; i < all.length(); i++) {
            JSONObject s = all.optJSONObject(i);
            if (s != null && id.equals(s.optString("id"))) return s;
        }
        return null;
    }

    // ---------------------------------------------------------------- recurrence

    /** ISO weekday (1 = Monday) of a calendar day. */
    private static int isoDay(Calendar c) {
        return ((c.get(Calendar.DAY_OF_WEEK) + 5) % 7) + 1;
    }

    private static boolean occursOn(JSONObject slot, Calendar day) {
        String repeat = slot.optString("repeat", "daily");
        if ("weekdays".equals(repeat)) {
            JSONArray days = slot.optJSONArray("days");
            int d = isoDay(day);
            for (int i = 0; days != null && i < days.length(); i++) if (days.optInt(i) == d) return true;
            return false;
        }
        if ("interval".equals(repeat)) {
            String start = slot.optString("startDate", "");
            String[] p = start.split("-");
            if (p.length != 3) return true;
            try {
                Calendar s = Calendar.getInstance();
                s.clear();
                s.set(Integer.parseInt(p[0]), Integer.parseInt(p[1]) - 1, Integer.parseInt(p[2]), 12, 0, 0);
                Calendar d = (Calendar) day.clone();
                d.set(Calendar.HOUR_OF_DAY, 12);
                d.set(Calendar.MINUTE, 0);
                long diff = Math.round((d.getTimeInMillis() - s.getTimeInMillis()) / (double) DAY_MS);
                int every = Math.max(1, slot.optInt("everyDays", 1));
                return diff >= 0 && diff % every == 0;
            } catch (NumberFormatException e) {
                return true;
            }
        }
        return true;
    }

    /** Next time (ms) the slot rings strictly after {@code from}, or -1. */
    static long nextOccurrence(JSONObject slot, long from) {
        String[] hm = slot.optString("time", "18:00").split(":");
        int hour = 18, minute = 0;
        try {
            hour = Math.min(23, Integer.parseInt(hm[0].trim()));
            minute = hm.length > 1 ? Math.min(59, Integer.parseInt(hm[1].trim())) : 0;
        } catch (NumberFormatException ignored) { }
        Calendar c = Calendar.getInstance();
        c.setTimeInMillis(from);
        for (int i = 0; i < 400; i++) {
            Calendar at = (Calendar) c.clone();
            at.add(Calendar.DAY_OF_YEAR, i);
            at.set(Calendar.HOUR_OF_DAY, hour);
            at.set(Calendar.MINUTE, minute);
            at.set(Calendar.SECOND, 0);
            at.set(Calendar.MILLISECOND, 0);
            if (at.getTimeInMillis() > from && occursOn(slot, at)) return at.getTimeInMillis();
        }
        return -1;
    }

    // ---------------------------------------------------------------- scheduling

    static boolean canExact(Context ctx) {
        if (Build.VERSION.SDK_INT < 31) return true;
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        return am != null && am.canScheduleExactAlarms();
    }

    private static PendingIntent firePending(Context ctx, int requestCode, Intent intent) {
        return PendingIntent.getBroadcast(ctx, requestCode, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static Intent fireIntent(Context ctx, JSONObject slot, String kind) {
        return new Intent(ctx, StudyAlarmReceiver.class)
            .setAction(ACTION_FIRE)
            .putExtra(EXTRA_SLOT_ID, slot.optString("id"))
            .putExtra(EXTRA_SLOT_JSON, slot.toString())
            .putExtra(EXTRA_KIND, kind);
    }

    /**
     * Sets the alarm on the device itself (works offline). An alarm clock
     * (setAlarmClock) rings on the exact minute even in Doze and shows the
     * alarm icon; without exact permission it falls back to the closest
     * inexact alarm.
     */
    static void setAlarm(Context ctx, long at, PendingIntent pi) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        try {
            if (canExact(ctx)) {
                PendingIntent show = PendingIntent.getActivity(ctx, 0x7ff00001,
                    new Intent(ctx, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP),
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
                am.setAlarmClock(new AlarmManager.AlarmClockInfo(at, show), pi);
                return;
            }
        } catch (SecurityException e) {
            Log.w(TAG, "Exact alarm refused, using an inexact one", e);
        }
        try {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
        } catch (SecurityException e) {
            am.set(AlarmManager.RTC_WAKEUP, at, pi);
        }
    }

    /** Arms one slot's next occurrence after {@code from} (or cancels it when disabled). Returns the time or -1. */
    static long scheduleSlot(Context ctx, JSONObject slot, long from) {
        int id = slot.optInt("alarmId", slot.optString("id").hashCode() & 0x0fffffff);
        PendingIntent pi = firePending(ctx, id, fireIntent(ctx, slot, "scheduled"));
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (!slot.optBoolean("enabled", true)) {
            if (am != null) am.cancel(pi);
            return -1;
        }
        long at = nextOccurrence(slot, from);
        if (at < 0) {
            if (am != null) am.cancel(pi);
            return -1;
        }
        setAlarm(ctx, at, pi);
        return at;
    }

    /** Cancels alarms of slots that are gone, then arms every enabled slot. Returns how many are armed. */
    static int scheduleAll(Context ctx, JSONArray previous) {
        JSONArray all = slots(ctx);
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (previous != null && am != null) {
            for (int i = 0; i < previous.length(); i++) {
                JSONObject old = previous.optJSONObject(i);
                if (old == null) continue;
                boolean kept = false;
                for (int j = 0; j < all.length(); j++) {
                    JSONObject s = all.optJSONObject(j);
                    if (s != null && s.optString("id").equals(old.optString("id")) && s.optBoolean("enabled", true)) kept = true;
                }
                if (!kept) {
                    int id = old.optInt("alarmId", old.optString("id").hashCode() & 0x0fffffff);
                    am.cancel(firePending(ctx, id, fireIntent(ctx, old, "scheduled")));
                }
            }
        }
        int armed = 0;
        long now = System.currentTimeMillis();
        for (int i = 0; i < all.length(); i++) {
            JSONObject s = all.optJSONObject(i);
            if (s != null && scheduleSlot(ctx, s, now) > 0) armed++;
        }
        Log.i(TAG, "Armed " + armed + " study alarms (exact=" + canExact(ctx) + ")");
        return armed;
    }

    static long nextAt(Context ctx) {
        JSONArray all = slots(ctx);
        long best = -1, now = System.currentTimeMillis();
        for (int i = 0; i < all.length(); i++) {
            JSONObject s = all.optJSONObject(i);
            if (s == null || !s.optBoolean("enabled", true)) continue;
            long at = nextOccurrence(s, now);
            if (at > 0 && (best < 0 || at < best)) best = at;
        }
        return best;
    }

    static void snooze(Context ctx, JSONObject slot, int minutes) {
        int id = slot.optInt("alarmId", 1) ^ 0x40000000;
        setAlarm(ctx, System.currentTimeMillis() + minutes * 60000L, firePending(ctx, id, fireIntent(ctx, slot, "snooze")));
    }

    static void test(Context ctx, JSONObject slot, int delaySeconds) {
        int id = slot.optInt("alarmId", 1) ^ 0x20000000;
        setAlarm(ctx, System.currentTimeMillis() + Math.max(1, delaySeconds) * 1000L, firePending(ctx, id, fireIntent(ctx, slot, "test")));
    }

    // ---------------------------------------------------------------- notification

    static void ensureChannel(Context ctx) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (nm.getNotificationChannel(OLD_CHANNEL_ID) != null) nm.deleteNotificationChannel(OLD_CHANNEL_ID);
        if (nm.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL_ID, "Study timetable alarms", NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription("Alarms at the study times you set. The sound is chosen in the app's Reminders settings.");
        ch.setSound(null, null);
        ch.enableVibration(false);
        ch.setBypassDnd(false);
        nm.createNotificationChannel(ch);
    }

    static Intent startIntent(Context ctx, JSONObject slot) {
        return new Intent(ctx, MainActivity.class)
            .setAction(ACTION_START)
            .putExtra(EXTRA_SLOT_ID, slot.optString("id"))
            .putExtra("topic", slot.optString("topic"))
            .putExtra("mode", slot.optString("mode", "practice"))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
    }

    static void show(Context ctx, JSONObject slot) {
        notifySafely(ctx, slot.optInt("alarmId", 1), build(ctx, slot, false));
    }

    static void notifySafely(Context ctx, int id, Notification n) {
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        try {
            nm.notify(id, n);
        } catch (SecurityException e) {
            Log.w(TAG, "Notifications not allowed", e);
        }
    }

    /** The reminder. While the sound plays it also has a "Stop sound" button. */
    static Notification build(Context ctx, JSONObject slot, boolean ringing) {
        ensureChannel(ctx);
        int id = slot.optInt("alarmId", 1);
        int snooze = snoozeMinutes(ctx);

        PendingIntent start = PendingIntent.getActivity(ctx, id, startIntent(ctx, slot),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Intent snoozeIntent = new Intent(ctx, StudyAlarmReceiver.class)
            .setAction(ACTION_SNOOZE)
            .putExtra(EXTRA_SLOT_ID, slot.optString("id"))
            .putExtra(EXTRA_SLOT_JSON, slot.toString());
        PendingIntent snoozePi = PendingIntent.getBroadcast(ctx, id ^ 0x10000000, snoozeIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(ctx, CHANNEL_ID) : new Notification.Builder(ctx);
        String mode = slot.optString("mode", "practice");
        String startLabel = "revision".equals(mode) ? "Start revision" : "mock".equals(mode) ? "Start mock test" : "Start practice";
        b.setSmallIcon(R.drawable.ic_stat_notify)
            .setColor(Color.parseColor("#C96442"))
            .setContentTitle(slot.optString("title", "Time to study"))
            .setContentText(slot.optString("body", ""))
            .setStyle(new Notification.BigTextStyle().bigText(slot.optString("body", "")))
            .setContentIntent(start)
            .setAutoCancel(true)
            .setOnlyAlertOnce(true)
            .setCategory(Notification.CATEGORY_ALARM)
            .setPriority(Notification.PRIORITY_HIGH)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .addAction(new Notification.Action.Builder(null, startLabel, start).build())
            .addAction(new Notification.Action.Builder(null, "Snooze " + snooze + " min", snoozePi).build());
        if (Build.VERSION.SDK_INT < 26) b.setDefaults(Notification.DEFAULT_LIGHTS).setSound(null);
        if (ringing) {
            Intent stop = new Intent(ctx, StudyAlarmReceiver.class).setAction(ACTION_STOP_SOUND);
            PendingIntent stopPi = PendingIntent.getBroadcast(ctx, id ^ 0x08000000, stop,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            b.addAction(new Notification.Action.Builder(null, "Stop sound", stopPi).build());
            b.setDeleteIntent(stopPi);
        }
        return b.build();
    }

    static void dismiss(Context ctx, JSONObject slot) {
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null && slot != null) nm.cancel(slot.optInt("alarmId", 1));
    }
}
