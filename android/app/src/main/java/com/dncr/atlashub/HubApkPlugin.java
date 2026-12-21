package com.dncr.atlashub;

import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.Log;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Atlas Hub APK güncelleme: HttpURLConnection indirme + kurulum Intent.
 *
 * GitHub release asset URL'leri 302 → Azure CDN. Android DownloadManager
 * sıkça User-Agent / yönlendirme yüzünden STATUS_PENDING'de kalır (UI: %0).
 * Doğrudan HTTP indirme + tarayıcı UA daha güvenilir.
 */
@CapacitorPlugin(name = "HubApk")
public class HubApkPlugin extends Plugin {
    private static final String TAG = "HubApk";
    private static final String APK_NAME = "atlas-hub-update.apk";
    private static final String USER_AGENT =
            "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 "
                    + "(KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36 AtlasHub/1";
    private static final int CONNECT_TIMEOUT_MS = 20000;
    private static final int READ_TIMEOUT_MS = 60000;
    private static final int MAX_REDIRECTS = 8;

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final AtomicBoolean downloading = new AtomicBoolean(false);
    private Future<?> downloadFuture;

    @PluginMethod
    public void openExternal(PluginCall call) {
        String url = call.getString("url", "");
        if (url.isEmpty()) {
            call.reject("url required");
            return;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            Log.e(TAG, "openExternal", e);
            call.reject(e.getMessage() != null ? e.getMessage() : "open_fail");
        }
    }

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        String url = call.getString("url", "");
        if (url.isEmpty()) {
            call.reject("url required");
            return;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            PackageManager pm = getContext().getPackageManager();
            if (!pm.canRequestPackageInstalls()) {
                try {
                    Intent settings =
                            new Intent(
                                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                    Uri.parse("package:" + getContext().getPackageName()));
                    settings.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    getContext().startActivity(settings);
                } catch (Exception e) {
                    Log.w(TAG, "install settings", e);
                }
            }
        }

        if (!downloading.compareAndSet(false, true)) {
            call.reject("download_in_progress");
            return;
        }

        JSObject started = new JSObject();
        started.put("ok", true);
        started.put("mode", "http");
        call.resolve(started);

        emitProgress(0, -1, "running");

