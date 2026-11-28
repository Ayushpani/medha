package in.medha.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Spoken reminders that work with the app closed and the phone locked.
 * Each reminder is an exact alarm (AlarmManager.setAlarmClock). When it fires, ReminderReceiver starts SpeakService,
 * which shows the reminder on the lock screen and says it aloud with the phone's text-to-speech.
 * The list is kept in SharedPreferences so BootReceiver can set the alarms again after a restart.
 */
public final class Reminders {
    static final String PREFS = "medha_reminders";
    static final String KEY = "items";

    private Reminders() { }

    /** Replaces every scheduled reminder with the given list: [{id, at, title, speech, lang}]. */
    public static void replaceAll(Context ctx, JSONArray items) {
        cancelAll(ctx);
        JSONArray kept = new JSONArray();
        long now = System.currentTimeMillis();
        for (int i = 0; i < items.length(); i++) {
            JSONObject it = items.optJSONObject(i);
            if (it == null || it.optLong("at") <= now + 3000) continue;
            kept.put(it);
        }
        prefs(ctx).edit().putString(KEY, kept.toString()).apply();
        scheduleStored(ctx);
    }

    /** Sets an alarm for every stored reminder still in the future. */
    public static void scheduleStored(Context ctx) {
        JSONArray items = stored(ctx);
        long now = System.currentTimeMillis();
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        for (int i = 0; i < items.length(); i++) {
            JSONObject it = items.optJSONObject(i);
            if (it == null) continue;
            long at = it.optLong("at");
            if (at <= now) continue;
            PendingIntent fire = firePending(ctx, i, it);
            boolean exact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms();
            if (exact) {
                PendingIntent show = PendingIntent.getActivity(ctx, 9000 + i, new Intent(ctx, MainActivity.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
                am.setAlarmClock(new AlarmManager.AlarmClockInfo(at, show), fire);
            } else {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, fire);
            }
        }
    }

    static void cancelAll(Context ctx) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        JSONArray items = stored(ctx);
        for (int i = 0; i < items.length(); i++) {
            JSONObject it = items.optJSONObject(i);
            if (it != null) am.cancel(firePending(ctx, i, it));
        }
    }

    static JSONArray stored(Context ctx) {
        try { return new JSONArray(prefs(ctx).getString(KEY, "[]")); } catch (Exception e) { return new JSONArray(); }
    }

    private static PendingIntent firePending(Context ctx, int index, JSONObject it) {
        Intent i = new Intent(ctx, ReminderReceiver.class)
            .setAction("in.medha.app.REMIND")
            .putExtra("id", it.optString("id"))
            .putExtra("title", it.optString("title", "Medha"))
            .putExtra("speech", it.optString("speech", it.optString("title", "")))
            .putExtra("lang", it.optString("lang", "hi-IN"));
        return PendingIntent.getBroadcast(ctx, 1000 + index, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}
