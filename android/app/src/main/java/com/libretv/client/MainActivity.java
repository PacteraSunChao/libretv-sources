package com.libretv.client;

import android.app.Activity;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.graphics.Color;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.annotation.SuppressLint;
import android.widget.FrameLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.security.SecureRandom;

/**
 * 精简壳：仅全屏 WebView + 本地 Node 服务 + 自动登录。
 * 内容 UI 由 web/ 影院风前端提供；日志 / 设置 / 沉浸等原生面板已移除。
 */
public class MainActivity extends Activity implements LocalServer.Callback {

    private static final String PREF = "libretv";
    private static final String KEY_PORT = "local_port";
    private static final String KEY_PASSWORD_AUTO = "local_password_auto";
    private static final String KEY_LAN = "lan_mode";
    private static final int DEFAULT_PORT = 8899;
    private static final int BG = Color.parseColor("#0B0D12");
    private static final int ACCENT = Color.parseColor("#E8A838");

    private SharedPreferences prefs;
    private LocalServer localServer;
    private WebView web;
    private ProgressBar progress;
    private TextView statusText;
    private FrameLayout root;
    private View customView;
    private WebChromeClient.CustomViewCallback customViewCallback;
    /** 进入系统全屏前的方向，退出全屏时还原 */
    private int orientationBeforeFullscreen = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED;

    private int localPort = DEFAULT_PORT;
    private boolean lanMode = false;
    private String effectivePassword = "";
    private String currentUrl = "";
    private String autoLoginTemplate = "";
    private String lastFinishedUrl = "";
    private long lastFinishedAt = 0;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        prefs = getSharedPreferences(PREF, MODE_PRIVATE);
        localPort = prefs.getInt(KEY_PORT, DEFAULT_PORT);
        lanMode = prefs.getBoolean(KEY_LAN, false);
        effectivePassword = resolvePassword();
        localServer = new LocalServer(this, this);
        autoLoginTemplate = readAsset("auto-login.js");

