package android.app;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
public class Activity extends Context {
    public static final int RESULT_OK = -1;
    protected void onCreate(Bundle savedInstanceState) {}
    protected void onNewIntent(Intent intent) {}
    public boolean dispatchKeyEvent(android.view.KeyEvent event) { return false; }
    public Intent getIntent() { return null; }
    public android.view.Window getWindow() { return null; }
    public void setRecentsScreenshotEnabled(boolean enabled) {}
    public final void runOnUiThread(Runnable action) {}
    public final android.window.SplashScreen getSplashScreen() { return null; }
}
