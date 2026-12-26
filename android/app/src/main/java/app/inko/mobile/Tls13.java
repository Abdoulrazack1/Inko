package app.inko.mobile;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.util.Base64;
import android.util.Log;

import java.net.Socket;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.cert.Certificate;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;

import javax.net.ssl.HostnameVerifier;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLEngine;
import javax.net.ssl.SSLException;
import javax.net.ssl.TrustManager;
import javax.net.ssl.TrustManagerFactory;
import javax.net.ssl.X509ExtendedTrustManager;

import org.conscrypt.Conscrypt;

/**
 * Les connexions HTTPS de l'application : la version du protocole, et le hub.
 *
 * TLS 1.3 pour Android 8 et 9. Android ne le parle qu'à partir de la version 10,
 * et MangaDex n'accepte plus rien d'autre : sans ordinateur, l'application
 * n'avait donc plus aucune source (« Handshake failed », vu sur l'émulateur
 * Android 8). Conscrypt est la pile TLS d'Android elle-même, publiée à part.
 *
 * Le hub (CNF-10). Personne ne signe un certificat pour 192.168.1.34 : le hub a
 * le sien, et le QR d'appairage en donne l'empreinte. Elle vaut pour UN hôte,
 * celui du hub. Tous les autres sites restent jugés par les certificats du
 * téléphone et la vérification du nom, comme avant.
 */
final class Tls13 {

    private static final String PREFS = "inko_tls", CLE = "cle", HOTE = "hote";

    private static volatile String cle, hote;
    private static boolean pose;

    private Tls13() {}

    /** Au démarrage du processus, écran ou travail de fond (InkoApplication). */
    static void installer(Context ctx) {
        SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        cle = p.getString(CLE, null);
        hote = p.getString(HOTE, null);
        if (cle != null || Build.VERSION.SDK_INT < 29) poser();
    }

    /** Retient l'empreinte du hub, ou l'oublie. */
    static void ancrer(Context ctx, String nouvelle, String chez) {
        cle = nouvelle;
        hote = chez;
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(CLE, nouvelle).putString(HOTE, chez).apply();
        if (nouvelle != null) poser();
    }

    /** Ce certificat, présenté par cet hôte, est-il celui du hub de ce téléphone ? */
    static boolean estLeHub(String chez, Certificate certificat) {
        String h = hote;
        return h != null && chez != null && h.equalsIgnoreCase(sansCrochets(chez)) && memeCle(certificat);
    }

    static String sansCrochets(String h) {
        return h != null && h.startsWith("[") && h.endsWith("]") ? h.substring(1, h.length() - 1) : h;
    }

    private static boolean memeCle(Certificate certificat) {
        String attendue = cle;
        if (attendue == null || certificat == null) return false;
        try {
            byte[] vue = MessageDigest.getInstance("SHA-256").digest(certificat.getPublicKey().getEncoded());
            return MessageDigest.isEqual(vue, Base64.decode(attendue, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING));
        } catch (GeneralSecurityException | IllegalArgumentException e) {
            return false;
        }
    }

    private static synchronized void poser() {
        if (pose) return;
        try {
            SSLContext contexte = Build.VERSION.SDK_INT < 29
                    ? SSLContext.getInstance("TLS", Conscrypt.newProvider()) : SSLContext.getInstance("TLS");
            contexte.init(null, new TrustManager[] { new Confiance(duTelephone()) }, null);
            final HostnameVerifier avant = HttpsURLConnection.getDefaultHostnameVerifier();
            HttpsURLConnection.setDefaultHostnameVerifier((h, session) -> {
                try {
                    Certificate c = session.getPeerCertificates()[0];
                    // La clé du hub ne vaut que chez lui : ailleurs, elle est refusée.
                    if (memeCle(c)) return estLeHub(h, c);
                } catch (SSLException e) {
                    return false;
                }
                return avant.verify(h, session);
            });
            HttpsURLConnection.setDefaultSSLSocketFactory(contexte.getSocketFactory());
            pose = true;
        } catch (Exception | LinkageError e) {
            // Une architecture sans la bibliothèque : on garde le TLS du système.
            Log.w("Inko", "TLS : réglages du système gardés", e);
        }
    }

    private static X509ExtendedTrustManager duTelephone() throws GeneralSecurityException {
        TrustManagerFactory f = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
        f.init((KeyStore) null);
        for (TrustManager t : f.getTrustManagers()) if (t instanceof X509ExtendedTrustManager) return (X509ExtendedTrustManager) t;
        throw new GeneralSecurityException("aucun juge de certificats");
    }

    /**
     * La clé du hub, ou le jugement du téléphone. Publique avec ses méthodes :
     * Conscrypt les appelle par réflexion, et se rabattrait sinon sur la forme
     * sans nom d'hôte, que network_security_config fait échouer.
     */
    public static final class Confiance extends X509ExtendedTrustManager {
        private final X509ExtendedTrustManager systeme;

        Confiance(X509ExtendedTrustManager systeme) { this.systeme = systeme; }

        private static boolean hub(X509Certificate[] chaine) {
            return chaine != null && chaine.length > 0 && memeCle(chaine[0]);
        }

        @Override public void checkServerTrusted(X509Certificate[] c, String t, Socket s) throws CertificateException { if (!hub(c)) systeme.checkServerTrusted(c, t, s); }
        @Override public void checkServerTrusted(X509Certificate[] c, String t, SSLEngine e) throws CertificateException { if (!hub(c)) systeme.checkServerTrusted(c, t, e); }
        @Override public void checkServerTrusted(X509Certificate[] c, String t) throws CertificateException { if (!hub(c)) systeme.checkServerTrusted(c, t); }
        @Override public void checkClientTrusted(X509Certificate[] c, String t, Socket s) throws CertificateException { systeme.checkClientTrusted(c, t, s); }
        @Override public void checkClientTrusted(X509Certificate[] c, String t, SSLEngine e) throws CertificateException { systeme.checkClientTrusted(c, t, e); }
        @Override public void checkClientTrusted(X509Certificate[] c, String t) throws CertificateException { systeme.checkClientTrusted(c, t); }
        @Override public X509Certificate[] getAcceptedIssuers() { return systeme.getAcceptedIssuers(); }
    }
}
