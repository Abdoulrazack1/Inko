package android.content;
public class Context {
    public static final String NSD_SERVICE = "servicediscovery";
    public static final String NOTIFICATION_SERVICE = "notification";
    public static final String CONNECTIVITY_SERVICE = "connectivity";
    public static final String UI_MODE_SERVICE = "uimode";
    public static final String AUDIO_SERVICE = "audio";
    public static final String POWER_SERVICE = "power";
    public static final String KEYGUARD_SERVICE = "keyguard";
    public static final String BIOMETRIC_SERVICE = "biometric";
    public static final int MODE_PRIVATE = 0;
    public void startActivity(Intent intent) throws ActivityNotFoundException {}
    public ComponentName startForegroundService(Intent service) { return null; }
    public Intent registerReceiver(BroadcastReceiver receiver, IntentFilter filter) { return null; }
    public void unregisterReceiver(BroadcastReceiver receiver) {}
    public Object getSystemService(String name) { return null; }
    public SharedPreferences getSharedPreferences(String name, int mode) { return null; }
    public java.io.File getCacheDir() { return null; }
    public java.io.File getFilesDir() { return null; }
    public ContentResolver getContentResolver() { return null; }
    public Context getApplicationContext() { return this; }
    public final String getString(int resId, Object... args) { return null; }
    public Context createConfigurationContext(android.content.res.Configuration c) { return this; }
    public java.util.concurrent.Executor getMainExecutor() { return null; }
    public android.content.pm.PackageManager getPackageManager() { return null; }
    public android.content.pm.ApplicationInfo getApplicationInfo() { return null; }
    public android.content.res.AssetManager getAssets() { return null; }
    public String getPackageName() { return null; }
    public final String getString(int resId) { return null; }
    public final int getColor(int id) { return 0; }
    public android.content.res.Resources getResources() { return null; }
}
