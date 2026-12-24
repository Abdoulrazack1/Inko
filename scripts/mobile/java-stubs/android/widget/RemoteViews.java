package android.widget;
import android.app.PendingIntent;
import android.graphics.Bitmap;
public class RemoteViews {
    public RemoteViews(String packageName, int layoutId) {}
    public RemoteViews(RemoteViews landscape, RemoteViews portrait) {}
    public void setTextColor(int viewId, int color) {}
    public void setTextViewTextSize(int viewId, int units, float size) {}
    public void setViewPadding(int viewId, int left, int top, int right, int bottom) {}
    public void setTextViewText(int viewId, CharSequence text) {}
    public void setViewVisibility(int viewId, int visibility) {}
    public void setOnClickPendingIntent(int viewId, PendingIntent pendingIntent) {}
    public void setImageViewResource(int viewId, int srcId) {}
    public void setImageViewBitmap(int viewId, Bitmap bitmap) {}
    public void setInt(int viewId, String methodName, int value) {}
    public void addView(int viewId, RemoteViews nestedView) {}
    public void removeAllViews(int viewId) {}
}
