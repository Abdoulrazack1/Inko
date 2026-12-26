package app.inko.mobile;

import android.content.Context;
import android.net.Uri;
import android.net.http.HttpResponseCache;
import android.net.http.SslCertificate;
import android.net.http.SslError;
import android.os.Build;
import android.util.Log;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.SslErrorHandler;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;

import app.inko.mihon.Pont;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLConnection;
import java.security.cert.Certificate;
import java.security.cert.CertificateException;
import java.security.cert.CertificateFactory;
import java.util.HashMap;
import java.util.Map;

/**
 * Les images de MangaDex, demandées par l'application et non par la WebView.
 *
 * MangaDex refuse (403) ses images à un agent de navigateur et demande que le
 * client s'identifie. Le PC le fait déjà (COV-06, image.controller.js) ; sans
 * PC, la WebView les demandait elle-même et toutes les couvertures restaient
 * grises. Au passage, sur Android 8 et 9, l'image profite du TLS 1.3 de
 * {@link Tls13}, que la WebView d'origine ne parle pas.
 */
final class ImagesSources extends BridgeWebViewClient {

    private static final long CACHE_OCTETS = 100L * 1024 * 1024;

    static final String PAGE_CBZ = "/_inko_cbz_/";
    private final Context contexte;

    ImagesSources(Bridge bridge, Context contexte) {
        super(bridge);
        this.contexte = contexte.getApplicationContext();
        try {
            // Une réponse rendue ici échappe au cache de la WebView.
            HttpResponseCache.install(new File(contexte.getCacheDir(), "images-sources"), CACHE_OCTETS);
        } catch (IOException e) {
            Log.w("Inko", "Cache d'images indisponible", e);
        }
        suivreServiceWorker();
    }

