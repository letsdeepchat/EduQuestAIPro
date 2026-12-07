package com.eduquestai.prep;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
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
                StudyAlarms.show(ctx, slot);
                if (scheduled) StudyAlarms.scheduleSlot(ctx, slot, System.currentTimeMillis() + 60000L);
            } else if (StudyAlarms.ACTION_SNOOZE.equals(action)) {
                JSONObject slot = currentSlot(ctx, intent);
                if (slot == null) return;
                StudyAlarms.dismiss(ctx, slot);
                StudyAlarms.snooze(ctx, slot, StudyAlarms.snoozeMinutes(ctx));
            }
        } catch (Throwable t) {
            Log.e(StudyAlarms.TAG, "Study alarm failed for " + action, t);
        }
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
