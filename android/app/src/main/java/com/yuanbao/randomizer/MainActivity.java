package com.yuanbao.randomizer;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.provider.MediaStore;
import android.text.InputType;
import android.util.Log;
import android.view.View;
import android.view.Window;
import android.view.WindowInsetsController;
import android.view.inputmethod.InputMethodManager;
import android.webkit.JavascriptInterface;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.Toast;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.webkit.WebViewAssetLoader;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.Locale;

/**
 * 随机器专业版 · 安卓外壳。
 *
 * 责任边界：原生只做「承载 + 系统能力」，不画任何界面控件。
 *   - WebViewAssetLoader 把 web/ 映射成 https://appassets.androidplatform.net/assets/，
 *     全程由 shouldInterceptRequest 本地应答，不申请 INTERNET 权限、不发网络请求；
 *     虚拟 https 源让 localStorage、Clipboard、crypto.getRandomValues 都能正常工作。
 *   - JavaScript 接口只暴露三件事：短振、导出文件、同步主题。
 *   - window.prompt 在 WebView 里默认被吞掉，这里补一个真正的输入框，
 *     否则「新建清单 / 改名」会变成死控件。
 *   - 返回键顺序：先关浮层 → 再回生成页 → 最后退出，不让用户一步丢掉上下文。
 *
 * Android 15（API 35）起 targetSdk 35 强制边到边：内容会画到状态栏与导航栏后面。
 * 这里主动适配而不是退出：setDecorFitsSystemWindows(false) + 透明系统栏，
 * 再由 OnApplyWindowInsetsListener 把实时的 systemBars / displayCutout / ime
 * 换算成 CSS px 注入 Web 层（--safe-* / --ime-bottom），由 CSS 消费。
 * 不使用 windowOptOutEdgeToEdgeEnforcement：那是过渡标志，且对 targetSdk 35+
 * 的新应用早已不可用。
 */
public class MainActivity extends Activity {

    private static final String TAG = "RandomizerPro";
    private static final String HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + HOST + "/assets/index.html";

