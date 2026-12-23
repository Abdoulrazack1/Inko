package android.widget;
import android.app.PendingIntent;
import android.graphics.Bitmap;
public class RemoteViews {
    public RemoteViews(String packageName, int layoutId) {}
    public void setTextViewText(int viewId, CharSequence text) {}
    public void setViewVisibility(int viewId, int visibility) {}
    public void setOnClickPendingIntent(int viewId, PendingIntent pendingIntent) {}
    public void setImageViewResource(int viewId, int srcId) {}
    public void setImageViewBitmap(int viewId, Bitmap bitmap) {}
    public void setInt(int viewId, String methodName, int value) {}
    public void addView(int viewId, RemoteViews nestedView) {}
    public void removeAllViews(int viewId) {}
}
