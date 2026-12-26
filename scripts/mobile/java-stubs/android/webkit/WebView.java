package android.webkit;
public class WebView {
    public WebView(android.content.Context context) {}
    public void setWebViewClient(WebViewClient client) {}
    public void addJavascriptInterface(Object object, String name) {}
    public void removeJavascriptInterface(String name) {}
    public void loadDataWithBaseURL(String baseUrl, String data, String mimeType, String encoding, String historyUrl) {}
    public static final int RENDERER_PRIORITY_IMPORTANT = 2;
    public void setRendererPriorityPolicy(int priority, boolean waivedWhenNotVisible) {}
    public void onResume() {}
    public void resumeTimers() {}
    public void stopLoading() {}
    public void destroy() {}
    public WebSettings getSettings() { return null; }
    public boolean post(Runnable r) { return true; }
    public void setBackgroundColor(int color) {}
    public void evaluateJavascript(String script, ValueCallback<String> cb) {}
    public static void setWebContentsDebuggingEnabled(boolean enabled) {}
}
