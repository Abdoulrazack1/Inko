package android.hardware.biometrics;
public class BiometricManager {
    public static final int BIOMETRIC_SUCCESS = 0;
    public interface Authenticators { int BIOMETRIC_WEAK = 255; }
    public int canAuthenticate() { return 0; }
    public int canAuthenticate(int authenticators) { return 0; }
}
