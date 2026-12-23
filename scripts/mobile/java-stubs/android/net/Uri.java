package android.net;
public abstract class Uri {
    public static Uri fromFile(java.io.File f) { return null; }
    public abstract String getScheme();
    public abstract String getHost();
}
