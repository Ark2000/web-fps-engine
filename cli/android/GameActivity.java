package dev.wfe;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.*;
import android.webkit.*;
import android.widget.Toast;
import java.io.*;

public final class GameActivity extends Activity {
    private static final String PAGE = "https://appassets.androidplatform.net/index.html";
    private WebView game;
    private ValueCallback<Uri[]> picker;
    private String save;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        Display display = getWindowManager().getDefaultDisplay();
        Display.Mode current = display.getMode();
        Display.Mode best = current;
        for (Display.Mode mode : display.getSupportedModes()) {
            if (mode.getPhysicalWidth() == current.getPhysicalWidth()
                && mode.getPhysicalHeight() == current.getPhysicalHeight()
                && mode.getRefreshRate() > best.getRefreshRate()) best = mode;
        }
        WindowManager.LayoutParams attrs = getWindow().getAttributes();
        attrs.preferredDisplayModeId = best.getModeId();
        getWindow().setAttributes(attrs);
        game = new WebView(this);
        game.setBackgroundColor(0xff080e12);
        WebSettings settings = game.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        game.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !isGame(request.getUrl());
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (isGame(request.getUrl())) {
                    try {
                        return new WebResourceResponse("text/html", "UTF-8", getAssets().open("index.html"));
                    } catch (IOException e) {
                        throw new IllegalStateException(e);
                    }
                }
                return new WebResourceResponse("text/plain", "UTF-8", null);
            }
            @Override public void onPageFinished(WebView view, String url) {
                // Detached download anchors (including exported JSON saves) bypass document click handlers.
                view.evaluateJavascript("(function(){if(window.wfeDownloads)return;window.wfeDownloads=true;" +
                    "const a=HTMLAnchorElement.prototype,click=a.click;a.click=function(){" +
                    "if(!this.download||!this.href.startsWith('blob:')||!this.download.endsWith('.json'))return click.call(this);" +
                    "fetch(this.href).then(r=>r.text()).then(t=>prompt('wfe-save:'+this.download,t))}})()", null);
            }
        });
        game.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (picker != null) picker.onReceiveValue(null);
                picker = callback;
                startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), 1);
                return true;
            }
            @Override public boolean onJsPrompt(WebView view, String url, String message, String data, JsPromptResult result) {
                if (!isGame(Uri.parse(url)) || !message.startsWith("wfe-save:")) return false;
                result.confirm("");
                save = data;
                startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).setType("application/json")
                    .addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_TITLE, message.substring(9)), 2);
                return true;
            }
        });
        setContentView(game);
        game.loadUrl(PAGE);
    }

    private static boolean isGame(Uri url) {
        return PAGE.equals(url.buildUpon().clearQuery().fragment(null).build().toString());
    }

    @Override protected void onActivityResult(int request, int code, Intent data) {
        super.onActivityResult(request, code, data);
        if (request == 1 && picker != null) {
            picker.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(code, data));
            picker = null;
        }
        if (request == 2 && save != null) {
            if (code == RESULT_OK && data != null && data.getData() != null) {
                try (OutputStream out = getContentResolver().openOutputStream(data.getData(), "wt")) {
                    if (out == null) throw new IOException();
                    out.write(save.getBytes("UTF-8"));
                } catch (IOException | SecurityException e) {
                    Toast.makeText(this, "Save failed", Toast.LENGTH_LONG).show();
                }
            }
            save = null;
        }
    }

    @Override public void onWindowFocusChanged(boolean focus) {
        super.onWindowFocusChanged(focus);
        if (focus) getWindow().getDecorView().setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_LAYOUT_STABLE |
            View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN |
            View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_FULLSCREEN);
    }
    @Override public void onPause() { game.onPause(); super.onPause(); }
    @Override public void onResume() { super.onResume(); game.onResume(); }
    @Override public void onDestroy() {
        if (picker != null) picker.onReceiveValue(null);
        ((ViewGroup)game.getParent()).removeView(game);
        game.destroy();
        super.onDestroy();
    }
}
