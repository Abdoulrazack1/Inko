package app.inko.mobile;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.net.ConnectivityManager;
import android.os.Build;
import android.os.SystemClock;
import android.util.Log;

import androidx.annotation.NonNull;
import androidx.work.Constraints;
import androidx.work.ExistingWorkPolicy;
import androidx.work.ForegroundInfo;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import app.inko.mihon.Pont;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Calendar;
import java.util.List;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.ReentrantLock;
import okhttp3.Response;

/**
 * Télécharge application fermée (DL-07).
 *
 * La file vivait dans la page : quitter l'application l'arrêtait, et rien ne le
 * disait. Ici, `WorkManager` porte le travail — il le reprend après un
 * redémarrage du téléphone, un réseau perdu ou un processus tué — et une
 * notification montre où il en est, avec de quoi le mettre en pause.
 *
 * Ce qui reste à faire est sur le disque ({@link FileFond}), jamais ici : cette
 * classe peut disparaître entre deux lignes sans rien perdre.
 *
 * ── Les limites d'Android, et ce qu'on en fait ──────────────
 *
 * · Au premier plan (avec notification), un travail dure ce qu'il veut… jusqu'à
 *   six heures par jour depuis Android 15. On s'arrête à cinq, de soi-même :
 *   dépasser ferait tomber l'application.
 * · Relancé depuis l'arrière-plan (au redémarrage), il peut ne pas avoir le
 *   droit de passer au premier plan. Il travaille alors dix minutes, s'arrête,
 *   et `WorkManager` le rappelle.
 */
public class TelechargementWorker extends Worker {

    static final String PREFS = "inko_fond";
    static final String TRAVAIL = "inko-telechargements";
    private static final String CANAL = "telechargements";
    private static final int NOTIF_COURS = 0x1D07, NOTIF_FIN = 0x1D08;
    private static final long PREMIER_PLAN_MAX = 5 * 3600_000L, JOUR = 24 * 3600_000L;

    /** Un seul à la fois : celui qu'on remplace finit d'abord sa page. */
    private static final ReentrantLock TOUR = new ReentrantLock();
    private static final Object GARDE = new Object();
    private static boolean actif, encore;
    /** Ce que la page demande en s'ouvrant : le chapitre en cours. */
    static volatile String courant;
    /** Plus de place : rien ne repartira avant que quelqu'un en fasse. */
    static volatile boolean plein;

    private SharedPreferences prefs;
    private Regles regles;
    private long montree;

    public TelechargementWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    // ── Les règles de l'appareil (DL-03) ────────────────────

    static final class Regles {
        boolean pause, wifi, secteur, forcer;
        String plage;

        static Regles lire(SharedPreferences p) {
            Regles r = new Regles();
            r.pause = p.getBoolean("pause", false);
            r.forcer = p.getBoolean("forcer", false);
            r.wifi = !r.forcer && p.getBoolean("wifi", false);
            r.secteur = !r.forcer && p.getBoolean("secteur", false);
            r.plage = r.forcer ? "" : p.getString("plage", "");
            return r;
        }

        long attente() {
            Calendar c = Calendar.getInstance();
            return Telechargeur.avantPlage(plage, c.get(Calendar.HOUR_OF_DAY), c.get(Calendar.MINUTE));
        }
    }

    static SharedPreferences prefs(Context ctx) { return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }
    static FileFond file(Context ctx) { return new FileFond(ctx.getFilesDir()); }

    // ── Programmer ──────────────────────────────────────────

    /** Un travail tourne déjà : il reprendra la file avant de s'arrêter. */
    static boolean signaler() {
        synchronized (GARDE) {
            if (actif) encore = true;
            return actif;
        }
    }

    static boolean actif() { synchronized (GARDE) { return actif; } }

    /**
     * @param suite {@code true} depuis le travail lui-même : le remplacer
     *              l'annulerait au milieu de la phrase
     */
    static void programmer(Context ctx, boolean suite) {
        Regles r = Regles.lire(prefs(ctx));
        List<FileFond.Travail> reste = file(ctx).restants();
        WorkManager wm = WorkManager.getInstance(ctx);
        if (r.pause || reste.isEmpty()) {
            if (!suite) wm.cancelUniqueWork(TRAVAIL);
            return;
        }
        boolean demande = false;
        int essais = 0;
        for (FileFond.Travail t : reste) {
            if (!t.seul) demande = true;
            FileFond.Echec e = file(ctx).echec(t.nom);
            essais = Math.max(essais, e.essais);
            if (e.essais == 0) { essais = 0; break; }
        }
        // Un site éteint : une minute, puis deux, puis quatre… quatre heures au plus.
        long delai = Math.max(r.attente(), !suite || essais == 0 ? 0 : Math.min(240, 1L << Math.min(8, essais - 1)) * 60_000L);
        Constraints c = new Constraints.Builder()
                // Un réseau « non limité » est le Wi-Fi, sauf celui qu'un autre
                // téléphone partage : lui aussi consomme un forfait.
                .setRequiredNetworkType(r.wifi || (!demande && !r.forcer) ? NetworkType.UNMETERED : NetworkType.CONNECTED)
                .setRequiresCharging(r.secteur)
                .build();
        wm.enqueueUniqueWork(TRAVAIL, suite ? ExistingWorkPolicy.APPEND_OR_REPLACE : ExistingWorkPolicy.REPLACE,
                new OneTimeWorkRequest.Builder(TelechargementWorker.class)
                        .setConstraints(c).setInitialDelay(delai, TimeUnit.MILLISECONDS).build());
    }

