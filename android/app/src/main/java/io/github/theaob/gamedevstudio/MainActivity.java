package io.github.theaob.gamedevstudio;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Draw behind the status and navigation bars on every Android version, the way
        // Android 15+ does by default for apps targeting SDK 35. Capacitor's SystemBars
        // plugin hands the bar sizes to the web UI, which pads itself (--safe-top/--safe-bottom).
        EdgeToEdge.enable(this);
        // The app's own plugins must be registered before the bridge starts.
        registerPlugin(PlayGamesPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
