package android.content;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import java.io.FileNotFoundException;
import java.io.OutputStream;
public abstract class ContentResolver {
    public void takePersistableUriPermission(Uri uri, int modeFlags) {}
    public final Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs, String sortOrder) { return null; }
    public final OutputStream openOutputStream(Uri uri, String mode) throws FileNotFoundException { return null; }
    public final ParcelFileDescriptor openFileDescriptor(Uri uri, String mode) throws FileNotFoundException { return null; }
}