    /**
     * Sur un moteur récent, le service worker redemande lui-même les images, et
     * ses requêtes n'arrivent pas à la WebView (couvertures affichées sur
     * Android 8, grises sur Android 15). Remplace l'écoute posée par Capacitor,
     * d'où le passage par la même méthode pour tout le reste.
     */
    private void suivreServiceWorker() {
        ServiceWorkerController.getInstance().setServiceWorkerClient(new ServiceWorkerClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebResourceRequest demande) {
                return ImagesSources.this.shouldInterceptRequest(null, demande);
            }
        });
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView vue, WebResourceRequest demande) {
        String chemin = demande.getUrl().getPath();
        if (chemin != null && chemin.startsWith(PAGE_CBZ) && "localhost".equals(demande.getUrl().getHost()) && "GET".equals(demande.getMethod())) return pageRangee(chemin.substring(PAGE_CBZ.length()));
        if (chemin != null && chemin.startsWith(OuverturePlugin.ADRESSE) && "localhost".equals(demande.getUrl().getHost()) && "GET".equals(demande.getMethod())) return fichierRecu(chemin.substring(OuverturePlugin.ADRESSE.length()));
        if (chemin != null && chemin.startsWith(Pont.IMAGES) && "localhost".equals(demande.getUrl().getHost()) && "GET".equals(demande.getMethod())) return imageMihon(chemin);
        if (concerne(demande)) return tardive(demande.getUrl().toString());
        return super.shouldInterceptRequest(vue, demande);   // n'utilise pas la vue
    }

    /**
     * CNF-10 : les images du hub sont demandées par la WebView elle-même, qui ne
     * connaît pas son certificat. Seule la clé lue dans le QR passe, et seulement
     * chez le hub ; tout le reste est refusé, comme d'habitude.
     */
    @Override
    public void onReceivedSslError(WebView vue, SslErrorHandler suite, SslError erreur) {
        String hote = Uri.parse(erreur.getUrl()).getHost();
        if (Tls13.estLeHub(hote, certificat(erreur.getCertificate()))) suite.proceed();
        else suite.cancel();
    }

    private static Certificate certificat(SslCertificate c) {
        if (Build.VERSION.SDK_INT >= 29) return c.getX509Certificate();
        byte[] brut = SslCertificate.saveState(c).getByteArray("x509-certificate");
        if (brut == null) return null;
        try {
            return CertificateFactory.getInstance("X.509").generateCertificate(new ByteArrayInputStream(brut));
        } catch (CertificateException e) {
            return null;
        }
    }

    /** DL-06 : une page lue directement dans le CBZ du dossier choisi. */
    private WebResourceResponse pageRangee(String quoi) {
        int barre = quoi.indexOf('/');
        try {
            String nom = quoi.substring(0, barre);
            int i = Integer.parseInt(quoi.substring(barre + 1));
            InputStream corps = Rangement.page(contexte, nom, i);
            String ext = Rangement.lire(contexte, nom).pages.get(i).extension;
            String type = ".jpg".equals(ext) ? "image/jpeg" : ".img".equals(ext) ? "application/octet-stream" : "image/" + ext.substring(1);
            Map<String, String> entetes = new HashMap<>();
            entetes.put("Cache-Control", "max-age=3600");
            return new WebResourceResponse(type, null, 200, "OK", entetes, corps);
        } catch (IOException | RuntimeException e) {
            Log.w("Inko", "Page rangée introuvable : " + quoi);
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Absente", new HashMap<>(), new ByteArrayInputStream(new byte[0]));
        }
    }

    /** SRC-13 : couverture ou page d'une extension Mihon, demandée par l'extension elle-même. */
    private WebResourceResponse imageMihon(String chemin) {
        Map<String, String> entetes = new HashMap<>();
        entetes.put("Cache-Control", "max-age=86400");
        return new WebResourceResponse("image/*", null, 200, "OK", entetes, new ImageTardive(() -> {
            try {
                return Pont.image(contexte, chemin).body().byteStream();
            } catch (IOException | RuntimeException e) {
                Log.w("Inko", "Image d'une extension Mihon : " + e.getMessage());
                throw e;
            }
        }));
    }

    /** MOB-23 : un livre confié par une autre application, lu sans copie. */
    private WebResourceResponse fichierRecu(String numero) {
        Map<String, String> entetes = new HashMap<>();
        entetes.put("Cache-Control", "no-store");
        try {
            return new WebResourceResponse("application/octet-stream", null, 200, "OK", entetes, OuverturePlugin.ouvrir(contexte, numero));
        } catch (IOException | RuntimeException e) {
            Log.w("Inko", "Fichier reçu illisible", e);
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Absent", entetes, new ByteArrayInputStream(new byte[0]));
        }
    }

    private static boolean concerne(WebResourceRequest demande) {
        Uri url = demande.getUrl();
        if (!"GET".equals(demande.getMethod()) || !"https".equals(url.getScheme()) || url.getHost() == null) return false;
        // L'API passe par un autre chemin ; une page entière n'est pas une image.
        if (demande.isForMainFrame() || url.getHost().startsWith("api.")) return false;
        return Telechargeur.seNomme(url.getHost());
    }

    /** Le type se lit dans l'adresse : la réponse part avant celle du site. */
    private static WebResourceResponse tardive(String url) {
        Map<String, String> entetes = new HashMap<>();
        entetes.put("Access-Control-Allow-Origin", "*");   // enregistrement hors ligne : lu par un canvas
        entetes.put("Cache-Control", "max-age=86400");
        String type = URLConnection.guessContentTypeFromName(Uri.parse(url).getPath());
        return new WebResourceResponse(type == null ? "image/*" : type, null, 200, "OK", entetes, new ImageTardive(() -> {
            try {
                return chercher(url);
            } catch (IOException | RuntimeException e) {
                Log.w("Inko", "Image injoignable : " + Uri.parse(url).getHost(), e);
                throw e;
            }
        }));
    }

    private static InputStream chercher(String url) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(30000);
        c.setRequestProperty("User-Agent", Telechargeur.AGENT);
        c.setRequestProperty("Accept", "image/*");
        int statut = c.getResponseCode();
        if (statut < 200 || statut >= 300) {
            c.disconnect();
            throw new IOException("Réponse " + statut);
        }
        return c.getInputStream();
    }
}
