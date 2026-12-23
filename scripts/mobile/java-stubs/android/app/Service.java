package android.app;
import android.content.Intent;
// Signature réelle : public abstract class Service extends ContextWrapper (ContextWrapper extends Context).
public abstract class Service extends android.content.Context {
    public static final int START_NOT_STICKY = 2, STOP_FOREGROUND_REMOVE = 1;
    public void onCreate() {}
    public int onStartCommand(Intent intent, int flags, int startId) { return 0; }
    public void onDestroy() {}
    public abstract android.os.IBinder onBind(Intent intent);
    public void onTaskRemoved(Intent rootIntent) {}
    public final void stopSelf() {}
    public final void startForeground(int id, Notification notification) {}
    public final void startForeground(int id, Notification notification, int foregroundServiceType) {}
    public final void stopForeground(int notificationBehavior) {}
}
