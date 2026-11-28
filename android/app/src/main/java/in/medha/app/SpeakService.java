package in.medha.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;

import androidx.core.app.NotificationCompat;

import java.util.Locale;

/**
 * Says a reminder out loud at its time, even with Medha closed and the screen locked:
 * a lock-screen notification (tap opens Medha on the reminder) and the phone's own voice on the alarm stream,
 * said twice with a pause, so it is heard even in silent mode. Stops itself when done.
 */
public class SpeakService extends Service {
    static final String CHANNEL = "medha_spoken_reminders";
    private TextToSpeech tts;
    private PowerManager.WakeLock wake;
    private final Handler main = new Handler(Looper.getMainLooper());
    private int remaining = 0;

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String id = intent == null ? "" : String.valueOf(intent.getStringExtra("id"));
        String title = intent == null ? "Medha" : String.valueOf(intent.getStringExtra("title"));
        String speech = intent == null ? "" : String.valueOf(intent.getStringExtra("speech"));
        String lang = intent == null ? "hi-IN" : String.valueOf(intent.getStringExtra("lang"));

        Notification n = notification(title, speech, id);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) startForeground(4242, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        else startForeground(4242, n);
        // Keep the reminder visible after the service stops speaking.
        ((NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE)).notify(id.hashCode(), n);

        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        wake = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "medha:speak");
        wake.acquire(60_000);

        remaining = 2;
        tts = new TextToSpeech(this, status -> {
            if (status != TextToSpeech.SUCCESS) { finish(); return; }
            Locale locale = Locale.forLanguageTag(lang);
            if (tts.isLanguageAvailable(locale) >= TextToSpeech.LANG_AVAILABLE) tts.setLanguage(locale);
            else tts.setLanguage(new Locale("hi", "IN"));
            tts.setSpeechRate(0.9f);
            tts.setAudioAttributes(new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build());
            tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override public void onStart(String u) { }
                @Override public void onDone(String u) { next(speech); }
                @Override public void onError(String u) { next(speech); }
            });
            say(speech);
        });
        // Never run longer than a minute, whatever happens.
        main.postDelayed(this::finish, 60_000);
        return START_NOT_STICKY;
    }

    private void say(String speech) {
        Bundle params = new Bundle();
        params.putInt(TextToSpeech.Engine.KEY_PARAM_STREAM, android.media.AudioManager.STREAM_ALARM);
        tts.speak(speech, TextToSpeech.QUEUE_FLUSH, params, "r" + remaining);
    }

    private void next(String speech) {
        remaining -= 1;
        if (remaining > 0) main.postDelayed(() -> say(speech), 4000);
        else main.postDelayed(this::finish, 500);
    }

    private void finish() {
        if (tts != null) { tts.stop(); tts.shutdown(); tts = null; }
        if (wake != null && wake.isHeld()) wake.release();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) stopForeground(STOP_FOREGROUND_DETACH);
        else stopForeground(false);
        stopSelf();
    }

    private Notification notification(String title, String text, String id) {
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "Medha reminders", NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription("Reminders Medha says out loud");
            ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            ch.setSound(null, null);   // the voice is the sound
            ch.enableVibration(true);
            nm.createNotificationChannel(ch);
        }
        Intent open = new Intent(this, MainActivity.class)
            .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .setData(Uri.parse("medha://remind/" + Uri.encode(id)));
        PendingIntent tap = PendingIntent.getActivity(this, id.hashCode(), open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        return new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(tap)
            .setFullScreenIntent(tap, true)
            .setAutoCancel(true)
            .build();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }

    @Override
    public void onDestroy() {
        main.removeCallbacksAndMessages(null);
        if (tts != null) tts.shutdown();
        if (wake != null && wake.isHeld()) wake.release();
        super.onDestroy();
    }
}
