package com.getcapacitor;
import android.content.Context;
public class Plugin {
    public Context getContext() { return null; }
    public androidx.appcompat.app.AppCompatActivity getActivity() { return null; }
    public Bridge getBridge() { return null; }
    public void load() {}
    public void startActivityForResult(PluginCall call, android.content.Intent intent, String callbackName) {}
    protected void handleOnPause() {}
    protected void handleOnResume() {}
    protected void handleOnDestroy() {}
    protected void notifyListeners(String eventName, JSObject data) {}
}
