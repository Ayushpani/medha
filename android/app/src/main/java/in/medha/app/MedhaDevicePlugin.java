package in.medha.app;

import android.Manifest;
import android.app.AlarmManager;
import android.os.Build;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.database.Cursor;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.media.AudioManager;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.AlarmClock;
import android.provider.CalendarContract;
import android.provider.ContactsContract;
import android.provider.MediaStore;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import android.util.Base64;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.security.keystore.KeyProperties;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;
import java.security.KeyStore;
import java.security.SecureRandom;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import androidx.core.content.FileProvider;
import java.io.File;
import java.io.FileOutputStream;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TimeZone;

/**
 * Medha's hands on the phone. Called from public/js/device.js through Capacitor.nativePromise('MedhaDevice', ...).
 * Torch, Clock-app alarms and timers, direct calls, opening apps by spoken name, links in other apps, battery,
 * the phone's own speech recognition and voice (so the app talks without a server), contacts by name,
 * and events in the phone's calendar (which syncs to Google Calendar).
 */
@CapacitorPlugin(
    name = "MedhaDevice",
    permissions = {
        @Permission(alias = "phone", strings = { Manifest.permission.CALL_PHONE }),
        @Permission(alias = "mic", strings = { Manifest.permission.RECORD_AUDIO }),
        @Permission(alias = "contacts", strings = { Manifest.permission.READ_CONTACTS }),
        @Permission(alias = "calendar", strings = { Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR }),
        @Permission(alias = "notifications", strings = { "android.permission.POST_NOTIFICATIONS" })
    }
)
public class MedhaDevicePlugin extends Plugin {

    private final Handler main = new Handler(Looper.getMainLooper());
    private TextToSpeech tts;
    private boolean ttsReady = false;
    private final Map<String, PluginCall> speaking = new HashMap<>();
    private SpeechRecognizer recognizer;
    private PluginCall listenCall;
    // Waiting for the wake word: the recognizer's start and stop beeps are muted, and always restored.
    private boolean quietMuted = false;

