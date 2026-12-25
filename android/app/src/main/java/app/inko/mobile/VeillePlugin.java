package app.inko.mobile;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;

import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.concurrent.TimeUnit;

/**
 * Pilote la veille de nouveaux chapitres — la variante SANS Firebase.
 *
 * La page connaît l'adresse du hub et le jeton d'appareil ; le travailleur en
 * arrière-plan, non — il tourne quand l'application est fermée, sans WebView,
 * sans `localStorage`. Ce greffon fait le passage : la page dépose, Java lit.
 *
 * ── Le jeton est rangé où, exactement ───────────────────────
 *
 * Dans les `SharedPreferences` privées de l'application : lisibles par elle
 * seule, effacées à la désinstallation, et exclues des sauvegardes
 * (`allowBackup=false` — un jeton restauré sur un AUTRE téléphone serait un
 * défaut de sécurité, et c'est déjà la position tenue pour l'appairage).
 *
 * ── Quinze minutes, et pas moins ────────────────────────────
 *
 * C'est le minimum imposé par `WorkManager`. Le demander plus court ne le rend
 * pas plus court : Android l'aligne en silence. Autant l'écrire honnêtement.
 * Et c'est amplement suffisant — un chapitre n'est pas une urgence, et un
 * réveil toutes les cinq minutes se paierait en batterie pour une information
 * qui peut attendre.
 */
@CapacitorPlugin(name = "InkoVeille")
public class VeillePlugin extends Plugin {

    private static final String TRAVAIL = "inko-veille-chapitres";

    @PluginMethod
    public void configurer(PluginCall call) {
        String url = call.getString("url", null);
        String jeton = call.getString("jeton", null);
        if (url == null || jeton == null) {
            call.reject("url et jeton requis");
            return;
        }
        Context ctx = getContext();
        SharedPreferences p = ctx.getSharedPreferences(VeilleWorker.PREFS, Context.MODE_PRIVATE);
        // MAJ-04 : « seulement en Wi-Fi ». Absent, on garde le choix d'avant.
        boolean avant = p.getBoolean(VeilleWorker.CLE_WIFI, false);
        boolean wifi = Boolean.TRUE.equals(call.getBoolean("wifi", avant));
        SharedPreferences.Editor e = p.edit()
                .putBoolean(VeilleWorker.CLE_WIFI, wifi)
                .putString(VeilleWorker.CLE_URL, url.replaceAll("/+$", ""))
                .putString(VeilleWorker.CLE_JETON, jeton);

        // Le repère de dernière notification vue n'est posé QU'À LA PREMIÈRE
        // configuration. Le réinitialiser à chaque appel ferait rejaillir tout
        // l'historique en notifications dès qu'on rouvre les réglages.
        if (!p.contains(VeilleWorker.CLE_DERNIER)) {
            // On part de « rien de neuf » plutôt que de zéro : au premier
            // branchement, l'utilisateur ne veut pas recevoir les trente
            // notifications déjà lues sur le PC.
            e.putInt(VeilleWorker.CLE_DERNIER, call.getInt("depuisId", 0));
        }
        e.apply();

        Constraints c = new Constraints.Builder()
                // Sans réseau, ce travail ne peut rien faire : le laisser
                // s'exécuter quand même réveillerait le téléphone pour échouer.
                // Un réseau « non limité » est le Wi-Fi, sauf celui qu'un autre
                // téléphone partage : lui aussi consomme un forfait.
                .setRequiredNetworkType(wifi ? NetworkType.UNMETERED : NetworkType.CONNECTED)
                .build();

        PeriodicWorkRequest r = new PeriodicWorkRequest.Builder(
                VeilleWorker.class, 15, TimeUnit.MINUTES)
                .setConstraints(c)
                .build();

        // KEEP et non REPLACE : rouvrir les réglages ne doit pas remettre le
        // compteur de période à zéro. Avec REPLACE, quelqu'un qui consulte ses
        // réglages tous les quarts d'heure ne recevrait JAMAIS de notification,
        // le travail repartant de zéro à chaque fois.
        // UPDATE quand la condition change : elle s'applique tout de suite, et
        // la période en cours continue.
        WorkManager.getInstance(ctx).enqueueUniquePeriodicWork(
                TRAVAIL, wifi == avant ? ExistingPeriodicWorkPolicy.KEEP : ExistingPeriodicWorkPolicy.UPDATE, r);

        JSObject o = new JSObject();
        o.put("actif", true);
        o.put("wifi", wifi);
        o.put("intervalleMinutes", 15);
        call.resolve(o);
    }

    /** MOB-29 : sans PC, le téléphone cherche lui-même, quelques fois par jour. */
    @PluginMethod
    public void configurerSeule(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences p = ctx.getSharedPreferences(VeilleWorker.PREFS, Context.MODE_PRIVATE);
        boolean avant = p.getBoolean(VeilleWorker.CLE_WIFI, false);
        boolean wifi = Boolean.TRUE.equals(call.getBoolean("wifi", avant));
        SharedPreferences.Editor e = p.edit().putBoolean(VeilleWorker.CLE_WIFI, wifi).putBoolean(VeilleSeuleWorker.CLE_ACTIVE, true);
        // Un serveur d'essai, sur une compilation de débogage et nulle part ailleurs.
        String essai = (ctx.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0 ? call.getString("essai", null) : null;
        if (essai != null) e.putString(VeilleSeuleWorker.CLE_ESSAI, essai);
        e.apply();
        VeilleSeuleWorker.programmer(ctx, wifi, wifi != avant);
        if (essai != null) VeilleSeuleWorker.essayer(ctx);
        JSObject o = new JSObject();
        o.put("actif", true);
        o.put("wifi", wifi);
        call.resolve(o);
    }

    @PluginMethod
    public void arreter(PluginCall call) {
        Context ctx = getContext();
        VeilleSeuleWorker.arreter(ctx);
        WorkManager.getInstance(ctx).cancelUniqueWork(TRAVAIL);
        // Le jeton part avec : garder un jeton d'appareil pour un service
        // désactivé n'a aucune utilité, et tout secret conservé sans raison est
        // un secret de trop.
        // Le repère aussi : réactivée dans un mois, la veille repart d'alors.
        ctx.getSharedPreferences(VeilleWorker.PREFS, Context.MODE_PRIVATE)
                .edit().remove(VeilleWorker.CLE_JETON).remove(VeilleWorker.CLE_DERNIER).apply();
        call.resolve();
    }

    @PluginMethod
    public void etat(PluginCall call) {
        SharedPreferences p = getContext()
                .getSharedPreferences(VeilleWorker.PREFS, Context.MODE_PRIVATE);
        JSObject o = new JSObject();
        o.put("configure", p.getString(VeilleWorker.CLE_JETON, null) != null);
        o.put("seule", p.getBoolean(VeilleSeuleWorker.CLE_ACTIVE, false));
        o.put("dernierId", p.getInt(VeilleWorker.CLE_DERNIER, 0));
        o.put("wifi", p.getBoolean(VeilleWorker.CLE_WIFI, false));
        call.resolve(o);
    }
}
