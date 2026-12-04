package com.libretv.client;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Log;
import android.webkit.JavascriptInterface;
import android.widget.Toast;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

/**
 * WebView ↔ 原生：把前端 Blob 分片写入系统「电影/Movies/LibreTV」，
 * 以便文件管理器与相册可见（应用内 Cache/IndexedDB 对系统不可见）。
 */
public final class NativeMediaSaver {
    private final Activity activity;
    private final Map<String, Session> sessions = new HashMap<>();

    private static final class Session {
        final String filename;
        final String mime;
        Uri uri;
        OutputStream out;
        File legacyFile;
        boolean failed;
        String error;

        Session(String filename, String mime) {
            this.filename = filename;
            this.mime = mime;
        }
    }

    public NativeMediaSaver(Activity activity) {
        this.activity = activity;
    }

    /** 供前端探测：是否可用原生落盘 */
    @JavascriptInterface
    public boolean canSaveToDevice() {
        return true;
    }

    /**
     * 开始写入。返回 sessionId；失败返回空串。
     */
    @JavascriptInterface
    public String saveFileBegin(String filename, String mime) {
        final String safeName = sanitizeFilename(filename);
        final String safeMime = (mime == null || mime.isEmpty()) ? "video/mp4" : mime;
        try {
            Session s = new Session(safeName, safeMime);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues values = new ContentValues();
                values.put(MediaStore.Video.Media.DISPLAY_NAME, safeName);
                values.put(MediaStore.Video.Media.MIME_TYPE, safeMime);
                values.put(MediaStore.Video.Media.RELATIVE_PATH,
                        Environment.DIRECTORY_MOVIES + "/LibreTV");
                values.put(MediaStore.Video.Media.IS_PENDING, 1);
                ContentResolver cr = activity.getContentResolver();
                Uri uri = cr.insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, values);
                if (uri == null) throw new IllegalStateException("MediaStore insert 失败");
                OutputStream out = cr.openOutputStream(uri);
                if (out == null) throw new IllegalStateException("无法打开输出流");
                s.uri = uri;
                s.out = out;
            } else {
                File dir = new File(
                        Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MOVIES),
                        "LibreTV");
                if (!dir.exists() && !dir.mkdirs()) {
                    throw new IllegalStateException("无法创建目录 " + dir.getAbsolutePath());
                }
                File file = new File(dir, safeName);
                s.legacyFile = file;
                s.out = new FileOutputStream(file);
            }
            String id = UUID.randomUUID().toString();
            synchronized (sessions) {
                sessions.put(id, s);
            }
            return id;
        } catch (Exception e) {
            Log.e("LibreTV", "saveFileBegin: " + e.getMessage());
            toast("保存失败：" + e.getMessage());
            return "";
        }
    }

    @JavascriptInterface
    public boolean saveFileChunk(String sessionId, String base64Chunk) {
        Session s;
        synchronized (sessions) {
            s = sessions.get(sessionId);
        }
        if (s == null || s.failed || s.out == null) return false;
        try {
            byte[] data = Base64.decode(base64Chunk, Base64.DEFAULT);
            s.out.write(data);
            return true;
        } catch (Exception e) {
            s.failed = true;
            s.error = e.getMessage();
            Log.e("LibreTV", "saveFileChunk: " + e.getMessage());
            return false;
        }
    }

    @JavascriptInterface
    public boolean saveFileEnd(String sessionId) {
        Session s;
        synchronized (sessions) {
            s = sessions.remove(sessionId);
        }
        if (s == null) return false;
        try {
            if (s.out != null) {
                s.out.flush();
                s.out.close();
                s.out = null;
            }
            if (s.failed) {
                cleanupFailed(s);
                toast("保存失败：" + (s.error != null ? s.error : "写入中断"));
                return false;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && s.uri != null) {
                ContentValues done = new ContentValues();
                done.put(MediaStore.Video.Media.IS_PENDING, 0);
                activity.getContentResolver().update(s.uri, done, null, null);
            } else if (s.legacyFile != null) {
                // 通知相册扫描
                android.media.MediaScannerConnection.scanFile(
                        activity,
                        new String[]{s.legacyFile.getAbsolutePath()},
                        new String[]{s.mime},
                        null);
            }
            toast("已保存到「电影/LibreTV」：" + s.filename);
            return true;
        } catch (Exception e) {
            cleanupFailed(s);
            Log.e("LibreTV", "saveFileEnd: " + e.getMessage());
            toast("保存失败：" + e.getMessage());
            return false;
        }
    }

    @JavascriptInterface
    public void saveFileAbort(String sessionId) {
        Session s;
        synchronized (sessions) {
            s = sessions.remove(sessionId);
        }
        if (s == null) return;
        try {
            if (s.out != null) s.out.close();
        } catch (Exception ignored) {
        }
        cleanupFailed(s);
    }

    private void cleanupFailed(Session s) {
        try {
            if (s.out != null) s.out.close();
        } catch (Exception ignored) {
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && s.uri != null) {
            try {
                activity.getContentResolver().delete(s.uri, null, null);
            } catch (Exception ignored) {
            }
        } else if (s.legacyFile != null && s.legacyFile.exists()) {
            //noinspection ResultOfMethodCallIgnored
            s.legacyFile.delete();
        }
    }

    private void toast(final String msg) {
        activity.runOnUiThread(() ->
                Toast.makeText(activity, msg, Toast.LENGTH_SHORT).show());
    }

    private static String sanitizeFilename(String name) {
        if (name == null || name.trim().isEmpty()) return "libretv-" + System.currentTimeMillis() + ".mp4";
        String cleaned = name.trim().replaceAll("[\\\\/:*?\"<>|\\x00-\\x1f]", "_");
        if (cleaned.length() > 180) {
            int dot = cleaned.lastIndexOf('.');
            String ext = dot > 0 ? cleaned.substring(dot) : ".mp4";
            cleaned = cleaned.substring(0, Math.min(160, cleaned.length())) + ext;
        }
        if (!cleaned.contains(".")) cleaned = cleaned + ".mp4";
        return cleaned;
    }
}
