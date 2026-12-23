package android.os;
public final class PowerManager {
    public static final int PARTIAL_WAKE_LOCK = 1;
    public WakeLock newWakeLock(int levelAndFlags, String tag) { return null; }
    public final class WakeLock {
        public void setReferenceCounted(boolean value) {}
        public void acquire(long timeout) {}
        public boolean isHeld() { return false; }
        public void release() {}
    }
}
