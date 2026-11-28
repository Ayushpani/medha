package in.medha.app;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.net.Uri;
import android.os.BatteryManager;
import android.provider.AlarmClock;
import android.provider.MediaStore;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.text.Normalizer;
import java.util.List;
import java.util.Locale;

/**
 * Medha's hands on the phone: torch, Clock-app alarms and timers, direct calls, opening any installed app
 * by the name the person says, opening links in other apps, and the battery level.
 * Called from public/js/device.js as Capacitor.Plugins.MedhaDevice.
 */
@CapacitorPlugin(
    name = "MedhaDevice",
    permissions = { @Permission(alias = "phone", strings = { Manifest.permission.CALL_PHONE }) }
)
public class MedhaDevicePlugin extends Plugin {

    @PluginMethod
    public void torch(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", true));
        try {
            CameraManager cm = (CameraManager) getContext().getSystemService(Context.CAMERA_SERVICE);
            for (String id : cm.getCameraIdList()) {
                Boolean flash = cm.getCameraCharacteristics(id).get(CameraCharacteristics.FLASH_INFO_AVAILABLE);
                if (Boolean.TRUE.equals(flash)) {
                    cm.setTorchMode(id, on);
                    call.resolve();
                    return;
                }
            }
            call.reject("no_flash");
        } catch (Exception e) {
            call.reject("torch_failed", e);
        }
    }

    @PluginMethod
    public void setAlarm(PluginCall call) {
        Intent i = new Intent(AlarmClock.ACTION_SET_ALARM)
            .putExtra(AlarmClock.EXTRA_HOUR, call.getInt("hour", 7))
            .putExtra(AlarmClock.EXTRA_MINUTES, call.getInt("minute", 0))
            .putExtra(AlarmClock.EXTRA_MESSAGE, call.getString("label", "Medha"))
            .putExtra(AlarmClock.EXTRA_SKIP_UI, true)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        start(call, i);
    }

    @PluginMethod
    public void setTimer(PluginCall call) {
        Intent i = new Intent(AlarmClock.ACTION_SET_TIMER)
            .putExtra(AlarmClock.EXTRA_LENGTH, call.getInt("seconds", 60))
            .putExtra(AlarmClock.EXTRA_MESSAGE, call.getString("label", "Medha"))
            .putExtra(AlarmClock.EXTRA_SKIP_UI, true)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        start(call, i);
    }

    // Direct call, only after the person said "haan" in the app. Asks for the phone permission the first time.
    @PluginMethod
    public void call(PluginCall call) {
        if (getPermissionState("phone") != PermissionState.GRANTED) {
            requestPermissionForAlias("phone", call, "callAfterPermission");
            return;
        }
        placeCall(call);
    }

    @PermissionCallback
    private void callAfterPermission(PluginCall call) {
        if (getPermissionState("phone") == PermissionState.GRANTED) placeCall(call);
        else {
            // No permission: open the dialer with the number instead.
            Intent dial = new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + call.getString("number", ""))).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            start(call, dial);
        }
    }

    private void placeCall(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_CALL, Uri.parse("tel:" + call.getString("number", ""))).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        start(call, i);
    }

    // Opens the installed app whose name best matches what was said ("YouTube", "paytm", "camera", "phone pe").
    @PluginMethod
    public void openApp(PluginCall call) {
        String said = simplify(call.getString("name", ""));
        JSObject out = new JSObject();
        if (said.isEmpty()) { out.put("opened", false); call.resolve(out); return; }
        if (said.contains("camera") || said.contains("कैमरा")) {
            Intent cam = new Intent(MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            try { getContext().startActivity(cam); out.put("opened", true); out.put("label", "Camera"); call.resolve(out); return; } catch (Exception ignored) { }
        }
        PackageManager pm = getContext().getPackageManager();
        Intent launcher = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
        List<ResolveInfo> apps = pm.queryIntentActivities(launcher, 0);
        ResolveInfo best = null;
        int bestScore = 0;
        for (ResolveInfo ri : apps) {
            String label = simplify(String.valueOf(ri.loadLabel(pm)));
            String pkg = ri.activityInfo.packageName.toLowerCase(Locale.ROOT);
            int score = 0;
            if (label.equals(said)) score = 100;
            else if (label.startsWith(said) || said.startsWith(label)) score = 80;
            else if (label.contains(said) || said.contains(label)) score = 60;
            else if (pkg.contains(said.replace(" ", ""))) score = 40;
            if (score > bestScore) { bestScore = score; best = ri; }
        }
        if (best == null) { out.put("opened", false); call.resolve(out); return; }
        Intent open = pm.getLaunchIntentForPackage(best.activityInfo.packageName);
        if (open == null) { out.put("opened", false); call.resolve(out); return; }
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(open);
        out.put("opened", true);
        out.put("label", String.valueOf(best.loadLabel(pm)));
        call.resolve(out);
    }

    @PluginMethod
    public void openUrl(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(call.getString("url", ""))).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        start(call, i);
    }

    @PluginMethod
    public void battery(PluginCall call) {
        BatteryManager bm = (BatteryManager) getContext().getSystemService(Context.BATTERY_SERVICE);
        JSObject out = new JSObject();
        out.put("level", bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY));
        out.put("charging", bm.isCharging());
        call.resolve(out);
    }

    private void start(PluginCall call, Intent i) {
        try {
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("no_app", e);
        }
    }

    private static String simplify(String s) {
        String n = Normalizer.normalize(s == null ? "" : s, Normalizer.Form.NFKC).toLowerCase(Locale.ROOT).trim();
        return n.replaceAll("\\b(app|application|ko|kholo|open)\\b", "").replaceAll("\\s+", " ").trim();
    }
}
