package android.appwidget;
import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.Context;
import android.os.Bundle;
import android.widget.RemoteViews;
public class AppWidgetManager {
    public static final String OPTION_APPWIDGET_MIN_WIDTH = "appWidgetMinWidth";
    public static final String OPTION_APPWIDGET_MAX_HEIGHT = "appWidgetMaxHeight";
    public static final String OPTION_APPWIDGET_MAX_WIDTH = "appWidgetMaxWidth";
    public static final String OPTION_APPWIDGET_MIN_HEIGHT = "appWidgetMinHeight";
    public static AppWidgetManager getInstance(Context context) { return null; }
    public int[] getAppWidgetIds(ComponentName provider) { return null; }
    public Bundle getAppWidgetOptions(int appWidgetId) { return null; }
    public void updateAppWidget(int appWidgetId, RemoteViews views) {}
    public void updateAppWidget(int[] appWidgetIds, RemoteViews views) {}
    public boolean isRequestPinAppWidgetSupported() { return false; }
    public boolean requestPinAppWidget(ComponentName provider, Bundle extras, PendingIntent successCallback) { return false; }
}