    static void mettreEnPause(Context ctx, boolean pause) {
        prefs(ctx).edit().putBoolean("pause", pause).apply();
        if (pause) WorkManager.getInstance(ctx).cancelUniqueWork(TRAVAIL);
        else programmer(ctx, false);
    }

    // ── Travailler ──────────────────────────────────────────

    @NonNull
    @Override
    public Result doWork() {
        Context ctx = getApplicationContext();
        prefs = prefs(ctx);
        try {
            while (!TOUR.tryLock(1, TimeUnit.SECONDS)) if (isStopped()) return Result.success();
        } catch (InterruptedException e) {
            return Result.success();
        }
        long debut = SystemClock.elapsedRealtime();
        boolean devant = false;
        Telechargeur.Fin fin = Telechargeur.Fin.OK;
        try {
            synchronized (GARDE) { actif = true; encore = false; }
            Tls13.installer();
            plein = false;
            regles = Regles.lire(prefs);
            if (regles.pause) return Result.success();
            devant = passerDevant();
            final long limite = devant ? PREMIER_PLAN_MAX - dejaDevant() : Long.MAX_VALUE;
            FileFond file = file(ctx);
            Telechargeur t = new Telechargeur(file, prefs.getString("agent", null), prefs.getString("jeton", null));
            t.extensions = (chemin, vers) -> pageMihon(ctx, chemin, vers);
            Suivi suivi = new Suivi(file, debut, limite);
            do {
                synchronized (GARDE) { encore = false; }
                fin = t.tourner(suivi);
            } while (fin == Telechargeur.Fin.OK && repasser());
            plein = fin == Telechargeur.Fin.PLACE;
        } catch (IOException | RuntimeException e) {
            // Un disque qui refuse d'écrire : inutile d'insister tout de suite.
            Log.w("Inko", "Téléchargement interrompu", e);
            fin = Telechargeur.Fin.PLACE;
        } finally {
            if (devant) noterDevant(SystemClock.elapsedRealtime() - debut);
            courant = null;
            synchronized (GARDE) { actif = false; }
            TOUR.unlock();
        }
        // Arrêté par Android (réseau perdu, dix minutes écoulées) : c'est lui
        // qui rappellera. Sinon, ce qui reste se reprogramme.
        if (!isStopped() && fin != Telechargeur.Fin.PLACE) programmer(ctx, true);
        if (file(ctx).restants().isEmpty()) prefs.edit().remove("forcer").remove("jeton").apply();
        conclure(ctx, fin);
        TelechargementPlugin.prevenir();
        return Result.success();
    }

    /** Un chapitre confié pendant qu'on rangeait : on repart, sans trou entre les deux. */
    private static boolean repasser() {
        synchronized (GARDE) {
            if (encore) return true;
            actif = false;
            return false;
        }
    }

    private final class Suivi implements Telechargeur.Suivi {
        private final FileFond file;
        private final long debut, limite;

        Suivi(FileFond file, long debut, long limite) { this.file = file; this.debut = debut; this.limite = limite; }

        @Override
        public boolean arreter() {
            return isStopped() || SystemClock.elapsedRealtime() - debut > limite || regles.attente() > 0;
        }

        @Override
        public boolean permis(FileFond.Travail t) {
            if (!t.seul || regles.forcer) return true;
            ConnectivityManager cm = (ConnectivityManager) getApplicationContext().getSystemService(Context.CONNECTIVITY_SERVICE);
            return cm != null && !cm.isActiveNetworkMetered();
        }

        @Override
        public void page(FileFond.Travail t, int faites, int total) {
            courant = t.nom;
            TelechargementPlugin.avancer(t, faites, total);
            long ici = SystemClock.elapsedRealtime();
            if (ici - montree < 1000 && faites < total) return;   // Android jette ce qui va plus vite
            montree = ici;
            notifier(NOTIF_COURS, enCours(t, faites, total, Math.max(0, file.restants().size() - 1)));
        }

        @Override
        public void fin(FileFond.Travail t, Telechargeur.Fin fin, int absentes) {
            // DL-06 : fini et complet, il part dans le dossier choisi. Sinon il
            // reste ici, où la suite viendra le compléter.
            if (fin == Telechargeur.Fin.OK && absentes == 0) Rangement.ranger(getApplicationContext(), file, t.nom, t.info, t.urls.size());
            // Pris d'avance, sans que personne l'ait demandé : on n'en parle pas.
            // Compté sur le disque : le processus peut mourir entre deux chapitres.
            String cle = fin == Telechargeur.Fin.OK ? "faits" : file.echec(t.nom).bloque() ? "rates" : null;
            if (!t.seul && cle != null) prefs.edit().putInt(cle, prefs.getInt(cle, 0) + 1).apply();
            TelechargementPlugin.prevenir();
        }
    }

