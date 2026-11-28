package in.medha.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

/** A reminder's alarm fired: hand it to SpeakService, which may run while the phone is locked. */
public class ReminderReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context ctx, Intent intent) {
        Intent speak = new Intent(ctx, SpeakService.class)
            .putExtra("id", intent.getStringExtra("id"))
            .putExtra("title", intent.getStringExtra("title"))
            .putExtra("speech", intent.getStringExtra("speech"))
            .putExtra("lang", intent.getStringExtra("lang"));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) ctx.startForegroundService(speak);
        else ctx.startService(speak);
    }
}
