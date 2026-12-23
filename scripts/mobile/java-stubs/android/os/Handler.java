package android.os;
public class Handler {
    public Handler(Looper l) {}
    public final boolean post(Runnable r) { return true; }
    public final void removeCallbacks(Runnable r) {}
    public final void removeCallbacksAndMessages(Object token) {}
    public boolean postDelayed(Runnable r, long delayMillis) { return true; }
}
