package app.inko.mobile;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.os.Build;
import android.os.CancellationSignal;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * L'empreinte ou le visage pour ouvrir Inko (CPT-09, MOB-25).
 *
 * Une page de navigateur passe par WebAuthn. La WebView d'Android ne l'offre
 * pas à une application sans site associé : la fenêtre du système est donc
 * ouverte d'ici. Elle seule voit l'empreinte ; Inko reçoit oui ou non.
 *
 * Elle existe depuis Android 9. Sur Android 8, le code d'Inko reste seul.
 */
@CapacitorPlugin(name = "InkoEmpreinte")
public class EmpreintePlugin extends Plugin {

    private KeyguardManager garde() {
        return (KeyguardManager) getContext().getSystemService(Context.KEYGUARD_SERVICE);
    }

    private boolean ecranVerrouille() {
        KeyguardManager g = garde();
        return g != null && g.isDeviceSecure();
    }

    private boolean empreintePosee() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            BiometricManager b = (BiometricManager) getContext().getSystemService(Context.BIOMETRIC_SERVICE);
            return b != null && b.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_WEAK) == BiometricManager.BIOMETRIC_SUCCESS;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            BiometricManager b = (BiometricManager) getContext().getSystemService(Context.BIOMETRIC_SERVICE);
            return b != null && b.canAuthenticate() == BiometricManager.BIOMETRIC_SUCCESS;
        }
        // Android 9 ne dit pas si un doigt est enregistré : la fenêtre le dira.
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && ecranVerrouille()
            && getContext().getPackageManager().hasSystemFeature(PackageManager.FEATURE_FINGERPRINT);
    }

    @PluginMethod
    public void disponible(PluginCall call) {
        JSObject r = new JSObject();
        r.put("empreinte", empreintePosee());
        r.put("ecran", ecranVerrouille());
        call.resolve(r);
    }

    private static void repondre(PluginCall call, boolean ok, boolean annule) {
        JSObject r = new JSObject();
        r.put("ok", ok);
        r.put("annule", annule);
        call.resolve(r);
    }

    @PluginMethod
    public void demander(final PluginCall call) {
        final Activity a = getActivity();
        if (a == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.P || !empreintePosee()) { repondre(call, false, false); return; }
        final String titre = call.getString("titre", "Inko");
        final String code = call.getString("code", "Code");
        a.runOnUiThread(() -> ouvrir(a, call, titre, code));
    }

    private void ouvrir(Activity a, final PluginCall call, String titre, String code) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return;
        BiometricPrompt fenetre = new BiometricPrompt.Builder(a)
            .setTitle(titre)
            .setNegativeButton(code, a.getMainExecutor(), (d, n) -> repondre(call, false, true))
            .build();
        // Un doigt mal posé ne ferme rien : le système laisse réessayer, puis
        // rend une erreur s'il bloque lui-même après trop d'essais.
        fenetre.authenticate(new CancellationSignal(), a.getMainExecutor(), new BiometricPrompt.AuthenticationCallback() {
            @Override
            public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult resultat) { repondre(call, true, false); }

            @Override
            public void onAuthenticationError(int erreur, CharSequence message) {
                repondre(call, false, erreur == BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED || erreur == BiometricPrompt.BIOMETRIC_ERROR_CANCELED);
            }
        });
    }

    /**
     * Avec un code, la vue des applications récentes montre une carte vide au lieu
     * de la page. Depuis Android 13 ; avant, il faudrait interdire aussi les captures.
     */
    @PluginMethod
    public void masquerApercu(PluginCall call) {
        final Activity a = getActivity();
        final boolean masque = Boolean.TRUE.equals(call.getBoolean("masque", false));
        if (a != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            a.runOnUiThread(() -> a.setRecentsScreenshotEnabled(!masque));
        }
        call.resolve();
    }

    /**
     * Code d'Inko oublié : le verrouillage du téléphone prouve que c'est bien
     * son propriétaire. L'écran du code est celui du système.
     */
    @PluginMethod
    public void ecranDuTelephone(PluginCall call) {
        KeyguardManager g = garde();
        Intent i = ecranVerrouille() ? g.createConfirmDeviceCredentialIntent(call.getString("titre", "Inko"), null) : null;
        if (i == null) { repondre(call, false, false); return; }
        startActivityForResult(call, i, "retourEcran");
    }

    @ActivityCallback
    private void retourEcran(PluginCall call, ActivityResult resultat) {
        if (call == null) return;
        boolean ok = resultat.getResultCode() == Activity.RESULT_OK;
        repondre(call, ok, !ok);
    }
}
