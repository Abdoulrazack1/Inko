package com.getcapacitor;
import android.content.Context;
public class Plugin {
    public Context getContext() { return null; }
    public androidx.appcompat.app.AppCompatActivity getActivity() { return null; }
    public Bridge getBridge() { return null; }
    public void load() {}
    protected void handleOnPause() {}
    protected void handleOnResume() {}
    protected void handleOnDestroy() {}
    protected void notifyListeners(String eventName, JSObject data) {}
}
