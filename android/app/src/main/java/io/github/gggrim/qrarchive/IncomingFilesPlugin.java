package io.github.gggrim.qrarchive;

import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import androidx.core.content.IntentCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Receives files that other apps share with QR-archive or open with it.
 *
 * Each file is copied into the cache, and the web app fetches it from there through the local
 * server of Capacitor (Capacitor.convertFileSrc), so no file content goes over the bridge.
 * The event "received" is kept until the web app listens, which covers a share that starts the app.
 */
@CapacitorPlugin(name = "IncomingFiles")
public class IncomingFilesPlugin extends Plugin {

    private static final String DIRECTORY = "incoming";
    /** Archives hold kilobytes, scans at most some hundred megabytes; anything larger is a mistake. */
    private static final long MAX_SIZE = 512L * 1024 * 1024;

    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private int counter = 0;

    private File directory() {
        return new File(getContext().getCacheDir(), DIRECTORY);
    }

    @Override
    public void load() {
        Intent intent = getActivity().getIntent();
        // Recreating the activity delivers the same intent again; it must not be received twice.
        getActivity().setIntent(new Intent(Intent.ACTION_MAIN));
        io.execute(() -> {
            deleteTree(directory());
            receive(intent);
        });
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        io.execute(() -> receive(intent));
    }

    /** Deletes the copies once the web app has read them. */
    @PluginMethod
    public void release(PluginCall call) {
        JSArray paths = call.getArray("paths", new JSArray());
        io.execute(() -> {
            String root = directory().getAbsolutePath() + File.separator;
            for (int i = 0; i < paths.length(); i++) {
                File file = new File(paths.optString(i));
                // Only copies made here, never any other file of the app.
                if (file.getAbsolutePath().startsWith(root)) deleteTree(file.getParentFile());
            }
            call.resolve();
        });
    }

    private static List<Uri> urisOf(Intent intent) {
        List<Uri> uris = new ArrayList<>();
        if (intent == null || intent.getAction() == null) return uris;
        switch (intent.getAction()) {
            case Intent.ACTION_SEND:
                Uri one = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri.class);
                if (one != null) uris.add(one);
                break;
            case Intent.ACTION_SEND_MULTIPLE:
                List<Uri> many = IntentCompat.getParcelableArrayListExtra(intent, Intent.EXTRA_STREAM, Uri.class);
                if (many != null) uris.addAll(many);
                break;
            case Intent.ACTION_VIEW:
                if (intent.getData() != null) uris.add(intent.getData());
                break;
            default:
                break;
        }
        // file:// could point into the private files of this app; other apps share through content://.
        uris.removeIf((uri) -> uri == null || !ContentResolver.SCHEME_CONTENT.equals(uri.getScheme()));
        return uris;
    }

    private void receive(Intent intent) {
        List<Uri> uris = urisOf(intent);
        if (uris.isEmpty()) return;
        ContentResolver resolver = getContext().getContentResolver();
        JSArray files = new JSArray();
        JSArray failed = new JSArray();
        for (Uri uri : uris) {
            String name = displayName(resolver, uri);
            try {
                File dir = new File(directory(), String.valueOf(++counter));
                if (!dir.mkdirs()) throw new IOException("Cannot create " + dir);
                File file = new File(dir, name);
                copy(resolver, uri, file);
                String type = resolver.getType(uri);
                files.put(
                    new JSObject()
                        .put("name", name)
                        .put("type", type == null ? "" : type)
                        .put("path", file.getAbsolutePath())
                        .put("lastModified", lastModified(resolver, uri))
                );
            } catch (IOException | SecurityException e) {
                failed.put(name);
            }
        }
        notifyListeners("received", new JSObject().put("files", files).put("failed", failed), true);
    }

    private static String displayName(ContentResolver resolver, Uri uri) {
        String name = null;
        try (Cursor cursor = resolver.query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) name = cursor.getString(0);
        } catch (RuntimeException e) {
            // Some providers do not answer queries; the name is only for display.
        }
        if (name == null) name = uri.getLastPathSegment();
        name = name == null ? "" : new File(name).getName().replaceAll("[\\x00-\\x1f]", "").trim();
        return name.isEmpty() || name.equals(".") || name.equals("..") ? "file" : name;
    }

    /** Goes into the archive. Only document providers know it; otherwise 0, and the web app uses now. */
    private static long lastModified(ContentResolver resolver, Uri uri) {
        try (Cursor cursor = resolver.query(uri, new String[] { DocumentsContract.Document.COLUMN_LAST_MODIFIED }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst() && !cursor.isNull(0)) return cursor.getLong(0);
        } catch (RuntimeException e) {
            // Not a document provider.
        }
        return 0;
    }

    private static void copy(ContentResolver resolver, Uri uri, File target) throws IOException {
        try (InputStream in = resolver.openInputStream(uri); OutputStream out = new FileOutputStream(target)) {
            if (in == null) throw new IOException("Cannot open " + uri);
            byte[] buffer = new byte[64 * 1024];
            long total = 0;
            for (int n; (n = in.read(buffer)) > 0; ) {
                total += n;
                if (total > MAX_SIZE) throw new IOException("Too large");
                out.write(buffer, 0, n);
            }
        } catch (IOException e) {
            target.delete();
            throw e;
        }
    }

    private static void deleteTree(File file) {
        if (file == null) return;
        File[] children = file.listFiles();
        if (children != null) for (File child : children) deleteTree(child);
        file.delete();
    }

    @Override
    protected void handleOnDestroy() {
        io.shutdown();
    }
}
