package app.inko.mobile;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Le pont qui alimente les widgets (P3.5, PLT-12).
 *
 * La page pousse ce qu'elle sait ; le widget le peint. C'est tout — et c'est
 * délibérément asymétrique : le widget ne demande jamais rien, parce qu'il peut
 * être réveillé alors qu'aucune page n'existe pour lui répondre.
 *
 * ── Ce qui est stocké, et ce qui ne l'est pas ───────────────
 *
 * Des titres, des chemins et de petites couvertures, dans l'espace PRIVÉ de
 * l'application : aucune autre ne peut les lire. Ce que quelqu'un lit en dit
 * long, et un écran d'accueil se voit par-dessus l'épaule. La page n'envoie
 * donc ni lecture privée, ni catégorie cachée, ni série réservée aux adultes.
 */
@CapacitorPlugin(name = "InkoWidget")
public class WidgetPlugin extends Plugin {

    private final ExecutorService reseau = Executors.newSingleThreadExecutor();

    /** La langue choisie dans Inko : les widgets se repeignent si elle change. */
    @PluginMethod
    public void langue(PluginCall call) {
        String code = call.getString("code", "");
        if (code.matches("[a-z]{2}(-[A-Za-z]{2,8})?") && !code.equals(Widgets.prefs(getContext()).getString(Widgets.LANGUE, ""))) {
            Widgets.prefs(getContext()).edit().putString(Widgets.LANGUE, code).apply();
            for (String t : Widgets.TYPES) Widgets.repeindre(getContext(), t);
        }
        call.resolve();
    }

    /** La lecture en cours. Les phrases se composent en peignant : la langue peut changer entre-temps. */
    @PluginMethod
    public void majReprise(PluginCall call) {
        String ch = call.getString("chapitre", "");
        int page = call.getInt("page", 0), pages = call.getInt("pages", 0), pct = call.getInt("pct", 0);
        try {
            JSONObject e = new JSONObject().put("t", call.getString("titre", "")).put("ch", couper(ch, 24)).put("page", page).put("pages", pages)
                    .put("l", call.getString("lien", "")).put("c", call.getString("cle", ""))
                    .put("p", pages > 0 ? Math.round(100f * page / pages) : pct);
            range(call, Widgets.REPRISE, new JSONObject().put("entrees", new JSONArray().put(e)));
        } catch (JSONException x) { call.reject("Données illisibles"); }
    }

    /** Un chapitre vient d'être fini : la nouveauté s'efface, l'objectif avance. */
    @PluginMethod
    public void lu(PluginCall call) {
        try {
            WidgetNouveautes.lu(getContext(), call.getString("serie", ""));
            WidgetObjectif.lu(getContext());
            call.resolve();
        } catch (JSONException x) { call.reject("Données illisibles"); }
    }

    /** La déconnexion, ou un autre profil : l'écran d'accueil ne doit plus rien dire du compte quitté. */
    @PluginMethod
    public void oublier(PluginCall call) { Widgets.toutOublier(getContext()); call.resolve(); }

    /** Les nouveautés, la file ou l'objectif, tels que la page les connaît. */
    @PluginMethod
    public void maj(PluginCall call) {
        String type = call.getString("type", "");
        try {
            if (!Arrays.asList(Widgets.TYPES).contains(type)) throw new JSONException("type");
            range(call, type, new JSONObject(call.getString("donnees", "{}")));
        } catch (JSONException x) { call.reject("Données illisibles"); }
    }

    /**
     * Range, repeint, et répond avec les couvertures qui manquent encore.
     * Les bornes comptent : une RemoteViews trop lourde fait DISPARAÎTRE le
     * widget au lieu de le tronquer. Les liens, eux, se vérifient à l'appui,
     * dans RaccourcisPlugin.
     */
    private void range(PluginCall call, String type, JSONObject d) throws JSONException {
        Context ctx = getContext();
        JSONArray l = Widgets.entrees(d), garde = new JSONArray();
        for (int i = 0; i < Math.min(l.length(), Widgets.ENTREES_MAX); i++) {
            JSONObject e = l.optJSONObject(i);
            if (e == null) continue;
            e.put("t", couper(e.optString("t", ""), 80)).put("s", couper(e.optString("s", ""), 60)).put("l", couper(e.optString("l", ""), 600));
            garde.put(e);
        }
        if (d.has("entrees")) d.put("entrees", garde);
        Widgets.garder(ctx, type, d.toString());

        JSArray manquent = new JSArray();
        for (int i = 0; i < garde.length(); i++) {
            String cle = garde.optJSONObject(i).optString("c", "");
            if (Widgets.cleValide(cle) && !Widgets.image(ctx, cle).exists()) manquent.put(cle);
        }
        call.resolve(new JSObject().put("ok", true).put("manquent", manquent));
    }

    /** Une couverture à aller chercher, puis à peindre partout où elle est citée. */
    @PluginMethod
    public void couverture(PluginCall call) {
        final Context ctx = getContext();
        final String cle = call.getString("cle", ""), url = call.getString("url", ""), agent = call.getString("agent", "");
        reseau.execute(() -> {
            boolean ok = Widgets.citees(ctx).contains(cle) && Widgets.telecharger(ctx, cle, url, agent);
            if (ok) for (String t : Widgets.TYPES) Widgets.repeindre(ctx, t);
            call.resolve(new JSObject().put("ok", ok));
        });
    }

    /** Combien d'exemplaires de chaque sont posés, et si le lanceur sait en poser un sur demande. */
    @PluginMethod
    public void etat(PluginCall call) {
        JSObject o = new JSObject();
        for (String t : Widgets.TYPES) o.put(t, Widgets.ids(getContext(), t).length);
        call.resolve(o.put("surDemande", AppWidgetManager.getInstance(getContext()).isRequestPinAppWidgetSupported()));
    }

    /** Android montre le widget et demande où le poser ; rien ne se fait sans l'accord de la personne. */
    @PluginMethod
    public void poser(PluginCall call) {
        String type = call.getString("type", "");
        boolean ok = Arrays.asList(Widgets.TYPES).contains(type)
                && AppWidgetManager.getInstance(getContext()).requestPinAppWidget(new ComponentName(getContext(), Widgets.classe(type)), null, null);
        call.resolve(new JSObject().put("ok", ok));
    }

    @Override
    protected void handleOnDestroy() { reseau.shutdown(); }

    private static String couper(String s, int max) {
        s = s == null ? "" : s.trim();
        return s.length() <= max ? s : s.substring(0, s.offsetByCodePoints(0, s.codePointCount(0, max - 1))) + "…";
    }
}
