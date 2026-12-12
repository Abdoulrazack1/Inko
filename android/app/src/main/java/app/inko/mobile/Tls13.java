package app.inko.mobile;

import android.os.Build;
import android.util.Log;

import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;

import org.conscrypt.Conscrypt;

/**
 * TLS 1.3 pour Android 8 et 9.
 *
 * Android ne le parle qu'à partir de la version 10, et MangaDex n'accepte plus
 * rien d'autre : sans ordinateur, l'application n'avait donc plus aucune source
 * (« Handshake failed », vu sur l'émulateur Android 8).
 *
 * Conscrypt est la pile TLS d'Android elle-même, publiée à part. On ne remplace
 * que la fabrique de connexions HTTPS : les certificats reconnus et la
 * vérification du nom de domaine restent ceux du téléphone. À partir
 * d'Android 10, rien n'est chargé.
 */
final class Tls13 {

    private Tls13() {}

    static void installer() {
        if (Build.VERSION.SDK_INT >= 29) return;
        try {
            SSLContext contexte = SSLContext.getInstance("TLS", Conscrypt.newProvider());
            contexte.init(null, null, null);   // null : les certificats du téléphone
            HttpsURLConnection.setDefaultSSLSocketFactory(contexte.getSocketFactory());
        } catch (Exception | LinkageError e) {
            // Une architecture sans la bibliothèque : on garde le TLS du système.
            Log.w("Inko", "TLS 1.3 indisponible", e);
        }
    }
}
