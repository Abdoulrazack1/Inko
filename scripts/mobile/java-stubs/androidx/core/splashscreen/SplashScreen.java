package androidx.core.splashscreen;
public final class SplashScreen {
    public static SplashScreen installSplashScreen(android.app.Activity activity) { return null; }
    public void setKeepOnScreenCondition(KeepOnScreenCondition condition) {}
    public interface KeepOnScreenCondition { boolean shouldKeepOnScreen(); }
}
