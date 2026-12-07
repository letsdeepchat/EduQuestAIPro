package com.eduquestai.prep;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Log;

/**
 * Re-arms the study alarms after a reboot, an app update, a clock or time-zone
 * change, or when the student allows exact alarms. Exported only because the
 * system sends these broadcasts; all it ever does is schedule the stored slots.
 */
public class StudyAlarmRearmReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context ctx, Intent intent) {
        try {
            StudyAlarms.scheduleAll(ctx, null);
        } catch (Throwable t) {
            Log.e(StudyAlarms.TAG, "Could not re-arm study alarms", t);
        }
    }
}