    private void setQuiet(boolean on) {
        if (on == quietMuted) return;
        AudioManager am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        if (am == null) return;
        int dir = on ? AudioManager.ADJUST_MUTE : AudioManager.ADJUST_UNMUTE;
        for (int stream : new int[] { AudioManager.STREAM_SYSTEM, AudioManager.STREAM_NOTIFICATION, AudioManager.STREAM_MUSIC }) {
            try { am.adjustStreamVolume(stream, dir, 0); } catch (Exception ignored) { /* Do Not Disturb can refuse */ }
        }
        quietMuted = on;
    }

    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        // Leaving the app ends wake-word listening and gives the phone its sounds back.
        main.post(() -> {
            if (quietMuted) {
                if (recognizer != null) recognizer.cancel();
                if (listenCall != null) { JSObject out = new JSObject(); out.put("text", ""); out.put("cancelled", true); listenCall.resolve(out); listenCall = null; }
            }
            setQuiet(false);
        });
    }

    @Override
    public void load() {
        tts = new TextToSpeech(getContext(), status -> ttsReady = status == TextToSpeech.SUCCESS);
        tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override public void onStart(String id) { }
            @Override public void onDone(String id) { finishSpeaking(id); }
            @Override public void onError(String id) { finishSpeaking(id); }
        });
    }

    @Override
    protected void handleOnDestroy() {
        if (tts != null) tts.shutdown();
        main.post(() -> { if (recognizer != null) recognizer.destroy(); setQuiet(false); });
    }

    // ---------- Fingerprint lock for private memories ----------
    // Android WebViews have no WebAuthn, so the lock lives here. A 256-bit key in the Android Keystore can be used
    // only right after a strong biometric check (fingerprint or secure face). It wraps a random memory key, which the
    // web code uses with AES-GCM exactly like the browser's passkey key. Without the fingerprint the memory key,
    // and so every private memory, cannot be read.

    private static final String LOCK_ALIAS = "medha_lock_v1";

    @PluginMethod
    public void lockAvailable(PluginCall call) {
        int r = BiometricManager.from(getContext()).canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG);
        JSObject out = new JSObject();
        out.put("available", r == BiometricManager.BIOMETRIC_SUCCESS);
        out.put("enrolled", r != BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED);
        call.resolve(out);
    }

    @PluginMethod
    public void lockSetup(PluginCall call) {
        try {
            KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
            ks.load(null);
            if (ks.containsAlias(LOCK_ALIAS)) ks.deleteEntry(LOCK_ALIAS);
            KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            KeyGenParameterSpec.Builder b = new KeyGenParameterSpec.Builder(LOCK_ALIAS,
                    KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256)
                    .setUserAuthenticationRequired(true);
            if (Build.VERSION.SDK_INT >= 24) b.setInvalidatedByBiometricEnrollment(true);
            kg.init(b.build());
            SecretKey key = kg.generateKey();
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key);
            askFingerprint(call, cipher, (c) -> {
                byte[] memoryKey = new byte[32];
                new SecureRandom().nextBytes(memoryKey);
                byte[] wrapped = c.doFinal(memoryKey);
                JSObject out = new JSObject();
                out.put("key", Base64.encodeToString(memoryKey, Base64.NO_WRAP));
                out.put("wrapped", Base64.encodeToString(wrapped, Base64.NO_WRAP));
                out.put("iv", Base64.encodeToString(c.getIV(), Base64.NO_WRAP));
                return out;
            });
        } catch (Exception e) {
            call.reject("lock_setup_failed", e);
        }
    }

    @PluginMethod
    public void lockOpen(PluginCall call) {
        try {
            KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
            ks.load(null);
            SecretKey key = (SecretKey) ks.getKey(LOCK_ALIAS, null);
            if (key == null) { call.reject("no_lock"); return; }
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, Base64.decode(call.getString("iv", ""), Base64.DEFAULT)));
            final byte[] wrapped = Base64.decode(call.getString("wrapped", ""), Base64.DEFAULT);
            askFingerprint(call, cipher, (c) -> {
                JSObject out = new JSObject();
                out.put("key", Base64.encodeToString(c.doFinal(wrapped), Base64.NO_WRAP));
                return out;
            });
        } catch (KeyPermanentlyInvalidatedException e) {
            call.reject("lock_invalidated");   // a new fingerprint was enrolled: the old key is gone by design
        } catch (Exception e) {
            call.reject("lock_open_failed", e);
        }
    }

    private interface WithCipher { JSObject run(Cipher c) throws Exception; }

    private void askFingerprint(PluginCall call, Cipher cipher, WithCipher then) {
        final FragmentActivity activity = (FragmentActivity) getActivity();
        activity.runOnUiThread(() -> {
            final boolean[] done = { false };
            BiometricPrompt prompt = new BiometricPrompt(activity, ContextCompat.getMainExecutor(activity),
                    new BiometricPrompt.AuthenticationCallback() {
                        @Override
                        public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                            if (done[0]) return;
                            done[0] = true;
                            try {
                                call.resolve(then.run(result.getCryptoObject().getCipher()));
                            } catch (Exception e) {
                                call.reject("lock_crypto_failed", e);
                            }
                        }

                        @Override
                        public void onAuthenticationError(int code, CharSequence msg) {
                            if (done[0]) return;
                            done[0] = true;
                            call.reject("lock_cancelled", String.valueOf(code));
                        }
                        // onAuthenticationFailed (a wrong finger) keeps the sheet open for another try.
                    });
            BiometricPrompt.PromptInfo info = new BiometricPrompt.PromptInfo.Builder()
                    .setTitle(call.getString("title", "Medha"))
                    .setSubtitle(call.getString("subtitle", ""))
                    .setNegativeButtonText(call.getString("cancel", "Cancel"))
                    .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG)
                    .build();
            prompt.authenticate(info, new BiometricPrompt.CryptoObject(cipher));
        });
    }

    // ---------- Torch, alarms, timers ----------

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

    // ---------- Calls ----------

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
        else start(call, new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + call.getString("number", ""))).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    }

    private void placeCall(PluginCall call) {
        start(call, new Intent(Intent.ACTION_CALL, Uri.parse("tel:" + call.getString("number", ""))).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    }

    // ---------- Contacts ----------

    // Contacts whose name matches what was said ("Sharma", "beti", "Ramesh bhaiya"). Asks for permission the first time.
    @PluginMethod
    public void findContacts(PluginCall call) {
        if (getPermissionState("contacts") != PermissionState.GRANTED) {
            requestPermissionForAlias("contacts", call, "contactsAfterPermission");
            return;
        }
        queryContacts(call);
    }

    @PermissionCallback
    private void contactsAfterPermission(PluginCall call) {
        if (getPermissionState("contacts") == PermissionState.GRANTED) queryContacts(call);
        else call.reject("permission_denied");
    }

    private void queryContacts(PluginCall call) {
        String name = call.getString("name", "").trim();
        JSArray list = new JSArray();
        if (name.isEmpty()) { JSObject out = new JSObject(); out.put("contacts", list); call.resolve(out); return; }
        Uri uri = Uri.withAppendedPath(ContactsContract.CommonDataKinds.Phone.CONTENT_FILTER_URI, Uri.encode(name));
        String[] cols = { ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME, ContactsContract.CommonDataKinds.Phone.NUMBER };
        Map<String, String> seen = new LinkedHashMap<>();
        try (Cursor c = getContext().getContentResolver().query(uri, cols, null, null, null)) {
            while (c != null && c.moveToNext() && seen.size() < 8) {
                String n = c.getString(0);
                String digits = c.getString(1) == null ? "" : c.getString(1).replaceAll("\\D", "");
                if (digits.length() >= 10) digits = digits.substring(digits.length() - 10); else continue;
                if (!seen.containsValue(digits)) seen.put(n + "|" + digits, digits);
            }
        } catch (Exception e) {
            call.reject("contacts_failed", e);
            return;
        }
        for (Map.Entry<String, String> e : seen.entrySet()) {
            JSObject o = new JSObject();
            o.put("name", e.getKey().substring(0, e.getKey().lastIndexOf('|')));
            o.put("phone", e.getValue());
            list.put(o);
        }
        JSObject out = new JSObject();
        out.put("contacts", list);
        call.resolve(out);
    }

    // Every contact with a phone number, for "Phone se log jodein".
    @PluginMethod
    public void allContacts(PluginCall call) {
        if (getPermissionState("contacts") != PermissionState.GRANTED) {
            requestPermissionForAlias("contacts", call, "allContactsAfterPermission");
            return;
        }
        listAllContacts(call);
    }

    @PermissionCallback
    private void allContactsAfterPermission(PluginCall call) {
        if (getPermissionState("contacts") == PermissionState.GRANTED) listAllContacts(call);
        else call.reject("permission_denied");
    }

    private void listAllContacts(PluginCall call) {
        String[] cols = { ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME, ContactsContract.CommonDataKinds.Phone.NUMBER };
        Map<String, String> seen = new LinkedHashMap<>();
        try (Cursor c = getContext().getContentResolver().query(ContactsContract.CommonDataKinds.Phone.CONTENT_URI, cols, null, null,
            ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " ASC")) {
            while (c != null && c.moveToNext() && seen.size() < 2000) {
                String n = c.getString(0);
                String digits = c.getString(1) == null ? "" : c.getString(1).replaceAll("\\D", "");
                if (n == null || digits.length() < 10) continue;
                digits = digits.substring(digits.length() - 10);
                if (!seen.containsKey(n)) seen.put(n, digits);
            }
        } catch (Exception e) {
            call.reject("contacts_failed", e);
            return;
        }
        JSArray list = new JSArray();
        for (Map.Entry<String, String> e : seen.entrySet()) {
            JSObject o = new JSObject();
            o.put("name", e.getKey());
            o.put("phone", e.getValue());
            list.put(o);
        }
        JSObject out = new JSObject();
        out.put("contacts", list);
        call.resolve(out);
    }

    // ---------- Spoken reminders (work with the app closed and the phone locked) ----------

    @PluginMethod
    public void scheduleSpoken(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "scheduleAfterPermission");
            return;
        }
        doSchedule(call);
    }

    @PermissionCallback
    private void scheduleAfterPermission(PluginCall call) { doSchedule(call); }

    private void doSchedule(PluginCall call) {
        try {
            JSArray items = call.getArray("items", new JSArray());
            Reminders.replaceAll(getContext(), items);
            JSObject out = new JSObject();
            AlarmManager am = (AlarmManager) getContext().getSystemService(Context.ALARM_SERVICE);
            out.put("exact", Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms());
            out.put("count", Reminders.stored(getContext()).length());
            call.resolve(out);
        } catch (Exception e) {
            call.reject("schedule_failed", e);
        }
    }

    // Android 12+: exact alarms may need the person's permission; this opens that settings page.
    @PluginMethod
    public void openExactAlarmSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            start(call, new Intent(android.provider.Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + getContext().getPackageName())).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } else call.resolve();
    }

    // ---------- Opening apps and links ----------

    @PluginMethod
    public void openApp(PluginCall call) {
        String said = simplify(call.getString("name", ""));
        JSObject out = new JSObject();
        if (said.isEmpty()) { out.put("opened", false); call.resolve(out); return; }
        if (said.contains("camera") || said.contains("कैमरा")) {
            try {
                getContext().startActivity(new Intent(MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                out.put("opened", true); out.put("label", "Camera"); call.resolve(out); return;
            } catch (Exception ignored) { }
        }
        PackageManager pm = getContext().getPackageManager();
        List<ResolveInfo> apps = pm.queryIntentActivities(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0);
        ResolveInfo best = null;
        int bestScore = 0;
        String compact = said.replace(" ", "");
        for (ResolveInfo ri : apps) {
            String label = simplify(String.valueOf(ri.loadLabel(pm)));
            String pkg = ri.activityInfo.packageName.toLowerCase(Locale.ROOT);
            int score = 0;
            if (label.equals(said) || label.replace(" ", "").equals(compact)) score = 100;
            else if (label.startsWith(said) || said.startsWith(label)) score = 80;
            else if (label.contains(said) || said.contains(label)) score = 60;
            else if (pkg.contains(compact)) score = 40;
            if (score > bestScore) { bestScore = score; best = ri; }
        }
        if (best == null) { out.put("opened", false); call.resolve(out); return; }
        Intent open = pm.getLaunchIntentForPackage(best.activityInfo.packageName);
        if (open == null) { out.put("opened", false); call.resolve(out); return; }
        getContext().startActivity(open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        out.put("opened", true);
        out.put("label", String.valueOf(best.loadLabel(pm)));
        call.resolve(out);
    }

    @PluginMethod
    public void openUrl(PluginCall call) {
        start(call, new Intent(Intent.ACTION_VIEW, Uri.parse(call.getString("url", ""))).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    }

    // Shares a file (a note's PDF). With a phone number, WhatsApp opens straight in that person's chat with the
    // file attached; the person still taps send. Without one, or without WhatsApp, the share sheet opens.
    @PluginMethod
    public void shareFile(PluginCall call) {
        String data = call.getString("data");
        if (data == null || data.isEmpty()) { call.reject("no_data"); return; }
        String name = call.getString("name", "medha-note.pdf").replaceAll("[^A-Za-z0-9._-]", "_");
        String mime = call.getString("mime", "application/pdf");
        String phone = call.getString("phone");
        String text = call.getString("text");
        try {
            File dir = new File(getContext().getCacheDir(), "shared");
            if (!dir.exists() && !dir.mkdirs()) throw new Exception("no cache dir");
            File file = new File(dir, name);
            try (FileOutputStream out = new FileOutputStream(file)) { out.write(Base64.decode(data, Base64.DEFAULT)); }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType(mime);
            send.putExtra(Intent.EXTRA_STREAM, uri);
            if (text != null && !text.isEmpty()) send.putExtra(Intent.EXTRA_TEXT, text);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            PackageManager pm = getContext().getPackageManager();
            if ("whatsapp".equals(call.getString("app"))) {
                String digits = phone == null ? "" : phone.replaceAll("\\D", "");
                if (digits.length() == 10) digits = "91" + digits;
                for (String pkg : new String[] { "com.whatsapp", "com.whatsapp.w4b" }) {
                    Intent wa = new Intent(send).setPackage(pkg);
                    if (digits.length() >= 11) wa.putExtra("jid", digits + "@s.whatsapp.net");
                    if (wa.resolveActivity(pm) == null) continue;
                    getContext().startActivity(wa);
                    JSObject r = new JSObject();
                    r.put("direct", digits.length() >= 11);
                    r.put("app", pkg);
                    call.resolve(r);
                    return;
                }
            }
            Intent chooser = Intent.createChooser(send, null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getContext().startActivity(chooser);
            JSObject r = new JSObject();
            r.put("direct", false);
            call.resolve(r);
        } catch (Exception e) {
            call.reject("share_failed", e);
        }
    }

    @PluginMethod
    public void battery(PluginCall call) {
        BatteryManager bm = (BatteryManager) getContext().getSystemService(Context.BATTERY_SERVICE);
        JSObject out = new JSObject();
        out.put("level", bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY));
        out.put("charging", bm.isCharging());
        call.resolve(out);
    }

    // ---------- The phone's own voice ----------

    @PluginMethod
    public void speak(PluginCall call) {
        if (tts == null || !ttsReady) { call.reject("tts_not_ready"); return; }
        String text = call.getString("text", "");
        Locale locale = Locale.forLanguageTag(call.getString("lang", "hi-IN"));
        if (tts.isLanguageAvailable(locale) >= TextToSpeech.LANG_AVAILABLE) tts.setLanguage(locale);
        else tts.setLanguage(new Locale("hi", "IN"));
        Float rate = call.getFloat("rate", 0.95f);
        tts.setSpeechRate(rate == null ? 0.95f : rate);
        String id = "u" + System.nanoTime();
        call.setKeepAlive(true);
        speaking.put(id, call);
        tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, id);
    }

    @PluginMethod
    public void stopSpeaking(PluginCall call) {
        if (tts != null) tts.stop();
        for (String id : new ArrayList<>(speaking.keySet())) finishSpeaking(id);
        call.resolve();
    }

    private void finishSpeaking(String id) {
        PluginCall c = speaking.remove(id);
        if (c != null) { c.resolve(); c.setKeepAlive(false); }
    }

    // ---------- The phone's own speech recognition ----------

    @PluginMethod
    public void listen(PluginCall call) {
        if (getPermissionState("mic") != PermissionState.GRANTED) {
            requestPermissionForAlias("mic", call, "listenAfterPermission");
            return;
        }
        startListening(call);
    }

    @PermissionCallback
    private void listenAfterPermission(PluginCall call) {
        if (getPermissionState("mic") == PermissionState.GRANTED) startListening(call);
        else call.reject("mic_denied");
    }

    private void startListening(PluginCall call) {
        if (!SpeechRecognizer.isRecognitionAvailable(getContext())) { call.reject("unsupported"); return; }
        main.post(() -> {
            if (listenCall != null) { listenCall.reject("cancelled"); listenCall = null; }
            if (recognizer != null) recognizer.destroy();
            setQuiet(call.getBoolean("quiet", false));
            listenCall = call;
            recognizer = SpeechRecognizer.createSpeechRecognizer(getContext());
            recognizer.setRecognitionListener(new RecognitionListener() {
                @Override public void onReadyForSpeech(Bundle b) { notifyListeners("listenState", state("ready")); }
                @Override public void onBeginningOfSpeech() { notifyListeners("listenState", state("speaking")); }
                @Override public void onRmsChanged(float db) {
                    JSObject o = new JSObject(); o.put("level", Math.max(0, Math.min(1, (db + 2) / 12))); notifyListeners("listenLevel", o);
                }
                @Override public void onBufferReceived(byte[] buffer) { }
                @Override public void onEndOfSpeech() { notifyListeners("listenState", state("thinking")); }
                @Override public void onError(int error) {
                    setQuiet(false);
                    PluginCall c = listenCall; listenCall = null;
                    if (c == null) return;
                    if (error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) {
                        JSObject out = new JSObject(); out.put("text", ""); c.resolve(out);
                    } else if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) c.reject("mic_denied");
                    else if (error == SpeechRecognizer.ERROR_NETWORK || error == SpeechRecognizer.ERROR_NETWORK_TIMEOUT) c.reject("network");
                    else c.reject("stt_" + error);
                }
                @Override public void onResults(Bundle results) {
                    setQuiet(false);
                    PluginCall c = listenCall; listenCall = null;
                    if (c == null) return;
                    ArrayList<String> list = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    JSObject out = new JSObject();
                    out.put("text", list != null && !list.isEmpty() ? list.get(0) : "");
                    c.resolve(out);
                }
                @Override public void onPartialResults(Bundle partial) {
                    ArrayList<String> list = partial.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    if (list != null && !list.isEmpty()) { JSObject o = new JSObject(); o.put("text", list.get(0)); notifyListeners("listenPartial", o); }
                }
                @Override public void onEvent(int type, Bundle params) { }
            });
            Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE, call.getString("lang", "hi-IN"))
                .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                .putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1500L)
                .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
            recognizer.startListening(i);
        });
    }

    @PluginMethod
    public void stopListening(PluginCall call) {
        main.post(() -> { if (recognizer != null) recognizer.stopListening(); });
        call.resolve();
    }

    @PluginMethod
    public void cancelListening(PluginCall call) {
        main.post(() -> {
            if (recognizer != null) recognizer.cancel();
            setQuiet(false);
            if (listenCall != null) { JSObject out = new JSObject(); out.put("text", ""); out.put("cancelled", true); listenCall.resolve(out); listenCall = null; }
        });
        call.resolve();
    }

    private static JSObject state(String s) { JSObject o = new JSObject(); o.put("state", s); return o; }

    // ---------- Calendar (the phone's calendar, which syncs to Google Calendar) ----------

    @PluginMethod
    public void addCalendarEvent(PluginCall call) {
        if (getPermissionState("calendar") != PermissionState.GRANTED) {
            requestPermissionForAlias("calendar", call, "calendarAfterPermission");
            return;
        }
        insertEvent(call);
    }

    @PermissionCallback
    private void calendarAfterPermission(PluginCall call) {
        if (getPermissionState("calendar") == PermissionState.GRANTED) insertEvent(call);
        else call.reject("permission_denied");
    }

    private void insertEvent(PluginCall call) {
        ContentResolver cr = getContext().getContentResolver();
        long calId = -1;
        String account = "";
        String[] cols = { CalendarContract.Calendars._ID, CalendarContract.Calendars.ACCOUNT_TYPE, CalendarContract.Calendars.IS_PRIMARY, CalendarContract.Calendars.ACCOUNT_NAME };
        String sel = CalendarContract.Calendars.VISIBLE + "=1 AND " + CalendarContract.Calendars.CALENDAR_ACCESS_LEVEL + ">=" + CalendarContract.Calendars.CAL_ACCESS_CONTRIBUTOR;
        try (Cursor c = cr.query(CalendarContract.Calendars.CONTENT_URI, cols, sel, null, null)) {
            int bestScore = -1;
            while (c != null && c.moveToNext()) {
                int score = ("com.google".equals(c.getString(1)) ? 2 : 0) + (c.getInt(2) == 1 ? 1 : 0);
                if (score > bestScore) { bestScore = score; calId = c.getLong(0); account = c.getString(3); }
            }
        } catch (Exception e) {
            call.reject("calendar_failed", e);
            return;
        }
        if (calId < 0) { call.reject("no_calendar"); return; }
        Double startD = call.getDouble("start");
        Double endD = call.getDouble("end");
        long start = startD == null ? System.currentTimeMillis() : startD.longValue();
        long end = endD == null ? start + 30 * 60 * 1000 : endD.longValue();
        ContentValues v = new ContentValues();
        v.put(CalendarContract.Events.CALENDAR_ID, calId);
        v.put(CalendarContract.Events.TITLE, call.getString("title", "Medha"));
        v.put(CalendarContract.Events.DESCRIPTION, call.getString("notes", "Medha"));
        v.put(CalendarContract.Events.DTSTART, start);
        v.put(CalendarContract.Events.DTEND, end);
        v.put(CalendarContract.Events.EVENT_TIMEZONE, TimeZone.getDefault().getID());
        v.put(CalendarContract.Events.HAS_ALARM, 1);
        try {
            Uri uri = cr.insert(CalendarContract.Events.CONTENT_URI, v);
            long eventId = uri == null ? -1 : Long.parseLong(uri.getLastPathSegment());
            if (eventId > 0) {
                ContentValues r = new ContentValues();
                r.put(CalendarContract.Reminders.EVENT_ID, eventId);
                r.put(CalendarContract.Reminders.MINUTES, call.getInt("remindBefore", 15));
                r.put(CalendarContract.Reminders.METHOD, CalendarContract.Reminders.METHOD_ALERT);
                cr.insert(CalendarContract.Reminders.CONTENT_URI, r);
            }
            JSObject out = new JSObject();
            out.put("id", eventId);
            out.put("account", account);
            call.resolve(out);
        } catch (Exception e) {
            call.reject("calendar_failed", e);
        }
    }

    // ---------- Helpers ----------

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
