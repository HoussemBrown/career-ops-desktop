package com.jobsearch.dashboard;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Insets;
import android.os.Build;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.widget.FrameLayout;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.text.InputType;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.Toast;

/**
 * A thin shell around the Job Search dashboard running on your PC.
 * It holds no data: it opens the PC's private Tailscale address and shows the same app as the browser would.
 */
public class MainActivity extends Activity {
    static final String DEFAULT_URL = "__DEFAULT_URL__";
    WebView web;
    FrameLayout root;
    SharedPreferences prefs;
    boolean offline = false;

    void applyBars(String hex, boolean darkTheme) {
        try {
            int c = Color.parseColor(hex);
            root.setBackgroundColor(c);
            getWindow().setStatusBarColor(c); getWindow().setNavigationBarColor(c);
            View d = getWindow().getDecorView(); int f = d.getSystemUiVisibility();
            int light = 0x2000 | 0x10; // LIGHT_STATUS_BAR | LIGHT_NAVIGATION_BAR
            d.setSystemUiVisibility(darkTheme ? (f & ~light) : (f | light));
        } catch (Exception e) { /* keep the previous colours */ }
    }

    String base() { return prefs.getString("url", DEFAULT_URL); }

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        prefs = getSharedPreferences("app", MODE_PRIVATE);
        if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#0f1318"));
        root = new FrameLayout(this);
        root.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override public WindowInsets onApplyWindowInsets(View v, WindowInsets in) {
                int l, t, r, b;
                if (Build.VERSION.SDK_INT >= 30) {
                    Insets bars = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout()); Insets ime = in.getInsets(WindowInsets.Type.ime());
                    l = bars.left; t = bars.top; r = bars.right; b = Math.max(bars.bottom, ime.bottom);
                    v.setPadding(l, t, r, b); return WindowInsets.CONSUMED;
                }
                l = in.getSystemWindowInsetLeft(); t = in.getSystemWindowInsetTop(); r = in.getSystemWindowInsetRight(); b = in.getSystemWindowInsetBottom();
                v.setPadding(l, t, r, b); return in.consumeSystemWindowInsets();
            }
        });
        setContentView(root);
        applyBars("#171d25", true);
        web.addJavascriptInterface(new Object() {
            @JavascriptInterface public void setTheme(final String panel, final boolean dark) { runOnUiThread(new Runnable() { public void run() { applyBars(panel, dark); } }); }
        }, "JobSearchApp");

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setJavaScriptCanOpenWindowsAutomatically(true);
        s.setSupportMultipleWindows(false);
        s.setUserAgentString(s.getUserAgentString() + " JobSearchApp/1.0");
        CookieManager.getInstance().setAcceptCookie(true);

        web.setWebChromeClient(new WebChromeClient()); // shows the page's confirm() and alert() dialogs
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if ("jobsearch".equals(u.getScheme())) { action(u.getHost()); return true; }
                Uri home = Uri.parse(base());
                if (u.getHost() != null && u.getHost().equals(home.getHost())) return false; // stay in the app
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception e) { toast("No app can open this link"); }
                return true; // job postings, Behance etc. open in the browser
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) showOffline(String.valueOf(e.getDescription()));
            }
        });
        web.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(String url, String ua, String cd, String mime, long len) { download(url, cd, mime); }
        });
        if (saved != null) web.restoreState(saved); else web.loadUrl(base());
    }

    void download(String url, String cd, String mime) {
        try {
            String name = URLUtil.guessFileName(url, cd, mime);
            String p = Uri.parse(url).getQueryParameter("p");
            if ((cd == null || !cd.contains("filename")) && p != null && p.contains("/")) name = p.substring(p.lastIndexOf('/') + 1);
            DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
            String cookies = CookieManager.getInstance().getCookie(url);
            if (cookies != null) req.addRequestHeader("Cookie", cookies);
            req.setMimeType(mime);
            req.setTitle(name);
            req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, "JobSearch/" + name);
            ((DownloadManager) getSystemService(DOWNLOAD_SERVICE)).enqueue(req);
            toast("Saving " + name + ". Tap the notification to open it.");
        } catch (Exception e) { toast("Could not save the file: " + e.getMessage()); }
    }

    void action(String what) {
        if ("retry".equals(what)) { offline = false; web.loadUrl(base()); }
        else if ("tailscale".equals(what)) {
            Intent i = getPackageManager().getLaunchIntentForPackage("com.tailscale.ipn");
            if (i != null) startActivity(i); else toast("Tailscale is not installed on this phone");
        } else if ("address".equals(what)) {
            final EditText input = new EditText(this);
            input.setInputType(InputType.TYPE_TEXT_VARIATION_URI);
            input.setText(base());
            new AlertDialog.Builder(this).setTitle("Address of your PC").setView(input)
                .setPositiveButton("Save", new DialogInterface.OnClickListener() {
                    public void onClick(DialogInterface d, int w) {
                        String v = input.getText().toString().trim();
                        if (!v.startsWith("https://")) { toast("The address must start with https://"); return; }
                        prefs.edit().putString("url", v).apply(); offline = false; web.loadUrl(v);
                    }
                })
                .setNeutralButton("Reset", new DialogInterface.OnClickListener() {
                    public void onClick(DialogInterface d, int w) { prefs.edit().remove("url").apply(); offline = false; web.loadUrl(base()); }
                })
                .setNegativeButton("Cancel", null).show();
        }
    }

    void showOffline(String why) {
        offline = true;
        String html = "<html><head><meta name='viewport' content='width=device-width,initial-scale=1'><style>"
            + "body{background:#0f1318;color:#e9eef5;font-family:sans-serif;padding:26px;font-size:16px;line-height:1.5}h2{margin:10px 0 6px}"
            + "p,li{color:#9aa7b8}a{display:block;text-align:center;background:#4da3ff;color:#04101d;padding:15px;border-radius:12px;font-weight:700;text-decoration:none;margin:12px 0}"
            + "a.s{background:#1d2530;color:#e9eef5;border:1px solid #3a4658}.d{font-size:12px;color:#6b7788;word-break:break-all}</style></head><body>"
            + "<h2>Can't reach your PC</h2><p>Check that:</p><ul><li>Tailscale is <b>connected</b> on this phone</li>"
            + "<li>your PC is on and the <b>Job Search</b> app is open on it</li></ul>"
            + "<a href='jobsearch://retry'>Try again</a><a class='s' href='jobsearch://tailscale'>Open Tailscale</a>"
            + "<a class='s' href='jobsearch://address'>Change the PC address</a>"
            + "<p class='d'>" + esc(base()) + "<br>" + esc(why) + "</p></body></html>";
        web.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
    }

    static String esc(String s) { return s == null ? "" : s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;"); }
    void toast(String m) { Toast.makeText(this, m, Toast.LENGTH_LONG).show(); }

    @Override
    public void onBackPressed() {
        if (offline) { moveTaskToBack(true); return; }
        String url = web.getUrl();
        String path = url == null ? "/" : Uri.parse(url).getPath();
        if (path != null && !path.equals("/") && !path.isEmpty() && web.canGoBack()) { web.goBack(); return; } // e.g. a report opened full screen
        // close the open job page / panel inside the app, otherwise send the app to the background
        web.evaluateJavascript("(function(){var o=document.querySelector('#modal.open,#activity.open,#ws.open,#job.open');"
            + "if(o){document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));return 1}return 0})()",
            new ValueCallback<String>() { public void onReceiveValue(String v) { if (!"1".equals(v)) moveTaskToBack(true); } });
    }

    @Override protected void onPause() { super.onPause(); CookieManager.getInstance().flush(); }
    @Override protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); web.saveState(out); }
}
