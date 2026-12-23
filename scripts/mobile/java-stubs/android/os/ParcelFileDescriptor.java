package android.os;
import java.io.FileInputStream;
public class ParcelFileDescriptor {
    public java.io.FileDescriptor getFileDescriptor() { return null; }
    public static class AutoCloseInputStream extends FileInputStream {
        public AutoCloseInputStream(ParcelFileDescriptor pfd) { super(pfd.getFileDescriptor()); }
    }
}