    private WebView web;
    private WebViewAssetLoader assetLoader;
    private String theme = "light";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        theme = resolveInitialTheme();
        // 全版本一致启用边到边；不依赖系统自动避让，避让交给下面的 insets 监听。
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        applySystemBars(theme, null);

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("dark".equals(theme) ? "#121212" : "#F7F8FA"));
        setContentView(web);
        setupWindowInsets(web);

        assetLoader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);          // 审计记录、清单、设置都靠它留在本机
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setAllowFileAccessFromFileURLs(false);
        s.setAllowUniversalAccessFromFileURLs(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setUseWideViewPort(false);
        s.setLoadWithOverviewMode(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        // 不锁 textZoom：保留用户的系统字号设置，前端布局已按不裁切、不重叠验证。

        web.addJavascriptInterface(new Bridge(), "AndroidBridge");
        web.setWebViewClient(new LocalClient());
        web.setWebChromeClient(new Chrome());
        web.loadUrl(START_URL);
    }

    /* ---------------- 系统栏：跟 Web 的浅/深主题走同一套表面色 ---------------- */

    private String resolveInitialTheme() {
        // 首启固定浅色：与 Web 层 DEFAULT_SETTINGS.theme='light' 对齐，
        // 避免第一帧跟随系统深色、随后被 Web 设置改回浅色造成的闪白/闪黑。
        // 用户在设置里切到深色或「跟随系统」后，由 onThemeChanged 实时覆盖。
        return "light";
    }

    private void applySystemBars(String t, String surfaceHex) {
        theme = t;
        boolean dark = "dark".equals(t);

        Window w = getWindow();
        // 边到边：系统栏透明，颜色由 Web 层的 topbar / tabbar 一直画到栏后。
        // surfaceHex 保留在接口里供未来对比亮度，当前不由它着色。
        w.setStatusBarColor(Color.TRANSPARENT);
        w.setNavigationBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            w.setNavigationBarContrastEnforced(false);
        }

        boolean lightIcons = !dark;   // 浅色主题用深色图标，深色主题用浅色图标
        View decor = w.getDecorView();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsetsController c = decor.getWindowInsetsController();
            if (c != null) {
                int flags = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                c.setSystemBarsAppearance(lightIcons ? flags : 0, flags);
            }
        } else {
            int flags = decor.getSystemUiVisibility();
            int lightFlags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                lightFlags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            }
            decor.setSystemUiVisibility(lightIcons ? (flags | lightFlags) : (flags & ~lightFlags));
        }
    }

    /* ---------------- Android 15+ 边到边：实时消费 WindowInsets ----------------
     *
     * 三条纪律：
     *   1. 不缓存值：每次分发都重新取 insets（导航模式切换、键盘弹收都会变）。
     *   2. 不硬编码栏高：全部从 WindowInsets 取，px → dp 换算后写成 CSS px。
     *      WebView 在 width=device-width 下 1 CSS px = 1 dp，所以必须除 density。
     *   3. 分开取类型：systemBars|displayCutout 给四边安全区，ime 单独给键盘高度；
     *      两者不叠加，键盘出现时由 Web 层隐藏底部导航并给滚动区让位。
     */
    private void setupWindowInsets(View root) {
        ViewCompat.setOnApplyWindowInsetsListener(root, (v, windowInsets) -> {
            Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars()
                            | WindowInsetsCompat.Type.displayCutout());
            int imePx = windowInsets.getInsets(WindowInsetsCompat.Type.ime()).bottom;

            final float density = getResources().getDisplayMetrics().density;
            injectSafeArea(
                    bars.top / density, bars.right / density,
                    bars.bottom / density, bars.left / density,
                    imePx / density);
            // WebView 没有需要 insets 的原生子视图，消费掉避免重复分发。
            return WindowInsetsCompat.CONSUMED;
        });
        ViewCompat.requestApplyInsets(root);
    }

    /** 把本次分发的值直接写进 document 的自定义属性；不做持久化、不做缓存。 */
    private void injectSafeArea(float top, float right, float bottom, float left, float ime) {
        if (web == null) return;
        String js = "(function(){var d=document.documentElement;if(!d)return;" +
                "d.style.setProperty('--safe-top','" + cssPx(top) + "');" +
                "d.style.setProperty('--safe-right','" + cssPx(right) + "');" +
                "d.style.setProperty('--safe-bottom','" + cssPx(bottom) + "');" +
                "d.style.setProperty('--safe-left','" + cssPx(left) + "');" +
                "d.style.setProperty('--ime-bottom','" + cssPx(ime) + "');" +
                "d.setAttribute('data-ime-open','" + (ime > 0 ? "true" : "false") + "');" +
                "})()";
        web.evaluateJavascript(js + ";document.dispatchEvent(new Event('insetsapplied'))", null);
    }

    private static String cssPx(float dp) {
        return String.format(Locale.US, "%.1fpx", Math.max(0f, dp));
    }

    /* ---------------- JavaScript 桥：最小权限，三个方法 ---------------- */

    private final class Bridge {

        @JavascriptInterface
        public void vibrate(long ms) {
            long duration = Math.max(1, Math.min(60, ms));
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    VibratorManager vm = (VibratorManager) getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                    if (vm != null) {
                        vm.getDefaultVibrator().vibrate(
                                VibrationEffect.createOneShot(duration, VibrationEffect.DEFAULT_AMPLITUDE));
                    }
                } else {
                    Vibrator v = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
                    if (v != null) v.vibrate(duration);
                }
            } catch (Exception e) {
                Log.w(TAG, "触感不可用", e);
            }
        }

        @JavascriptInterface
        public void saveFile(String name, String text) {
            final String safe = sanitize(name);
            final boolean ok = writeDownload(safe, text == null ? "" : text);
            runOnUiThread(() -> Toast.makeText(MainActivity.this,
                    ok ? "已保存到下载目录：" + safe : "保存失败，可回到界面长按复制",
                    Toast.LENGTH_LONG).show());
        }

        @JavascriptInterface
        public void onThemeChanged(String t, String surfaceHex) {
            runOnUiThread(() -> applySystemBars("dark".equals(t) ? "dark" : "light", surfaceHex));
        }
    }

    private static String sanitize(String n) {
        String s = (n == null || n.trim().isEmpty()) ? "随机器_导出.txt" : n.trim();
        return s.replaceAll("[/\\\\:*?\"<>|]", "_");
    }

    private boolean writeDownload(String name, String text) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues cv = new ContentValues();
                cv.put(MediaStore.Downloads.DISPLAY_NAME, name);
                cv.put(MediaStore.Downloads.MIME_TYPE, guessMime(name));
                cv.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/随机器");
                cv.put(MediaStore.Downloads.IS_PENDING, 1);
                Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                if (uri == null) return false;
                OutputStream os = getContentResolver().openOutputStream(uri);
                if (os == null) return false;
                os.write(text.getBytes("UTF-8"));
                os.flush();
                os.close();
                cv.clear();
                cv.put(MediaStore.Downloads.IS_PENDING, 0);
                getContentResolver().update(uri, cv, null, null);
                return true;
            } else {
                File dir = new File(Environment.getExternalStoragePublicDirectory(
                        Environment.DIRECTORY_DOWNLOADS), "随机器");
                if (!dir.exists() && !dir.mkdirs()) return false;
                FileOutputStream os = new FileOutputStream(new File(dir, name));
                os.write(text.getBytes("UTF-8"));
                os.flush();
                os.close();
                return true;
            }
        } catch (Exception e) {
            Log.w(TAG, "导出失败", e);
            return false;
        }
    }

    private static String guessMime(String name) {
        if (name.endsWith(".json")) return "application/json";
        if (name.endsWith(".csv")) return "text/csv";
        return "text/plain";
    }

    /* ---------------- WebView 客户端：只认本地虚拟域 ---------------- */

    private final class LocalClient extends WebViewClient {

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            return assetLoader.shouldInterceptRequest(request.getUrl());
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri u = request.getUrl();
            if (HOST.equals(u.getHost())) return false;   // 交给 shouldInterceptRequest 本地应答
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, u));
            } catch (Exception ignored) {
                // 离线应用不依赖外链，打不开就安静地拦住
            }
            return true;
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            // 页面 JS 已就绪，重新分发一次：不缓存任何值，拿的就是当前真实 insets。
            if (HOST.equals(Uri.parse(url).getHost())) ViewCompat.requestApplyInsets(view);
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) {
                Toast.makeText(MainActivity.this, "界面资源没能加载，请重新安装应用", Toast.LENGTH_LONG).show();
            }
        }
    }

    /* ---------------- 补齐 WebView 默认吞掉的对话框 ---------------- */

    private final class Chrome extends WebChromeClient {

        @Override
        public boolean onJsPrompt(WebView view, String url, String message, String defaultValue,
                                  final JsPromptResult result) {
            final EditText input = new EditText(MainActivity.this);
            input.setInputType(InputType.TYPE_CLASS_TEXT);
            input.setSingleLine(true);
            input.setText(defaultValue == null ? "" : defaultValue);
            input.setSelection(input.getText().length());
            int pad = (int) (20 * getResources().getDisplayMetrics().density);
            input.setPadding(pad, pad / 2, pad, pad / 2);

            AlertDialog dialog = new AlertDialog.Builder(MainActivity.this, dialogTheme())
                    .setTitle(message == null || message.isEmpty() ? "输入" : message)
                    .setView(input)
                    .setPositiveButton("确定", (d, w) -> result.confirm(input.getText().toString()))
                    .setNegativeButton("取消", (d, w) -> result.cancel())
                    .setOnCancelListener(d -> result.cancel())
                    .create();
            dialog.show();
            input.post(() -> {
                input.requestFocus();
                InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
                if (imm != null) imm.showSoftInput(input, InputMethodManager.SHOW_IMPLICIT);
            });
            return true;
        }

        @Override
        public boolean onJsAlert(WebView view, String url, String message, final JsResult result) {
            new AlertDialog.Builder(MainActivity.this, dialogTheme())
                    .setMessage(message)
                    .setPositiveButton("知道了", (d, w) -> result.confirm())
                    .setOnCancelListener(d -> result.cancel())
                    .create()
                    .show();
            return true;
        }
    }

    private int dialogTheme() {
        return "dark".equals(theme)
                ? android.R.style.Theme_Material_Dialog_Alert
                : android.R.style.Theme_Material_Light_Dialog_Alert;
    }

    /* ---------------- 返回键：一次只退一层 ---------------- */

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (web == null) {
            super.onBackPressed();
            return;
        }
        web.evaluateJavascript(
                "(function(){try{" +
                "if(window.RND&&RND.UI&&RND.UI.Sheet.isOpen){RND.UI.Sheet.close();return 'sheet';}" +
                "if(window.RND&&RND.App&&RND.App.currentTab&&RND.App.currentTab()!=='generate')" +
                "{RND.App.switchTab('generate');return 'tab';}" +
                "return 'finish';}catch(e){return 'finish';}})()",
                value -> {
                    if (value == null || value.contains("finish")) finish();
                });
    }

    @Override
    protected void onPause() {
        if (web != null) web.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) {
            web.onResume();
            ViewCompat.requestApplyInsets(web);
        }
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.removeAllViews();
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
