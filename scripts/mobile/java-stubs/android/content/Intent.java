package android.content;
public class Intent {
    public static final String ACTION_SEND_MULTIPLE = "android.intent.action.SEND_MULTIPLE";
    public <T extends android.os.Parcelable> T getParcelableExtra(String name) { return null; }
    public <T extends android.os.Parcelable> java.util.ArrayList<T> getParcelableArrayListExtra(String name) { return null; }
    public static final int FLAG_ACTIVITY_NEW_TASK = 268435456, FLAG_ACTIVITY_CLEAR_TOP = 67108864;
    public static final String ACTION_SEND = "android.intent.action.SEND";
    public static final String ACTION_VIEW = "android.intent.action.VIEW";
    public static final int FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY = 1048576;
    public int getFlags() { return 0; }
    public String getDataString() { return null; }
    public static final String ACTION_MAIN = "android.intent.action.MAIN";
    public static final String CATEGORY_LAUNCHER = "android.intent.category.LAUNCHER";
    public static final String EXTRA_TEXT = "android.intent.extra.TEXT";
    public static final String EXTRA_SUBJECT = "android.intent.extra.SUBJECT";
    public static final String ACTION_OPEN_DOCUMENT_TREE = "android.intent.action.OPEN_DOCUMENT_TREE";
    public static final int FLAG_GRANT_READ_URI_PERMISSION = 1, FLAG_GRANT_WRITE_URI_PERMISSION = 2, FLAG_GRANT_PERSISTABLE_URI_PERMISSION = 64;
    public static final String ACTION_CREATE_DOCUMENT = "android.intent.action.CREATE_DOCUMENT";
    public static final String CATEGORY_OPENABLE = "android.intent.category.OPENABLE";
    public static final String EXTRA_TITLE = "android.intent.extra.TITLE";
    public static final String EXTRA_STREAM = "android.intent.extra.STREAM";
    public Intent setType(String type) { return this; }
    public void setClipData(ClipData clip) {}
    public static Intent createChooser(Intent target, CharSequence title) { return target; }
    public android.net.Uri getData() { return null; }
    public Intent putExtra(String name, android.net.Uri value) { return this; }
    public String getAction() { return null; }
    public Intent() {}
    public Intent(String action) {}
    public Intent(Context packageContext, Class<?> cls) {}
    public String getStringExtra(String name) { return null; }
    public Intent putExtra(String name, String value) { return this; }
    public Intent setFlags(int flags) { return this; }
    public Intent addFlags(int flags) { return this; }
    public Intent setAction(String action) { return this; }
    public Intent addCategory(String category) { return this; }
}
