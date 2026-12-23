package io.github.gggrim.qrarchive;

import android.os.Bundle;
import android.os.Environment;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;
import java.io.File;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Plugins of the app itself must be registered before the bridge starts.
        registerPlugin(FileExportPlugin.class);
        registerPlugin(IncomingFilesPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                back();
            }
        });
        // Recreated, for example after the system closed the app behind the camera app: keep the photo.
        if (savedInstanceState == null) deleteOldPhotos();
    }

    /**
     * The web app decides first (src/main.ts, qrArchiveBack): it closes an open dialog or returns to
     * the overview. Only from there does the back button leave the app, which stays in memory.
     */
    private void back() {
        WebView web = getBridge() == null ? null : getBridge().getWebView();
        if (web == null) {
            moveTaskToBack(true);
            return;
        }
        web.evaluateJavascript("window.qrArchiveBack ? window.qrArchiveBack() : false", (handled) -> {
            if (!"true".equals(handled)) moveTaskToBack(true);
        });
    }

    /**
     * "Take a photo" leaves every photo in Pictures/ (see BridgeWebChromeClient), and Capacitor never
     * removes them. They are only needed until the web app has read them, so they go at the next start.
     */
    private void deleteOldPhotos() {
        File dir = getExternalFilesDir(Environment.DIRECTORY_PICTURES);
        if (dir == null) return;
        new Thread(() -> {
            File[] photos = dir.listFiles((d, name) -> name.startsWith("JPEG_") && name.endsWith(".jpg"));
            if (photos != null) for (File photo : photos) photo.delete();
        }).start();
    }
}
