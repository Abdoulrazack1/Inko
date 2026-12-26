package app.inko.mobile;

import android.content.Intent;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Raccourcis de l'icône de lancement (audit IX/P3.5).
 *
 * Un appui long sur l'icône d'Inko ne montrait RIEN. Les raccourcis PWA
 * existaient déjà — mais ils ne valent que pour le site installé depuis un
 * navigateur ; Android ne les lit pas dans l'APK. Il faut les déclarer une
 * seconde fois, en XML.
 *
 * ── Pourquoi la page est DEMANDÉE et non poussée ────────────
 *
 * Le premier réflexe est de faire naviguer le WebView depuis `onCreate`. Mais
 * à cet instant la page n'est pas chargée : la navigation part dans le vide, ou
 * se fait écraser par le chargement qui suit. Ajouter un délai marche « la
 * plupart du temps » — c'est-à-dire pas sur un téléphone lent, celui-là même
 * où le raccourci sert le plus.
 *
 * Le sens est donc inversé : Android dépose l'intention, et la PAGE vient la
 * chercher quand elle est prête. Elle ne peut pas arriver trop tôt.
 *
 * L'intention est CONSOMMÉE à la lecture : sans ça, revenir à l'accueil et
 * recharger renverrait indéfiniment sur la page du raccourci, et l'utilisateur
 * se croirait bloqué.
 */
@CapacitorPlugin(name = "InkoRaccourcis")
public class RaccourcisPlugin extends Plugin {

    static final String EXTRA = "inko_page";
    /** Chemin complet déposé par une notification (VeilleWorker). */
    static final String EXTRA_LIEN = "inko_lien";

    /** Déposée par l'intention de lancement, retirée à la première lecture. */
    private static volatile String enAttente = null;

    /** Le greffon de la page ouverte, pour la prévenir ; nul tant qu'aucune n'est là. */
    private static volatile RaccourcisPlugin ici = null;

    @Override
    public void load() { ici = this; }

    @Override
    protected void handleOnDestroy() { if (ici == this) ici = null; }

    /**
     * Inko tournait déjà : la page est chargée, elle ne redemandera rien d'elle-même.
     * On ne lui donne pas la page, on lui dit de venir la chercher : un seul chemin.
     */
    static void deposerEtPrevenir(Intent intent) {
        deposer(intent);
        RaccourcisPlugin p = ici;
        if (enAttente != null && p != null) p.notifyListeners("demande", new JSObject());
    }

    static void deposer(Intent intent) {
        if (intent == null) return;

        // MOB-38 — la réponse d'un service de suivi. Rouverte depuis les
        // applications récentes, Android rejoue la même intention : elle a
        // déjà servi.
        if (Intent.ACTION_VIEW.equals(intent.getAction())) {
            if ((intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
            String page = retourDeSuivi(intent.getDataString());
            if (page != null) enAttente = page;
            return;
        }

        // P3.5 — texte partagé depuis une autre application. On lit une
        // recommandation dans une discussion, on partage le titre, et la
        // recherche s'ouvre dessus : c'est tout l'intérêt, comparé à le
        // recopier à la main sur un clavier de téléphone.
        if (Intent.ACTION_SEND.equals(intent.getAction())) {
            String texte = intent.getStringExtra(Intent.EXTRA_TEXT);
            // FEA-24 — un LIEN partagé (le cas du navigateur : Chrome met
            // l'adresse seule dans EXTRA_TEXT, le titre dans EXTRA_SUBJECT).
            // Il passe entier : la recherche reconnaît une page de série et
            // l'ouvre directement. Le titre l'accompagne pour le cas où le
            // lien ne vient d'aucune source connue — on cherche alors le titre.
            java.util.regex.Matcher url = texte == null ? null
                    : java.util.regex.Pattern.compile("https?://\\S{1,400}").matcher(texte);
            if (url != null && url.find()) {
                String sujet = intent.getStringExtra(Intent.EXTRA_SUBJECT);
                String titre = sujet != null ? sujet.trim()
                        : texte.replace(url.group(), " ").split("\r?\n", 2)[0].trim();
                if (titre.length() > 120) titre = titre.substring(0, 120);
                enAttente = "recherche.html?q=" + java.net.URLEncoder.encode(url.group(),
                        java.nio.charset.StandardCharsets.UTF_8)
                        + (titre.isEmpty() ? "" : "&titre=" + java.net.URLEncoder.encode(titre,
                        java.nio.charset.StandardCharsets.UTF_8));
                return;
            }
            if (texte != null) {
                // Borné : un partage peut contenir un article entier, et une
                // recherche sur trois mille caractères ne rendra jamais rien.
                // La première ligne porte le titre dans presque tous les cas.
                String premiere = texte.split("\r?\n", 2)[0].trim();
                if (premiere.length() > 120) premiere = premiere.substring(0, 120);
                if (!premiere.isEmpty()) {
                    enAttente = "recherche.html?q=" + java.net.URLEncoder.encode(premiere,
                            java.nio.charset.StandardCharsets.UTF_8);
                    return;
                }
            }
        }

        // Deux sources, deux formes. Le raccourci d'icône désigne une PAGE
        // (« bibliotheque.html ») ; une notification désigne un CHEMIN complet
        // avec ses paramètres (« /chapitre.html?manga=...&chapter=... »).
        // Les valider pareil rejetterait l'un ou laisserait passer l'autre.
        String lien = intent.getStringExtra(EXTRA_LIEN);
        if (lien != null && lien.startsWith("/") && !lien.startsWith("//")
                // Le tiret est placé EN DERNIER dans la classe : il n'y a alors
                // rien à échapper, et `"\-"` est justement un échappement
                // illégal en Java (contrairement aux regex écrites en JS).
                && lien.matches("/[A-Za-z0-9_./?=&%-]*")) {
            enAttente = lien.substring(1);
            return;
        }

        String page = intent.getStringExtra(EXTRA);
        if (page == null || page.isEmpty()) return;
        // Le raccourci vient de NOTRE manifeste, mais une application tierce
        // peut fabriquer la même intention. On n'accepte donc qu'un nom de
        // fichier simple : ni chemin, ni schéma, ni hôte. Un seul paramètre
        // admis parmi deux, nommés : `?reprendre=1`, celui du raccourci
        // « Reprendre » (FEA-24) — la page le remplace par la dernière planche
        // (FEA-16) — et `?invite=1`, celui de « Prêter » (PLT-13). Une
        // intention tierce peut donc au pire poser le mode invité, qui ne fait
        // que suspendre l'écriture de l'historique.
        if (!page.matches("[A-Za-z0-9_-]+\\.html(\\?(reprendre|invite)=1)?")) return;
        enAttente = page;
    }

    /**
     * inko://suivi-retour?code=…&state=… → la page qui termine la connexion, ou
     * nul. N'importe quel site peut ouvrir cette adresse : on n'en garde que
     * trois paramètres sans caractère spécial, et la page refuse un état
     * qu'elle n'a pas demandé.
     */
    static String retourDeSuivi(String adresse) {
        if (adresse == null || adresse.length() > 8192) return null;
        return adresse.matches("inko://suivi-retour/?\\?(?:(?:code|state|error|error_description)=[A-Za-z0-9_.~%+-]*&?){1,4}")
                ? "suivi-retour.html" + adresse.substring(adresse.indexOf('?')) : null;
    }

    @PluginMethod
    public void pageDemandee(PluginCall call) {
        JSObject r = new JSObject();
        r.put("page", enAttente);
        enAttente = null;   // consommée : un rechargement ne doit pas la rejouer
        call.resolve(r);
    }
}
