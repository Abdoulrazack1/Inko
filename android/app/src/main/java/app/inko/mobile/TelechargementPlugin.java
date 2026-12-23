package app.inko.mobile;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.provider.DocumentsContract;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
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
        JSArray urls = new JSArray();
        for (String u : t.urls) urls.put(u);
        call.resolve(fichiers(nom, t.urls.size()).put("urls", urls));
    }

    /** Où sont les pages : dans l'application, ou dans le CBZ du dossier choisi. */
    private JSObject fichiers(String nom, int total) {
        FileFond file = file();
        JSArray ou = new JSArray();
        Cbz.Repere r = Rangement.lire(getContext(), nom);
        if (r != null) for (int i = 0; i < r.pages.size(); i++) ou.put(r.pages.get(i) == null ? "" : "cbz:" + nom + "/" + i);
        else for (File f : file.pages(nom, total)) ou.put(f == null ? "" : Uri.fromFile(f).toString());
        return new JSObject().put("fichiers", ou).put("octets", r != null ? r.octets() : file.octets(nom)).put("range", r != null);
    }

    /** La page a pris note : la file oublie, les images restent. */
    @PluginMethod
    public void oublier(PluginCall call) { file().oublier(call.getString("nom", "")); call.resolve(); }

    /** Retiré de la file avant la fin : les images partent aussi. */
    @PluginMethod
    public void effacer(PluginCall call) {
        try {
            for (String nom : textes(call.getArray("noms"))) { file().effacer(nom); Rangement.effacer(getContext(), nom); }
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

    // ── DL-06 : le dossier choisi ───────────────────────────

    @PluginMethod
    public void dossier(PluginCall call) { call.resolve(decrireDossier()); }

    private JSObject decrireDossier() {
        Context ctx = getContext();
        JSObject o = new JSObject().put("choisi", Rangement.arbre(ctx) != null).put("carte", Rangement.surCarte(ctx));
        String nom = Rangement.nom(ctx);
        if (nom != null) o.put("nom", nom);   // absent : carte retirée, ou accès révoqué
        return o;
    }

    @PluginMethod
    public void choisirDossier(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        Uri avant = Rangement.arbre(getContext());
        // Sans choix d'avant, l'explorateur s'ouvrait sur « Récents », où aucun dossier ne se choisit.
        i.putExtra(DocumentsContract.EXTRA_INITIAL_URI, avant != null ? avant : DocumentsContract.buildDocumentUri(Rangement.STOCKAGE, "primary:"));
        try { startActivityForResult(call, i, "dossierChoisi"); }
        catch (ActivityNotFoundException e) { call.reject("Aucun explorateur de fichiers", "explorateur"); }   // certaines télévisions
    }

    @ActivityCallback
    private void dossierChoisi(PluginCall call, ActivityResult r) {
        if (call == null) return;
        Uri arbre = r.getResultCode() == Activity.RESULT_OK && r.getData() != null ? r.getData().getData() : null;
        try {
            if (arbre != null) Rangement.choisir(getContext(), arbre);
            call.resolve(decrireDossier().put("annule", arbre == null));
        } catch (SecurityException e) { call.reject("Accès au dossier refusé", "refus"); }
    }

    @PluginMethod
    public void renoncerDossier(PluginCall call) { Rangement.renoncer(getContext()); call.resolve(decrireDossier()); }

    /** Un chapitre déjà dans l'application, à sortir vers le dossier. */
    @PluginMethod
    public void ranger(PluginCall call) {
        String nom = call.getString("nom", "");
        int total = call.getInt("total", 0);
        Rangement.ranger(getContext(), file(), nom, call.getString("info", "{}"), total);
        call.resolve(fichiers(nom, total));
    }

    /** Combien de pages manquent vraiment : le CBZ a pu être déplacé, la carte retirée. */
    @PluginMethod
    public void verifier(PluginCall call) {
        String nom = call.getString("nom", "");
        int total = call.getInt("total", 0), manquantes = 0;
        if (Rangement.lire(getContext(), nom) != null) {
            if (!Rangement.present(getContext(), nom)) manquantes = total;
        } else for (File f : file().pages(nom, total)) if (f == null) manquantes++;
        call.resolve(new JSObject().put("manquantes", manquantes));
    }

    private static List<String> textes(JSArray a) throws JSONException { return a == null ? java.util.Collections.<String>emptyList() : a.<String>toList(); }
}
