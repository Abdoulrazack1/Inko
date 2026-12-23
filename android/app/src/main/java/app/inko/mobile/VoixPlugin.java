package app.inko.mobile;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.Voice;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONException;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Le passage entre la page et la voix (ROM-07). Côté page : voix.js.
 *
 * La page confie un chapitre, puis ceux d'après ; {@link VoixService} parle et
 * lui dit où il en est. Écran éteint, elle n'est prévenue qu'à chaque
 * paragraphe : le mot à mot ne sert qu'à ce qui se voit.
 */
@CapacitorPlugin(name = "InkoVoix")
public class VoixPlugin extends Plugin {

    private static volatile VoixPlugin vivant;
    private static volatile boolean visible;
    private TextToSpeech essai;

    @Override public void load() { vivant = this; visible = true; }
    @Override protected void handleOnResume() { visible = true; VoixService s = VoixService.vivant; if (s != null) s.surLeFil(s::raconter); }
    @Override protected void handleOnPause() { visible = false; }
    @Override protected void handleOnDestroy() {
        if (vivant == this) { vivant = null; visible = false; }
        if (essai != null) { essai.shutdown(); essai = null; }
    }

    static boolean regardee() { return visible; }
    static SharedPreferences prefs(Context ctx) { return ctx.getSharedPreferences("inko_voix", Context.MODE_PRIVATE); }

    static void dire(String etat, String chapitre, int idx, int position, String raison) {
        VoixPlugin p = vivant;
        if (p != null) p.notifyListeners("voix", ou(etat, chapitre, idx, position).put("raison", raison));
    }
    private static JSObject ou(String etat, String chapitre, int idx, int position) {
        return new JSObject().put("etat", etat).put("chapitre", chapitre).put("idx", idx).put("position", position);
    }

    // ── Lire ────────────────────────────────────────────────

    @PluginMethod
    public void lire(PluginCall call) {
        VoixService.Demande d = new VoixService.Demande();
        try { d.chapitre = chapitre(call); } catch (JSONException e) { call.reject("Texte illisible"); return; }
        if (d.chapitre.textes.length == 0) { call.reject("Rien à lire"); return; }
        d.idx = call.getInt("idx", 0);
        d.position = call.getInt("position", 0);
        d.livre = call.getString("livre", "");
        d.couverture = call.getString("couverture", "");
        d.cle = Widgets.cleValide(call.getString("cle", "")) ? call.getString("cle", "") : "";
        d.agent = call.getString("agent", "");
        d.reglages = reglages(call);
        try { VoixService.lire(getContext(), d); call.resolve(); }
        catch (IllegalStateException e) { call.reject("Android n’a pas laissé la voix démarrer"); }   // application passée derrière entre-temps
    }

    /** Le chapitre d'après ; sans `id`, il n'y en a pas d'autre. */
    @PluginMethod
    public void ajouter(PluginCall call) {
        final FileVoix.Chapitre c;
        try { c = call.getString("id", "").isEmpty() ? null : chapitre(call); } catch (JSONException e) { call.reject("Texte illisible"); return; }
        service(call, s -> s.ajouter(c));
    }

    @PluginMethod
    public void commande(PluginCall call) { final String nom = call.getString("nom", ""); service(call, s -> s.faire(nom)); }

    @PluginMethod
    public void regler(PluginCall call) { final VoixService.Reglages r = reglages(call); service(call, s -> s.regler(r)); }

    @PluginMethod
    public void minuter(PluginCall call) { final int m = call.getInt("minutes", 0); service(call, s -> s.minuter(m)); }

    /** Où en est la voix ; ou, si elle s'est tue sans la page, où elle s'était arrêtée. */
    @PluginMethod
    public void etat(PluginCall call) {
        VoixService s = VoixService.vivant;
        if (s != null && !VoixService.ARRET.equals(s.etat())) {
            s.surLeFil(s::raconter);
            call.resolve(new JSObject().put("etat", s.etat()));
            return;
        }
        SharedPreferences p = prefs(getContext());
        JSObject r = ou(VoixService.ARRET, p.getString("chapitre", ""), p.getInt("idx", 0), p.getInt("position", 0)).put("t", p.getLong("t", 0));
        p.edit().clear().apply();
        call.resolve(r);
    }

