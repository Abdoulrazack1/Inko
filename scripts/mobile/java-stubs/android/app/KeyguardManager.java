package android.app;
import android.content.Intent;
public class KeyguardManager {
    public boolean isDeviceSecure() { return false; }
    public Intent createConfirmDeviceCredentialIntent(CharSequence title, CharSequence description) { return null; }
}