        buildUi();
        configureWeb();
        setVolumeControlStream(AudioManager.STREAM_MUSIC);
        // 使用期间禁止自动熄屏（观看 / 浏览均保持亮屏）
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            getWindow().setStatusBarColor(BG);
            getWindow().setNavigationBarColor(BG);
        }

        String abi = LocalServer.abiProblem();
        if (abi != null) {
            showStatus("无法启动内置服务\n" + abi);
            return;
        }
        showStatus("正在启动…");
        localServer.start(localPort, effectivePassword, lanMode);
    }

    private String resolvePassword() {
        String auto = prefs.getString(KEY_PASSWORD_AUTO, "");
        if (auto == null || auto.isEmpty()) {
            auto = randomPassword();
            prefs.edit().putString(KEY_PASSWORD_AUTO, auto).apply();
        }
        return auto;
    }

    private static String randomPassword() {
        byte[] buf = new byte[16];
        new SecureRandom().nextBytes(buf);
        StringBuilder sb = new StringBuilder(32);
        for (byte b : buf) {
            String h = Integer.toHexString(b & 0xff);
            if (h.length() == 1) sb.append('0');
            sb.append(h);
        }
        return sb.toString();
    }

    private void buildUi() {
        root = new FrameLayout(this);
        root.setBackgroundColor(BG);

        web = new WebView(this);
        web.setBackgroundColor(BG);
        root.addView(web, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));

        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);
        progress.setProgress(0);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            progress.setProgressTintList(android.content.res.ColorStateList.valueOf(ACCENT));
        }
        FrameLayout.LayoutParams pp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(3));
        pp.gravity = Gravity.TOP;
        root.addView(progress, pp);

        statusText = new TextView(this);
        statusText.setTextColor(Color.WHITE);
        statusText.setTextSize(14);
        statusText.setGravity(Gravity.CENTER);
        statusText.setPadding(dp(24), dp(24), dp(24), dp(24));
        statusText.setVisibility(View.GONE);
        root.addView(statusText, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));

        setContentView(root);
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void configureWeb() {
        WebSettings ws = web.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setDatabaseEnabled(true);
        ws.setAllowFileAccess(true);
        ws.setAllowContentAccess(true);
        ws.setUseWideViewPort(true);
        ws.setLoadWithOverviewMode(false);
        ws.setBuiltInZoomControls(false);
        ws.setDisplayZoomControls(false);
        ws.setSupportZoom(false);
        ws.setMediaPlaybackRequiresUserGesture(false);
        ws.setCacheMode(WebSettings.LOAD_DEFAULT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            ws.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        }
        ws.setUserAgentString(ws.getUserAgentString() + " LibreTVAndroid/1.0");

        // 下载导出：前端 Blob 分片写入 Movies/LibreTV（相册/文件管理可见）
        web.addJavascriptInterface(new NativeMediaSaver(this), "LibreTVNative");

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            cookies.setAcceptThirdPartyCookies(web, true);
        }

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleExternal(url);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    return handleExternal(request.getUrl().toString());
                }
                return false;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (url == null || currentUrl.isEmpty() || !url.startsWith(currentUrl)) return;
                long now = System.currentTimeMillis();
                if (url.equals(lastFinishedUrl) && now - lastFinishedAt < 1200) return;
                lastFinishedUrl = url;
                lastFinishedAt = now;
                if (!autoLoginTemplate.isEmpty() && web != null) {
                    web.evaluateJavascript(
                            autoLoginTemplate.replace("__PASSWORD__", JSONObject.quote(effectivePassword)),
                            null);
                }
            }

            @Override
            public void onReceivedError(WebView view, int errorCode, String description, String failingUrl) {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
                    showStatus("加载失败：" + description);
                }
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && request.isForMainFrame()) {
                    showStatus("加载失败：" + error.getDescription());
                }
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                progress.setProgress(newProgress);
                progress.setVisibility(newProgress >= 100 ? View.GONE : View.VISIBLE);
            }

            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                if (customView != null) {
                    callback.onCustomViewHidden();
                    return;
                }
                customView = view;
                customViewCallback = callback;
                orientationBeforeFullscreen = getRequestedOrientation();
                // 系统全屏（ArtPlayer fullscreen）强制横屏；网页全屏不走此回调
                setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                getWindow().addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
                root.addView(customView, new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT));
                web.setVisibility(View.GONE);
            }

            @Override
            public void onHideCustomView() {
                if (customView == null) return;
                root.removeView(customView);
                customView = null;
                if (customViewCallback != null) customViewCallback.onCustomViewHidden();
                customViewCallback = null;
                getWindow().clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
                setRequestedOrientation(orientationBeforeFullscreen);
                web.setVisibility(View.VISIBLE);
            }
        });
    }

    private boolean handleExternal(String url) {
        if (url == null) return false;
        if (url.startsWith("http://") || url.startsWith("https://")
                || url.startsWith("file://") || url.startsWith("about:")) {
            return false;
        }
        try {
            startActivity(new android.content.Intent(android.content.Intent.ACTION_VIEW, Uri.parse(url)));
            return true;
        } catch (Exception e) {
            return true;
        }
    }

    private void load(String url) {
        if (url == null || url.isEmpty()) return;
        currentUrl = url.endsWith("/") ? url.substring(0, url.length() - 1) : url;
        hideStatus();
        web.loadUrl(url);
    }

    private void showStatus(String msg) {
        statusText.setText(msg);
        statusText.setVisibility(View.VISIBLE);
    }

    private void hideStatus() {
        statusText.setVisibility(View.GONE);
    }

    @Override
    public void onProgress(final String message, final int percent) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                showStatus(message + (percent > 0 ? " (" + percent + "%)" : ""));
            }
        });
    }

    @Override
    public void onReady(final String url) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                load(url);
            }
        });
    }

    @Override
    public void onError(final String message) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                showStatus("启动失败\n" + message + "\n\n点击屏幕重试");
                statusText.setOnClickListener(new View.OnClickListener() {
                    @Override
                    public void onClick(View v) {
                        showStatus("正在重试…");
                        localServer.start(localPort, effectivePassword, lanMode);
                    }
                });
            }
        });
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK) {
            if (customView != null) {
                WebChromeClient chrome = web.getWebChromeClient();
                if (chrome != null) chrome.onHideCustomView();
                return true;
            }
            // 优先交给前端统一返回（关浮层 / router.back），避免与 WebView.goBack 双触发或滑出空白页
            if (web != null) {
                web.evaluateJavascript(
                        "(function(){try{return !!(window.__ltvConsumeBack&&window.__ltvConsumeBack());}catch(e){return false;}})()",
                        new android.webkit.ValueCallback<String>() {
                            @Override
                            public void onReceiveValue(String value) {
                                if ("true".equals(value)) return;
                                runOnUiThread(new Runnable() {
                                    @Override
                                    public void run() {
                                        // 前端未消费：勿盲目 goBack（SPA 根上可能仍 canGoBack 到 about:blank）
                                        moveTaskToBack(true);
                                    }
                                });
                            }
                        });
                return true;
            }
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    protected void onPause() {
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        super.onPause();
        if (web != null) web.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (web != null) web.onResume();
    }

    @Override
    protected void onDestroy() {
        try {
            if (localServer != null) localServer.stop();
        } catch (Exception ignored) {
        }
        if (web != null) {
            root.removeView(web);
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    private String readAsset(String name) {
        try {
            InputStream in = getAssets().open(name);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            in.close();
            return out.toString("UTF-8");
        } catch (Exception e) {
            return "";
        }
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }
}
