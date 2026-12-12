package android.webkit;
import android.net.Uri;
public interface WebResourceRequest {
    Uri getUrl();
    String getMethod();
    boolean isForMainFrame();
}
