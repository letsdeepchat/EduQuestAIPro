package com.eduquestai.prep;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * Rings the study reminders: a fired alarm shows the notification and arms
 * the slot's next occurrence; Snooze rings again after the student's snooze
 * length. Not exported: only this app's own alarms and notification actions
 * reach it (StudyAlarmRearmReceiver handles the system broadcasts).
 */
public class StudyAlarmReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context ctx, Intent intent) {
        String action = intent.getAction();
        if (action == null) return;
        try {
            if (StudyAlarms.ACTION_FIRE.equals(action)) {
                JSONObject slot = currentSlot(ctx, intent);
                if (slot == null) return;
                String kind = intent.getStringExtra(StudyAlarms.EXTRA_KIND);
                boolean scheduled = "scheduled".equals(kind);
                // A slot switched off after this alarm was set stays quiet.
                if (!"test".equals(kind) && !slot.optBoolean("enabled", true)) return;
                if (scheduled) StudyAlarms.scheduleSlot(ctx, slot, System.currentTimeMillis() + 60000L);
                ring(ctx, slot);
            } else if (StudyAlarms.ACTION_SNOOZE.equals(action)) {
                JSONObject slot = currentSlot(ctx, intent);
                if (slot == null) return;
                AlarmRingService.stopRinging(ctx);
                StudyAlarms.dismiss(ctx, slot);
                StudyAlarms.snooze(ctx, slot, StudyAlarms.snoozeMinutes(ctx));
            } else if (StudyAlarms.ACTION_STOP_SOUND.equals(action)) {
                AlarmTone.stop(ctx);
            }
        } catch (Throwable t) {
            Log.e(StudyAlarms.TAG, "Study alarm failed for " + action, t);
        }
    }

    /**
     * Rings in a foreground service (sound for the chosen 10 to 15 seconds).
     * If Android refuses the service (no exact-alarm permission on 12+), the
     * reminder is shown and the sound plays while this receiver is kept alive.
     */
    private void ring(Context ctx, final JSONObject slot) {
        if (AlarmRingService.start(ctx, slot)) return;
        final Context app = ctx.getApplicationContext();
        StudyAlarms.notifySafely(app, slot.optInt("alarmId", 1), StudyAlarms.build(app, slot, true));
        final PendingResult pending = goAsync();
        final Runnable release = new Runnable() {
            @Override public void run() {
                try { pending.finish(); } catch (Throwable ignored) { }
            }
        };
        AlarmTone.ringSaved(app, new Runnable() {
            @Override public void run() {
                StudyAlarms.show(app, slot);
                release.run();
            }
        });
        // Start or Snooze drop the callback above; never hold the broadcast past the ring.
        new Handler(Looper.getMainLooper()).postDelayed(release, (AlarmTone.seconds(app) + 3) * 1000L);
    }

    /** The stored slot (latest title and settings), or the copy carried by the alarm. */
    private static JSONObject currentSlot(Context ctx, Intent intent) {
        String id = intent.getStringExtra(StudyAlarms.EXTRA_SLOT_ID);
        JSONObject stored = id == null ? null : StudyAlarms.findSlot(ctx, id);
        if (stored != null && !"test".equals(intent.getStringExtra(StudyAlarms.EXTRA_KIND))) return stored;
        String json = intent.getStringExtra(StudyAlarms.EXTRA_SLOT_JSON);
        if (json == null) return stored;
        try {
            return new JSONObject(json);
        } catch (JSONException e) {
            return stored;
        }
    }
}
