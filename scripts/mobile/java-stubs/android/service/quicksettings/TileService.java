package android.service.quicksettings;
// API 24. startActivityAndCollapse(PendingIntent) : API 34 ; la forme Intent est dépréciée depuis.
public class TileService extends android.app.Service {
    @Override public android.os.IBinder onBind(android.content.Intent intent) { return null; }
    public static final String ACTION_QS_TILE = "android.service.quicksettings.action.QS_TILE";
    public void onStartListening() {}
    public void onStopListening() {}
    public void onClick() {}
    public void onTileAdded() {}
    public void onTileRemoved() {}
    public final Tile getQsTile() { return null; }
    @Deprecated public final void startActivityAndCollapse(android.content.Intent intent) {}
    public final void startActivityAndCollapse(android.app.PendingIntent pendingIntent) {}
}
