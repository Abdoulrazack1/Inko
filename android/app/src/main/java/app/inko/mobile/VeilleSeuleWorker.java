package app.inko.mobile;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Log;

import androidx.annotation.NonNull;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.concurrent.TimeUnit;

/**
 * Nouveaux chapitres sans PC, application fermée (MOB-29).
 *
 * {@link VeilleWorker} lit ce que le hub a déjà trouvé. Sans hub, il faut
 * chercher : c'est le travail de `veille-fond.js`, que ce travailleur ouvre dans
 * une page invisible ({@link PageDeFond}). Ce qui est dû, et ce qui mérite une
 * annonce, se décide là-bas, avec les règles du hub ; ici, on montre.
 */
public class VeilleSeuleWorker extends Worker {

    static final String TRAVAIL = "inko-veille-seule";
    static final String CLE_ACTIVE = "seule";
    static final String CLE_ESSAI = "seule_essai";
    private static final long HEURES = 4;      // la page saute ce qui n'est pas encore dû
    private static final long MINUTES = 9;     // Android coupe à dix

    private volatile PageDeFond page;

    public VeilleSeuleWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    static void programmer(Context ctx, boolean wifi, boolean change) {
        Constraints c = new Constraints.Builder()
                .setRequiredNetworkType(wifi ? NetworkType.UNMETERED : NetworkType.CONNECTED)
                .setRequiresBatteryNotLow(true)
                .build();
        PeriodicWorkRequest r = new PeriodicWorkRequest.Builder(VeilleSeuleWorker.class, HEURES, TimeUnit.HOURS)
                .setConstraints(c)
                .setInitialDelay(1, TimeUnit.HOURS)   // on vient d'ouvrir l'application : elle a déjà cherché
                .build();
        WorkManager.getInstance(ctx).enqueueUniquePeriodicWork(TRAVAIL, change ? ExistingPeriodicWorkPolicy.UPDATE : ExistingPeriodicWorkPolicy.KEEP, r);
    }

    /** Pour l'essai sur émulateur : un passage dans quelques secondes. */
    static void essayer(Context ctx) {
        WorkManager.getInstance(ctx).enqueueUniqueWork(TRAVAIL + "-essai", ExistingWorkPolicy.REPLACE,
                new OneTimeWorkRequest.Builder(VeilleSeuleWorker.class).setInitialDelay(8, TimeUnit.SECONDS).build());
    }

    @NonNull
    @Override
    public Result doWork() {
        Context ctx = getApplicationContext();
        SharedPreferences p = ctx.getSharedPreferences(VeilleWorker.PREFS, Context.MODE_PRIVATE);
        // Application à l'écran : c'est elle qui cherche, et la cloche se voit.
        if (!p.getBoolean(CLE_ACTIVE, false) || MainActivity.visible) return Result.success();
        try {
            Tls13.installer();
            page = new PageDeFond(ctx, "fond/veille.html", p.getString(CLE_ESSAI, null));
            String rendu = page.attendre(MINUTES);
            if (rendu == null) return Result.success();   // trop long, ou arrêtée : le prochain passage reprendra
            JSONObject o = new JSONObject(rendu);
            Log.i("Inko", "Veille sans PC : " + o.optInt("vues", 0) + " vues, " + o.optInt("echecs", 0) + " en échec" + (o.has("erreur") ? ", " + o.optString("erreur") : ""));
            if (o.optBoolean("pc", false)) {
                arreter(ctx);
                return Result.success();
            }
            annoncer(ctx, o.optJSONArray("annonces"));
            return Result.success();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return Result.success();
        } catch (JSONException e) {
            Log.w("Inko", "Veille sans PC : réponse illisible", e);
            return Result.success();
        }
    }

    @Override
    public void onStopped() {
        PageDeFond p = page;
        if (p != null) p.arreter();
    }

    static void arreter(Context ctx) {
        WorkManager.getInstance(ctx).cancelUniqueWork(TRAVAIL);
        ctx.getSharedPreferences(VeilleWorker.PREFS, Context.MODE_PRIVATE).edit().remove(CLE_ACTIVE).remove(CLE_ESSAI).apply();
    }

    private static void annoncer(Context ctx, JSONArray annonces) {
        if (annonces == null) return;
        // De la plus ancienne à la plus récente, comme elles sont arrivées.
        for (int i = annonces.length() - 1; i >= 0; i--) {
            JSONObject a = annonces.optJSONObject(i);
            if (a == null) continue;
            String titre = a.optString("titre", "Inko"), corps = a.optString("corps", ""), lien = a.optString("lien", "");
            // Le même chapitre garde le même numéro : une annonce refaite remplace la première.
            VeilleWorker.afficher(ctx, lien.hashCode(), titre, corps, lien);
            if ("new_chapter".equals(a.optString("type", ""))) WidgetNouveautes.annoncer(ctx, titre, corps, lien);
        }
    }
}
