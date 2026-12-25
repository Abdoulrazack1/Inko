package app.inko.mobile;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * MOB-23 — un livre ouvert ou partagé depuis une autre application : Fichiers,
 * un mail, WhatsApp.
 *
 * Comme pour {@link RaccourcisPlugin}, Android dépose et la PAGE vient chercher.
 * Rien n'est copié : la page lit le fichier à l'adresse {@link #ADRESSE},
 * servie par {@link ImagesSources}. Un livre audio pèse un demi-giga, il ne
 * passe donc ni par le pont ni par un double sur le disque.
 *
 * Une page ne peut lire que ce qu'Android vient de confier à Inko : l'adresse
 * porte un numéro, jamais l'URI.
 */
@CapacitorPlugin(name = "InkoOuverture")
public class OuverturePlugin extends Plugin {

    static final String ADRESSE = "/_inko_recu_/";
    private static final int MAX = 200;

    private static final List<Uri> recus = new ArrayList<>();
    /** Le premier que la page n'a pas encore pris. */
    private static int suivant = 0;
    private static OuverturePlugin actif = null;
    /** L'intention déjà traitée : Capacitor rejoue celle du démarrage dans onNewIntent. */
    private static Intent vue = null;
    private static boolean vueAvecFichiers = false;

    /** Les applications ne donnent pas toujours l'extension ; Inko s'en sert pour choisir. */
    private static final Map<String, String> EXTENSIONS = new HashMap<>();
    static {
        EXTENSIONS.put("application/epub+zip", ".epub");
        EXTENSIONS.put("application/pdf", ".pdf");
        EXTENSIONS.put("application/vnd.comicbook+zip", ".cbz");
        EXTENSIONS.put("application/x-cbz", ".cbz");
        EXTENSIONS.put("application/vnd.comicbook-rar", ".cbr");
        EXTENSIONS.put("application/x-cbr", ".cbr");
        EXTENSIONS.put("application/x-cb7", ".cb7");
        EXTENSIONS.put("application/x-cbt", ".cbt");
        EXTENSIONS.put("application/x-mobipocket-ebook", ".mobi");
        EXTENSIONS.put("application/vnd.amazon.ebook", ".azw3");
        EXTENSIONS.put("application/vnd.amazon.mobi8-ebook", ".azw3");
        EXTENSIONS.put("application/x-fictionbook+xml", ".fb2");
        EXTENSIONS.put("application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".docx");
        EXTENSIONS.put("text/markdown", ".md");
        EXTENSIONS.put("text/plain", ".txt");
    }

    @Override
    public void load() { actif = this; }

    /** L'activité recréée retrouve sa première intention : le livre a déjà été pris. */
    static void ignorer(Intent intent) { vue = intent; vueAvecFichiers = false; }

    /** @return vrai si l'intention portait des fichiers : le partage de texte n'a alors rien à y chercher. */
    static boolean deposer(Context ctx, Intent intent) {
        if (intent == null) return false;
        if (intent == vue) return vueAvecFichiers;
        vue = intent;
        vueAvecFichiers = false;
        // Rouverte depuis les applications récentes : la même intention revient, déjà traitée.
        if ((intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return false;
        List<Uri> trouves = new ArrayList<>();
        String action = intent.getAction();
        if (Intent.ACTION_VIEW.equals(action)) {
            trouves.add(intent.getData());
        } else if (Intent.ACTION_SEND.equals(action)) {
            Uri un = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            trouves.add(un);
        } else if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            ArrayList<Uri> liste = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (liste != null) trouves.addAll(liste);
        }
        int ajoutes = 0;
        synchronized (recus) {
            if (suivant >= recus.size() && recus.size() > MAX) { recus.clear(); suivant = 0; }
            for (Uri u : trouves) {
                if (ajoutes >= MAX || !acceptable(ctx, u)) continue;
                recus.add(u);
                ajoutes++;
            }
        }
        if (ajoutes == 0) return false;
        vueAvecFichiers = true;
        // Inko tourne déjà : la page en cours ne se rechargera pas toute seule.
        if (actif != null) actif.notifyListeners("ouverture", new JSObject());
        return true;
    }

    /**
     * Seulement le fichier qu'une AUTRE application nous tend. « file:// » ou une
     * adresse de notre propre fournisseur feraient relire par Inko ses fichiers privés.
     */
    private static boolean acceptable(Context ctx, Uri u) {
        if (u == null || !ContentResolver.SCHEME_CONTENT.equals(u.getScheme())) return false;
        String hote = u.getAuthority();
        return hote != null && !hote.endsWith("@" + ctx.getPackageName()) && !hote.contains(ctx.getPackageName());
    }

    static InputStream ouvrir(Context ctx, String numero) throws IOException {
        Uri u;
        synchronized (recus) { u = recus.get(Integer.parseInt(numero)); }
        InputStream corps;
        try { corps = ctx.getContentResolver().openInputStream(u); }
        catch (SecurityException e) { throw new IOException("Autorisation retirée", e); }
        if (corps == null) throw new IOException("Fichier vide");
        return corps;
    }

    @PluginMethod
    public void enAttente(PluginCall call) {
        synchronized (recus) { call.resolve(new JSObject().put("nombre", recus.size() - suivant)); }
    }

    /** Rend les fichiers déposés, une seule fois : recharger la page ne doit pas les réimporter. */
    @PluginMethod
    public void prendre(PluginCall call) {
        int de, a;
        List<Uri> lot;
        synchronized (recus) {
            de = suivant;
            a = recus.size();
            lot = new ArrayList<>(recus.subList(de, a));
            suivant = a;
        }
        JSArray fichiers = new JSArray();
        for (int i = 0; i < lot.size(); i++) fichiers.put(decrire(getContext(), lot.get(i)).put("adresse", ADRESSE + (de + i)));
        call.resolve(new JSObject().put("fichiers", fichiers));
    }

    private static JSObject decrire(Context ctx, Uri u) {
        String nom = null;
        long taille = 0;
        try (Cursor c = ctx.getContentResolver().query(u, new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE }, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                nom = c.getString(0);
                String t = c.getString(1);
                if (t != null) taille = Long.parseLong(t);
            }
        } catch (RuntimeException e) {
            // Une application peut ne donner ni nom ni taille : on fait sans.
        }
        if (nom == null || nom.trim().isEmpty()) nom = u.getLastPathSegment();
        if (nom == null) nom = "livre";
        nom = nom.substring(nom.lastIndexOf('/') + 1);
        if (!nom.matches(".*\\.[A-Za-z0-9]{2,8}$")) {
            String type = null;
            try { type = ctx.getContentResolver().getType(u); } catch (RuntimeException e) { /* sans type non plus */ }
            String ext = EXTENSIONS.get(type);
            if (ext != null) nom += ext;
        }
        return new JSObject().put("nom", nom).put("taille", taille);
    }
}
