package android.graphics;
public class BitmapFactory {
    public static class Options { public boolean inJustDecodeBounds; public int inSampleSize, outWidth, outHeight; }
    public static Bitmap decodeResource(android.content.res.Resources res, int id) { return null; }
    public static Bitmap decodeFile(String pathName) { return null; }
    public static Bitmap decodeByteArray(byte[] data, int offset, int length, Options opts) { return null; }
}
