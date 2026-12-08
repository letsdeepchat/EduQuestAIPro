package com.eduquestai.prep;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;

import org.json.JSONObject;

/**
 * Keeps the app alive while a timetable alarm rings (10 to 15 seconds), as a
 * foreground service showing the reminder. When the sound ends, the reminder
 * stays in the shade with its Start and Snooze buttons.
 */
public class AlarmRingService extends Service {
    static final String ACTION_RING = "com.eduquestai.prep.ALARM_RING";
    static final String ACTION_STOP = "com.eduquestai.prep.ALARM_STOP";

    private int notificationId = 0;
    private JSONObject slot;

    /** Starts ringing for a slot. Returns false when Android refuses the service (the caller then rings without it). */
    static boolean start(Context ctx, JSONObject slot) {
        Intent i = new Intent(ctx, AlarmRingService.class)
            .setAction(ACTION_RING)
            .putExtra(StudyAlarms.EXTRA_SLOT_JSON, slot.toString());
        try {
            if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i); else ctx.startService(i);
            return true;
        } catch (Throwable t) {
            Log.w(StudyAlarms.TAG, "Alarm service not allowed, ringing without it", t);
            return false;
        }
    }

    /** Stops the sound and the service, and drops the ringing reminder's callback (Start or Snooze was tapped). */
    static void stopRinging(Context ctx) {
        AlarmTone.cancel(ctx);
        try {
            ctx.stopService(new Intent(ctx, AlarmRingService.class));
        } catch (Throwable ignored) { }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            finish(false);
            return START_NOT_STICKY;
        }
        if (ACTION_STOP.equals(intent.getAction())) {
            // "Stop sound": the reminder stays, without the button.
            if (AlarmTone.isPlaying()) AlarmTone.cancel(this); else finish(slot != null);
            return START_NOT_STICKY;
        }
        try {
            slot = new JSONObject(intent.getStringExtra(StudyAlarms.EXTRA_SLOT_JSON));
        } catch (Throwable t) {
            slot = new JSONObject();
        }
        notificationId = slot.optInt("alarmId", 1);
        Notification n = StudyAlarms.build(this, slot, true);
        try {
            if (Build.VERSION.SDK_INT >= 29) startForeground(notificationId, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            else startForeground(notificationId, n);
        } catch (Throwable t) {
            Log.w(StudyAlarms.TAG, "startForeground failed", t);
            StudyAlarms.notifySafely(this, notificationId, n);
        }
        AlarmTone.ringSaved(this, new Runnable() {
            @Override public void run() { finish(true); }
        });
        return START_NOT_STICKY;
    }

    private void finish(boolean keepReminder) {
        try {
            if (Build.VERSION.SDK_INT >= 24) stopForeground(keepReminder ? STOP_FOREGROUND_DETACH : STOP_FOREGROUND_REMOVE);
            else stopForeground(!keepReminder);
        } catch (Throwable ignored) { }
        // Re-post without the "Stop sound" button and without the foreground flag.
        if (keepReminder && slot != null) StudyAlarms.notifySafely(this, notificationId, StudyAlarms.build(this, slot, false));
        stopSelf();
    }

    @Override
    public void onDestroy() {
        if (AlarmTone.isPlaying()) AlarmTone.cancel(this);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
