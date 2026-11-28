package in.medha.app;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Medha's own native plugin: torch, alarms, timers, direct calls, opening apps, battery.
        registerPlugin(MedhaDevicePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