    // ── Le premier plan, compté ─────────────────────────────

    private boolean passerDevant() {
        if (dejaDevant() >= PREMIER_PLAN_MAX) return false;
        try {
            Notification n = enCours(null, 0, 0, 0);
            setForegroundAsync(Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                    ? new ForegroundInfo(NOTIF_COURS, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
                    : new ForegroundInfo(NOTIF_COURS, n)).get();
            return true;
        } catch (Exception e) {
            // Lancé depuis l'arrière-plan : Android refuse, le travail continue
            // sans notification, dix minutes à la fois.
            Log.i("Inko", "Téléchargement sans premier plan : " + e.getMessage());
            return false;
        }
    }

    private long dejaDevant() {
        long depuis = prefs.getLong("devant_depuis", 0), ici = System.currentTimeMillis();
        return ici < depuis || ici - depuis > JOUR ? 0 : prefs.getLong("devant_ms", 0);
    }

    private void noterDevant(long duree) {
        long avant = dejaDevant();
        SharedPreferences.Editor e = prefs.edit();
        if (avant == 0) e.putLong("devant_depuis", System.currentTimeMillis());
        e.putLong("devant_ms", avant + duree).apply();
    }

    // ── Les notifications ───────────────────────────────────

    private void notifier(int id, Notification n) {
        NotificationManager nm = (NotificationManager) getApplicationContext().getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        // Refusée par la personne : rien ne s'affiche, et le travail continue.
        try { nm.notify(id, n); } catch (SecurityException e) { Log.i("Inko", "Notification refusée"); }
    }

    private Notification.Builder base(Context ctx) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            // Basse importance : ni son ni bandeau. Une barre qui avance n'est pas une nouvelle.
            NotificationChannel canal = new NotificationChannel(CANAL, ctx.getString(R.string.fond_canal), NotificationManager.IMPORTANCE_LOW);
            canal.setDescription(ctx.getString(R.string.fond_canal_aide));
            if (nm != null) nm.createNotificationChannel(canal);
        }
        Intent i = new Intent(ctx, MainActivity.class);
        i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        i.putExtra(RaccourcisPlugin.EXTRA_LIEN, "/downloads.html");
        Notification.Builder b = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O ? new Notification.Builder(ctx, CANAL) : new Notification.Builder(ctx);
        return b.setContentIntent(PendingIntent.getActivity(ctx, NOTIF_COURS, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
    }

    private Notification enCours(FileFond.Travail t, int faites, int total, int apres) {
        Context ctx = getApplicationContext();
        String etat = total == 0 ? "" : ctx.getString(R.string.fond_pages, faites, total);
        if (apres > 0) etat += " · " + ctx.getString(R.string.fond_apres, apres);
        PendingIntent pause = PendingIntent.getBroadcast(ctx, 0, new Intent(ctx, TelechargementPause.class),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        return base(ctx)
                .setSmallIcon(android.R.drawable.stat_sys_download)
                .setContentTitle(t == null || t.titre.isEmpty() ? ctx.getString(R.string.fond_titre) : t.titre)
                .setContentText(etat)
                .setProgress(total, faites, total == 0)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .addAction(new Notification.Action.Builder(null, ctx.getString(R.string.fond_pause), pause).build())
                .build();
    }

    /** Le mot de la fin, si personne ne regardait. */
    private void conclure(Context ctx, Telechargeur.Fin fin) {
        if (isStopped()) return;
        boolean place = fin == Telechargeur.Fin.PLACE;
        if (!place) for (FileFond.Travail t : file(ctx).restants()) if (!t.seul) return;   // ce n'est pas fini
        int faits = prefs.getInt("faits", 0), rates = prefs.getInt("rates", 0);
        prefs.edit().remove("faits").remove("rates").apply();
        if (TelechargementPlugin.visible || (!place && faits + rates == 0)) return;
        String texte = place ? ctx.getString(R.string.fond_place)
                : rates == 0 ? ctx.getString(R.string.fond_fini, faits) : ctx.getString(R.string.fond_fini_rates, faits, rates);
        notifier(NOTIF_FIN, base(ctx)
                .setSmallIcon(android.R.drawable.stat_sys_download_done)
                .setContentTitle(ctx.getString(place ? R.string.fond_arrete : R.string.fond_termine))
                .setContentText(texte)
                .setAutoCancel(true)
                .build());
    }

    /** SRC-13 : une page demandée par l'extension qui la connaît. */
    private static String pageMihon(Context ctx, String chemin, File vers) throws IOException {
        try (Response r = Pont.image(ctx, chemin); InputStream in = r.body().byteStream(); FileOutputStream f = new FileOutputStream(vers)) {
            byte[] bloc = new byte[16384];
            for (int n; (n = in.read(bloc)) > 0; ) f.write(bloc, 0, n);
            f.getFD().sync();
            String type = r.header("Content-Type");
            return type == null ? "" : type;
        }
    }
}
