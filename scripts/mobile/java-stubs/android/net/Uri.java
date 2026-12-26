package android.net;
public abstract class Uri implements android.os.Parcelable {
    public abstract String getLastPathSegment();
    public static Uri fromFile(java.io.File f) { return null; }
    public static Uri parse(String s) { return null; }
    public abstract String getAuthority();
    public abstract String getPath();
    public abstract String getScheme();
    public abstract String getHost();
}
