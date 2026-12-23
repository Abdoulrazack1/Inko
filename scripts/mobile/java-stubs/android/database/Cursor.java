package android.database;
public interface Cursor extends java.io.Closeable {
    boolean moveToFirst();
    boolean moveToNext();
    String getString(int columnIndex);
    @Override void close();
}
