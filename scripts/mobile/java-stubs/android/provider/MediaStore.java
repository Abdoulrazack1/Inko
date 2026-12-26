package android.provider;
import android.net.Uri;
public final class MediaStore {
    public interface MediaColumns {
        String DISPLAY_NAME = "_display_name", MIME_TYPE = "mime_type", RELATIVE_PATH = "relative_path", IS_PENDING = "is_pending";
    }
    public static final class Downloads { public static final Uri EXTERNAL_CONTENT_URI = null; }
    public static final class Images { public static final class Media { public static final Uri EXTERNAL_CONTENT_URI = null; } }
}