        final String downloadUrl = url;
        downloadFuture =
                executor.submit(
                        () -> {
                            try {
                                File apk = downloadToFile(downloadUrl);
                                mainHandler.post(
                                        () -> {
                                            try {
                                                emitProgress(
                                                        apk.length(), apk.length(), "successful");
                                                promptInstall(apk);
                                            } catch (Exception e) {
                                                Log.e(TAG, "promptInstall", e);
                                                notifyListeners(
                                                        "installError", errObj(e.getMessage()));
                                            } finally {
                                                downloading.set(false);
                                            }
                                        });
                            } catch (Exception e) {
                                Log.e(TAG, "download", e);
                                mainHandler.post(
                                        () -> {
                                            downloading.set(false);
                                            notifyListeners(
                                                    "installError",
                                                    errObj(
                                                            e.getMessage() != null
                                                                    ? e.getMessage()
                                                                    : "download_fail"));
                                        });
                            }
                        });
    }

    private File downloadToFile(String startUrl) throws Exception {
        File destDir = getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        if (destDir == null) {
            throw new IllegalStateException("downloads_dir_missing");
        }
        if (!destDir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            destDir.mkdirs();
        }
        File dest = new File(destDir, APK_NAME);
        File partial = new File(destDir, APK_NAME + ".part");
        if (dest.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dest.delete();
        }
        if (partial.exists()) {
            //noinspection ResultOfMethodCallIgnored
            partial.delete();
        }

        HttpURLConnection conn = null;
        String current = startUrl;
        try {
            for (int hop = 0; hop <= MAX_REDIRECTS; hop++) {
                URL u = new URL(current);
                conn = (HttpURLConnection) u.openConnection();
                conn.setInstanceFollowRedirects(false);
                conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
                conn.setReadTimeout(READ_TIMEOUT_MS);
                conn.setRequestProperty("User-Agent", USER_AGENT);
                conn.setRequestProperty("Accept", "*/*");
                conn.setRequestProperty("Accept-Encoding", "identity");
                conn.connect();

                int code = conn.getResponseCode();
                if (code == HttpURLConnection.HTTP_MOVED_PERM
                        || code == HttpURLConnection.HTTP_MOVED_TEMP
                        || code == HttpURLConnection.HTTP_SEE_OTHER
                        || code == 307
                        || code == 308) {
                    String loc = conn.getHeaderField("Location");
                    conn.disconnect();
                    conn = null;
                    if (loc == null || loc.isEmpty()) {
                        throw new IllegalStateException("redirect_missing");
                    }
                    current = new URL(u, loc).toString();
                    continue;
                }

                if (code < 200 || code >= 300) {
                    throw new IllegalStateException("http_" + code);
                }

                long total = conn.getContentLengthLong();
                try (InputStream in = conn.getInputStream();
                        FileOutputStream out = new FileOutputStream(partial)) {
                    byte[] buf = new byte[64 * 1024];
                    long soFar = 0L;
                    long lastEmit = 0L;
                    int n;
                    while ((n = in.read(buf)) != -1) {
                        out.write(buf, 0, n);
                        soFar += n;
                        long now = System.currentTimeMillis();
                        if (now - lastEmit >= 200L || (total > 0 && soFar >= total)) {
                            lastEmit = now;
                            final long bytes = soFar;
                            final long tot = total;
                            mainHandler.post(() -> emitProgress(bytes, tot, "running"));
                        }
                    }
                    out.flush();
                }

                if (!partial.renameTo(dest)) {
                    // rename failed (cross-fs) — copy then delete
                    try (InputStream in = new java.io.FileInputStream(partial);
                            FileOutputStream out = new FileOutputStream(dest)) {
                        byte[] buf = new byte[64 * 1024];
                        int n;
                        while ((n = in.read(buf)) != -1) {
                            out.write(buf, 0, n);
                        }
                    }
                    //noinspection ResultOfMethodCallIgnored
                    partial.delete();
                }

                if (!dest.exists() || dest.length() < 1000) {
                    throw new IllegalStateException("apk_missing");
                }
                return dest;
            }
            throw new IllegalStateException("too_many_redirects");
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    private void emitProgress(long soFar, long total, String status) {
        int percent = 0;
        if (total > 0) {
            percent = (int) Math.min(100L, Math.max(0L, (soFar * 100L) / total));
        } else if ("successful".equals(status)) {
            percent = 100;
        }
        JSObject ev = new JSObject();
        ev.put("bytes", soFar);
        ev.put("total", total);
        ev.put("percent", percent);
        ev.put("status", status);
        notifyListeners("downloadProgress", ev);
    }

    private void promptInstall(File apk) {
        if (!apk.exists() || apk.length() < 1000) {
            throw new IllegalStateException("apk_missing");
        }

        Uri contentUri =
                FileProvider.getUriForFile(
                        getContext(), getContext().getPackageName() + ".fileprovider", apk);

        Intent install = new Intent(Intent.ACTION_VIEW);
        install.setDataAndType(contentUri, "application/vnd.android.package-archive");
        install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        install.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(install);

        JSObject ev = new JSObject();
        ev.put("ok", true);
        notifyListeners("installReady", ev);
    }

    private static JSObject errObj(String msg) {
        JSObject o = new JSObject();
        o.put("message", msg != null ? msg : "error");
        return o;
    }

    @Override
    protected void handleOnDestroy() {
        if (downloadFuture != null) {
            downloadFuture.cancel(true);
        }
        downloading.set(false);
        executor.shutdownNow();
        super.handleOnDestroy();
    }
}