    private interface Geste { void sur(VoixService s); }
    private void service(PluginCall call, Geste g) {
        VoixService s = VoixService.vivant;
        if (s != null) s.surLeFil(() -> g.sur(s));
        call.resolve(new JSObject().put("ok", s != null));
    }

    private static FileVoix.Chapitre chapitre(PluginCall call) throws JSONException {
        JSArray a = call.getArray("textes");
        List<String> l = new ArrayList<>();
        if (a != null) for (int i = 0; i < a.length(); i++) l.add(a.getString(i));
        return new FileVoix.Chapitre(call.getString("id", ""), call.getString("titre", ""), l.toArray(new String[0]));
    }

    private static VoixService.Reglages reglages(PluginCall call) {
        VoixService.Reglages r = new VoixService.Reglages();
        r.langue = call.getString("langue", "fr");
        r.voix = call.getString("voix", "");
        // En centièmes : `getFloat` rend `null` pour un nombre entier.
        r.vitesse = Math.max(50, Math.min(300, call.getInt("vitesse", 100))) / 100f;
        r.hauteur = Math.max(50, Math.min(200, call.getInt("hauteur", 100))) / 100f;
        return r;
    }

    // ── Les voix du téléphone ───────────────────────────────

    /** Celles qui parlent cette langue et qui sont déjà là. */
    @PluginMethod
    public void voix(PluginCall call) {
        final String langue = VoixService.pays(call.getString("langue", "fr")).getLanguage();
        new Handler(Looper.getMainLooper()).post(() -> {
            if (essai != null) essai.shutdown();
            final TextToSpeech[] t = new TextToSpeech[1];
            essai = t[0] = new TextToSpeech(getContext(), statut -> new Handler(Looper.getMainLooper()).post(() -> {
                JSArray l = new JSArray();
                Set<Voice> toutes = statut == TextToSpeech.SUCCESS && essai == t[0] ? t[0].getVoices() : null;
                Voice defaut = toutes == null ? null : t[0].getDefaultVoice();
                if (toutes != null) for (Voice v : toutes) {
                    if (!installee(v) || !v.getLocale().getLanguage().equals(langue)) continue;
                    l.put(new JSObject().put("voiceURI", v.getName()).put("lang", v.getLocale().toLanguageTag())
                            .put("pays", v.getLocale().getDisplayCountry()).put("localService", !v.isNetworkConnectionRequired())
                            .put("qualite", v.getQuality()).put("default", v.equals(defaut)));
                }
                if (essai == t[0]) { essai.shutdown(); essai = null; }
                call.resolve(new JSObject().put("voix", l));
            }));
        });
    }

    /** Les réglages d'Android où l'on ajoute une voix. */
    @PluginMethod
    public void installer(PluginCall call) {
        Activity a = getActivity();
        try { a.startActivity(new Intent(TextToSpeech.Engine.ACTION_INSTALL_TTS_DATA).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); call.resolve(); }
        catch (ActivityNotFoundException e) { call.reject("Aucun moteur vocal sur ce téléphone"); }
    }

    private static boolean installee(Voice v) {
        return v != null && v.getLocale() != null && (v.getFeatures() == null || !v.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED));
    }

    /** La voix choisie si elle est encore là et parle la langue ; sinon celle du téléphone pour cette langue. */
    static boolean poserVoix(TextToSpeech tts, String langue, String nom) {
        Locale l = VoixService.pays(langue);
        Set<Voice> toutes = nom.isEmpty() ? null : tts.getVoices();
        if (toutes != null) for (Voice v : toutes)
            if (nom.equals(v.getName()) && installee(v) && v.getLocale().getLanguage().equals(l.getLanguage())) return tts.setVoice(v) == TextToSpeech.SUCCESS;
        return tts.setLanguage(l) >= TextToSpeech.LANG_AVAILABLE;
    }
}
