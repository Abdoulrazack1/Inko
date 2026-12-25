package okhttp3;

public abstract class ResponseBody implements java.io.Closeable {
    public final java.io.InputStream byteStream() { return null; }
    @Override public void close() { }
}
