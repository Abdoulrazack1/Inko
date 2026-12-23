package app.inko.mobile;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONException;

import java.io.File;
import java.io.IOException;
import java.util.List;

/**
 * Le passage entre la page et le téléchargement en tâche de fond (DL-07).
 *
 * La page confie des chapitres et vient chercher ceux qui sont finis ; elle ne
 * télécharge plus rien. Entre les deux, {@link TelechargementWorker} travaille,
 * qu'elle soit ouverte ou non. Côté page : dl-fond.js.
 */
@CapacitorPlugin(name = "InkoFond")
public class TelechargementPlugin extends Plugin {

    private static volatile TelechargementPlugin vivant;
    static volatile boolean visible;

    @Override
    public void load() { vivant = this; visible = true; }

    @Override
    protected void handleOnResume() { visible = true; }

    @Override
    protected void handleOnPause() { visible = false; }

    @Override
    protected void handleOnDestroy() { if (vivant == this) { vivant = null; visible = false; } }

    static void avancer(FileFond.Travail t, int faites, int total) {
        TelechargementPlugin p = vivant;
        if (p != null) p.notifyListeners("progression", new JSObject().put("nom", t.nom).put("faits", faites).put("total", total));
    }

    /** Quelque chose a changé : à la page de redemander l'état. */
    static void prevenir() {
        TelechargementPlugin p = vivant;
        if (p != null) p.notifyListeners("change", new JSObject());
    }

    private FileFond file() { return TelechargementWorker.file(getContext()); }

    @PluginMethod
    public void confier(PluginCall call) {
        FileFond.Travail t = new FileFond.Travail();
        t.nom = call.getString("nom");
        t.id = call.getString("id", "");
        t.info = call.getString("info", "{}");
        t.titre = call.getString("titre", "");
        t.base = call.getString("base", "");
        t.relais = call.getString("relais", "");
        t.seul = Boolean.TRUE.equals(call.getBoolean("seul", false));
        try {
            t.urls.addAll(textes(call.getArray("urls")));
            if (t.urls.isEmpty()) { call.reject("Aucune page"); return; }
            for (String u : t.urls) if (!u.startsWith("https://") && !u.startsWith("http://")) { call.reject("Adresse refusée"); return; }
            file().deposer(t);
            call.resolve();
        } catch (IOException | JSONException e) {
            call.reject(e.getMessage());
        }
    }

    /** Les règles d'abord, le départ ensuite. Un travail déjà lancé avec les mêmes règles continue. */
    @PluginMethod
    public void demarrer(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences p = TelechargementWorker.prefs(ctx);
        String avant = regles(p);
        SharedPreferences.Editor e = p.edit();
        for (String cle : new String[] { "wifi", "secteur", "forcer" }) {
            Boolean v = call.getBoolean(cle, null);
            if (v != null) e.putBoolean(cle, v);
        }
        for (String cle : new String[] { "plage", "agent", "jeton" }) {
            String v = call.getString(cle, null);
            if (v != null) e.putString(cle, v);
        }
        e.apply();
        if (!avant.equals(regles(p)) || !TelechargementWorker.signaler()) TelechargementWorker.programmer(ctx, false);
        call.resolve();
    }

    private static String regles(SharedPreferences p) {
        return p.getBoolean("wifi", false) + "/" + p.getBoolean("secteur", false) + "/" + p.getBoolean("forcer", false) + "/" + p.getString("plage", "");
    }

    @PluginMethod
    public void pause(PluginCall call) {
        TelechargementWorker.mettreEnPause(getContext(), Boolean.TRUE.equals(call.getBoolean("actif", true)));
        call.resolve();
    }

    /** Où en est la file. `pause` manque tant que personne n'y a touché. */
    @PluginMethod
    public void etat(PluginCall call) {
        FileFond file = file();
        SharedPreferences p = TelechargementWorker.prefs(getContext());
        JSArray travaux = new JSArray();
        for (String nom : file.ordre()) {
            FileFond.Travail t = file.lire(nom);
            if (t == null) continue;
            int faits = 0;
            for (File f : file.pages(nom, t.urls.size())) if (f != null) faits++;
            FileFond.Echec e = file.echec(nom);
            travaux.put(new JSObject().put("nom", nom).put("id", t.id).put("info", t.info)
                    .put("total", t.urls.size()).put("faits", faits)
                    .put("fini", file.fini(nom)).put("absentes", file.absentes(nom))
                    .put("essais", e.essais).put("bloque", e.bloque()).put("message", e.message));
        }
        JSObject o = new JSObject().put("travaux", travaux)
                .put("actif", TelechargementWorker.actif()).put("plein", TelechargementWorker.plein)
                .put("libre", getContext().getFilesDir().getUsableSpace());
        if (TelechargementWorker.courant != null) o.put("courant", TelechargementWorker.courant);
        if (p.contains("pause")) o.put("pause", p.getBoolean("pause", false));
        call.resolve(o);
    }

    /** Un chapitre fini : ses adresses, ses fichiers (vide = page absente), son poids. */
    @PluginMethod
    public void lire(PluginCall call) {
        String nom = call.getString("nom", "");
        FileFond file = file();
        FileFond.Travail t = file.lire(nom);
        if (t == null) { call.reject("Chapitre inconnu"); return; }
        JSArray urls = new JSArray(), fichiers = new JSArray();
        for (String u : t.urls) urls.put(u);
        for (File f : file.pages(nom, t.urls.size())) fichiers.put(f == null ? "" : Uri.fromFile(f).toString());
        call.resolve(new JSObject().put("urls", urls).put("fichiers", fichiers).put("octets", file.octets(nom)));
    }

    /** La page a pris note : la file oublie, les images restent. */
    @PluginMethod
    public void oublier(PluginCall call) { file().oublier(call.getString("nom", "")); call.resolve(); }

    /** Retiré de la file avant la fin : les images partent aussi. */
    @PluginMethod
    public void effacer(PluginCall call) {
        try {
            for (String nom : textes(call.getArray("noms"))) file().effacer(nom);
            call.resolve();
        } catch (JSONException e) { call.reject(e.getMessage()); }
    }

    @PluginMethod
    public void ordonner(PluginCall call) {
        try {
            file().ordonner(textes(call.getArray("noms")));
            call.resolve();
        } catch (IOException | JSONException e) { call.reject(e.getMessage()); }
    }

    private static List<String> textes(JSArray a) throws JSONException { return a == null ? java.util.Collections.<String>emptyList() : a.<String>toList(); }
}
