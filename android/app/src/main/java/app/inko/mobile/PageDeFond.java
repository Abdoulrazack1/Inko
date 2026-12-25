package app.inko.mobile;

import android.annotation.SuppressLint;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.Charset;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/**
 * Une page d'Inko sans écran (MOB-29).
 *
 * Les sources sont écrites en JavaScript, et analysent des pages web : les
 * réécrire en Java ferait deux versions de chacune. On ouvre donc la vraie page,
 * invisible, avec les fichiers du paquet et l'espace de stockage de
 * l'application. Elle ne sort jamais d'elle-même : tout ce qui n'est pas un
 * fichier du paquet lui est refusé, et ses requêtes passent par `http`.
 */
final class PageDeFond {

    private static final String ORIGINE = "http://localhost/";   // celle de l'application : même stockage
    private static final int REPONSE_MAX = 12 * 1024 * 1024;

    private final Context contexte;
    private final String page;
    /** Compilation d'essai seulement : le serveur local qui remplace tous les sites. */
    private final String essai;
    private final Handler principal = new Handler(Looper.getMainLooper());
    private final ExecutorService reseau = Executors.newFixedThreadPool(4);
    private final CountDownLatch fini = new CountDownLatch(1);
    private volatile String resultat;
    private WebView vue;   // fil principal seulement

    PageDeFond(Context contexte, String page, String essai) {
        this.contexte = contexte;
        this.page = page;
        this.essai = essai;
    }

    /** Ouvre la page et attend qu'elle ait fini. Rend null si elle n'a rien dit à temps. */
    String attendre(long minutes) throws InterruptedException {
        principal.post(this::ouvrir);
        try {
            fini.await(minutes, TimeUnit.MINUTES);
            return resultat;
        } finally {
            principal.post(this::fermer);
            reseau.shutdownNow();
        }
    }

    void arreter() { fini.countDown(); }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    private void ouvrir() {
        try {
            String html = new String(lire(contexte.getAssets().open("public/" + page), REPONSE_MAX), "UTF-8");
            if (essai != null) WebView.setWebContentsDebuggingEnabled(true);   // compilation d'essai seulement
            vue = new WebView(contexte);
            Log.i("Inko", "Page de fond : ouverte");
            WebSettings r = vue.getSettings();
            r.setJavaScriptEnabled(true);
            r.setDomStorageEnabled(true);
            r.setAllowFileAccess(false);
            r.setAllowContentAccess(false);
            // Sans fenêtre, Android tient ce moteur pour inutile : il le met en
            // pause ou le ferme au milieu du travail. Tant que le travail tourne, il compte.
            vue.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
            vue.onResume();
            vue.resumeTimers();
            vue.setWebViewClient(new Fichiers());
            // Seul du code du paquet s'exécute ici : `Fichiers` refuse le reste.
            vue.addJavascriptInterface(new Pont(), "InkoPont");
            // Et non `loadUrl` : le service worker de l'application répondrait à
            // la place du paquet, sans personne derrière lui.
            vue.loadDataWithBaseURL(ORIGINE, html, "text/html", "UTF-8", null);
        } catch (IOException | RuntimeException e) {
            // Le composant WebView peut être en cours de mise à jour.
            Log.w("Inko", "Page de fond impossible à ouvrir", e);
            fini.countDown();
        }
    }

    private void fermer() {
        if (vue == null) return;
        Log.i("Inko", "Page de fond : fermée");
        vue.stopLoading();
        vue.removeJavascriptInterface("InkoPont");
        vue.destroy();
        vue = null;
    }

