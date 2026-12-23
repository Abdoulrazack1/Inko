package android.provider;
import android.content.ContentResolver;
import android.net.Uri;
import java.io.FileNotFoundException;
public final class DocumentsContract {
    public static final String EXTRA_INITIAL_URI = "android.provider.extra.INITIAL_URI";
    public static final class Document {
        public static final String COLUMN_DOCUMENT_ID = "document_id", COLUMN_DISPLAY_NAME = "_display_name", COLUMN_MIME_TYPE = "mime_type";
        public static final String MIME_TYPE_DIR = "vnd.android.document/directory";
    }
    public static String getTreeDocumentId(Uri documentUri) { return null; }
    public static String getDocumentId(Uri documentUri) { return null; }
    public static Uri buildDocumentUri(String a, String id) { return null; }
    public static Uri buildDocumentUriUsingTree(Uri treeUri, String documentId) { return null; }
    public static Uri buildChildDocumentsUriUsingTree(Uri treeUri, String parentDocumentId) { return null; }
    public static Uri createDocument(ContentResolver content, Uri parentDocumentUri, String mimeType, String displayName) throws FileNotFoundException { return null; }
    public static boolean deleteDocument(ContentResolver content, Uri documentUri) throws FileNotFoundException { return false; }
}
