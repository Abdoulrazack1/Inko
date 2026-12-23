package android.app;
import android.content.Context;
import android.content.Intent;
public class PendingIntent {
    public static final int FLAG_UPDATE_CURRENT = 134217728, FLAG_IMMUTABLE = 67108864;
    public static PendingIntent getActivity(Context ctx, int requestCode, Intent intent, int flags) { return null; }
    public static PendingIntent getService(Context ctx, int requestCode, Intent intent, int flags) { return null; }
    public static PendingIntent getBroadcast(Context ctx, int requestCode, Intent intent, int flags) { return null; }
}