    private static byte[] lire(InputStream entree, int max) throws IOException {
        try (InputStream in = entree; ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] bloc = new byte[16384];
            for (int n; (n = in.read(bloc)) > 0; ) {
                out.write(bloc, 0, n);
                if (out.size() > max) throw new IOException("Réponse trop longue");
            }
            return out.toByteArray();
        }
    }

    /** Les fichiers du paquet, et rien d'autre. */
    private final class Fichiers extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest demande) {
            // La page elle-même, donnée en main par `ouvrir` : les WebView récentes la
            // demandent aussi ici. Lui répondre 404 affichait « Page non disponible ».
            if (demande.isForMainFrame() && "data".equals(demande.getUrl().getScheme())) return null;
            String chemin = demande.getUrl().getPath();
            if ("localhost".equals(demande.getUrl().getHost()) && chemin != null && !chemin.contains("..")) {
                try {
                    InputStream corps = contexte.getAssets().open("public" + chemin);
                    String type = chemin.endsWith(".js") ? "text/javascript" : chemin.endsWith(".json") ? "application/json" : "text/plain";
                    return new WebResourceResponse(type, "UTF-8", 200, "OK", new HashMap<>(), corps);
                } catch (IOException e) { /* absent du paquet : refusé juste après */ }
            }
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Absent", new HashMap<>(), new ByteArrayInputStream(new byte[0]));
        }

        /** Le moteur est mort. Sans réponse d'ici, Android fermerait l'application avec lui. */
        @Override
        public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail detail) {
            Log.w("Inko", "Page de fond : moteur perdu");
            vue = null;
            v.destroy();
            fini.countDown();
            return true;
        }

        @Override
        public void onPageFinished(WebView v, String url) { Log.i("Inko", "Page de fond : chargée, " + url); }

        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest demande) { return true; }
    }

    /** Appelé par la page, sur un fil à lui. */
    private final class Pont {
        @JavascriptInterface
        public void http(String id, String demande) {
            try {
                reseau.execute(() -> demander(id, demande));
            } catch (RuntimeException e) { /* la page se ferme */ }
        }

        @JavascriptInterface
        public void fini(String json) {
            resultat = json;
            fini.countDown();
        }
    }

    private void demander(String id, String demande) {
        HttpURLConnection c = null;
        try {
            JSONObject d = new JSONObject(demande);
            URL u = new URL(d.getString("url"));
            if (essai != null) u = new URL(essai + u.getFile());
            if (!"https".equals(u.getProtocol()) && !"http".equals(u.getProtocol())) throw new IOException("Adresse refusée");
            c = (HttpURLConnection) u.openConnection();
            c.setInstanceFollowRedirects(d.optBoolean("suivre", true));
            c.setConnectTimeout(20000);
            c.setReadTimeout(d.optInt("delai", 20000));
            c.setRequestMethod(d.optString("methode", "GET"));
            JSONObject h = d.optJSONObject("entetes");
            if (h != null) {
                for (Iterator<String> i = h.keys(); i.hasNext(); ) {
                    String nom = i.next();
                    // Demandée à la main, la compression ne serait plus défaite.
                    if (!"accept-encoding".equalsIgnoreCase(nom)) c.setRequestProperty(nom, h.optString(nom));
                }
            }
            if (!d.isNull("corps")) {
                c.setDoOutput(true);
                c.getOutputStream().write(d.getString("corps").getBytes("UTF-8"));
            }
            int statut = c.getResponseCode();
            InputStream corps = statut >= 400 ? c.getErrorStream() : c.getInputStream();
            String texte = corps == null ? "" : new String(lire(corps, REPONSE_MAX), jeu(c.getContentType()));
            JSONObject entetes = new JSONObject();
            for (Map.Entry<String, List<String>> e : c.getHeaderFields().entrySet()) {
                if (e.getKey() != null && !e.getValue().isEmpty()) entetes.put(e.getKey(), e.getValue().get(0));
            }
            rendre(id, statut, entetes.toString(), texte);
        } catch (IOException | JSONException | RuntimeException e) {
            rendre(id, 0, "{}", String.valueOf(e.getMessage()));
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static Charset jeu(String type) {
        int i = type == null ? -1 : type.toLowerCase(java.util.Locale.ROOT).indexOf("charset=");
        try {
            if (i >= 0) return Charset.forName(type.substring(i + 8).split(";")[0].replace("\"", "").trim());
        } catch (IllegalArgumentException e) { /* jeu inconnu */ }
        return Charset.forName("UTF-8");
    }

    private void rendre(String id, int statut, String entetes, String corps) {
        // Deux séparateurs de ligne permis en JSON, interdits dans un script avant 2019.
        String texte = JSONObject.quote(corps).replace(String.valueOf((char) 0x2028), "\\u" + "2028").replace(String.valueOf((char) 0x2029), "\\u" + "2029");
        String script = "InkoPontRendre(" + JSONObject.quote(id) + "," + statut + "," + entetes.replace((char) 0x2028, ' ').replace((char) 0x2029, ' ') + "," + texte + ")";
        principal.post(() -> { if (vue != null) vue.evaluateJavascript(script, null); });
    }
}
