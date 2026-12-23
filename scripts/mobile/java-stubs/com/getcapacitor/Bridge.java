package com.getcapacitor;
import android.content.Intent;
import android.webkit.WebView;
public class Bridge {
    public WebView getWebView() { return null; }
    public void setWebViewClient(BridgeWebViewClient client) {}
    public void reload() {}
    public void onNewIntent(Intent intent) {}
}
