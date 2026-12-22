package io.github.gggrim.qrarchive;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import android.webkit.MimeTypeMap;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Hands a file created by the web app to Android: saved through the system file dialog or shared
 * with another app. Blob downloads do not work in the WebView.
 *
 * The web app sends the file in Base64 chunks, which keeps the memory use of the bridge small.
 * Only one export at a time; start() discards the previous one.
 */
@CapacitorPlugin(name = "FileExport")
public class FileExportPlugin extends Plugin {

    /** Must match res/xml/file_paths.xml. */
    private static final String DIRECTORY = "export";

    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private File file;
    private String mimeType;

    private File directory() {
        return new File(getContext().getCacheDir(), DIRECTORY);
    }

    @PluginMethod
    public void start(PluginCall call) {
        String name = new File(call.getString("name", "")).getName().replaceAll("[\\x00-\\x1f]", "").trim();
        if (name.isEmpty() || name.equals(".") || name.equals("..")) name = "file";
        File dir = directory();
        // Files shared earlier are no longer needed by the receiving app at this point.
        File[] old = dir.listFiles();
        if (old != null) for (File f : old) f.delete();
        if (!dir.isDirectory() && !dir.mkdirs()) {
            call.reject("Cannot create " + dir);
            return;
        }
        file = new File(dir, name);
        mimeType = call.getString("type", "application/octet-stream");
        // Restored files arrive without a type. With one, the save dialog keeps the extension at the end
        // when it has to rename ("note (1).txt" instead of "note.txt (1)"), and apps can open the file.
        if (mimeType.equals("application/octet-stream")) {
            String extension = MimeTypeMap.getFileExtensionFromUrl(Uri.encode(name));
            String guessed = MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension.toLowerCase(Locale.ROOT));
            if (guessed != null) mimeType = guessed;
        }
        try {
            new FileOutputStream(file).close();
            call.resolve();
        } catch (IOException e) {
            call.reject(e.getMessage(), e);
        }
    }

    @PluginMethod
    public void append(PluginCall call) {
        if (file == null) {
            call.reject("No export started");
            return;
        }
        try (OutputStream out = new FileOutputStream(file, true)) {
            out.write(Base64.decode(call.getString("data", ""), Base64.DEFAULT));
            call.resolve();
        } catch (IOException | IllegalArgumentException e) {
            call.reject(e.getMessage(), e);
        }
    }

    /** Opens the system dialog for saving. Resolves with saved = false when cancelled. */
    @PluginMethod
    public void save(PluginCall call) {
        if (file == null) {
            call.reject("No export started");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(mimeType)
            .putExtra(Intent.EXTRA_TITLE, file.getName());
        try {
            startActivityForResult(call, intent, "saved");
        } catch (ActivityNotFoundException e) {
            call.reject(e.getMessage(), e);
        }
    }

    @ActivityCallback
    private void saved(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Uri target = result.getData() == null ? null : result.getData().getData();
        if (result.getResultCode() != Activity.RESULT_OK || target == null) {
            call.resolve(new JSObject().put("saved", false));
            return;
        }
        // Runs on the main thread; copying a large file there would freeze the app.
        File source = file;
        io.execute(() -> {
            try (
                InputStream in = new FileInputStream(source);
                OutputStream out = getContext().getContentResolver().openOutputStream(target, "wt")
            ) {
                if (out == null) throw new IOException("Cannot open " + target);
                byte[] buffer = new byte[64 * 1024];
                for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
                call.resolve(new JSObject().put("saved", true));
            } catch (IOException | SecurityException e) {
                call.reject(e.getMessage(), e);
            }
        });
    }

    /** Opens the system share sheet. */
    @PluginMethod
    public void share(PluginCall call) {
        if (file == null) {
            call.reject("No export started");
            return;
        }
        Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
        Intent send = new Intent(Intent.ACTION_SEND)
            .setType(mimeType)
            .putExtra(Intent.EXTRA_STREAM, uri)
            .putExtra(Intent.EXTRA_TITLE, file.getName())
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        // Lets the share sheet show a preview, and passes the permission on to the chosen app.
        send.setClipData(ClipData.newRawUri(file.getName(), uri));
        try {
            getActivity().startActivity(Intent.createChooser(send, null));
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject(e.getMessage(), e);
        }
    }

    @Override
    protected void handleOnDestroy() {
        io.shutdown();
    }
}
