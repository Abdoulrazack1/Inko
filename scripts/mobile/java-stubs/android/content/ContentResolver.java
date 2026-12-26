package android.content;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import java.io.FileNotFoundException;
import java.io.OutputStream;
public abstract class ContentResolver {
    public static final String SCHEME_CONTENT = "content";
    public final java.io.InputStream openInputStream(Uri uri) throws FileNotFoundException { return null; }
    public final String getType(Uri uri) { return null; }
    public void takePersistableUriPermission(Uri uri, int modeFlags) {}
    public final Uri insert(Uri url, ContentValues values) { return null; }
    public final int update(Uri uri, ContentValues values, String where, String[] selectionArgs) { return 0; }
    public final int delete(Uri url, String where, String[] selectionArgs) { return 0; }
    public final Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs, String sortOrder) { return null; }
    public final OutputStream openOutputStream(Uri uri, String mode) throws FileNotFoundException { return null; }
    public final ParcelFileDescriptor openFileDescriptor(Uri uri, String mode) throws FileNotFoundException { return null; }
}
