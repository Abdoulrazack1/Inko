package app.inko.mobile;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.drawable.Icon;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.util.Log;

import java.util.Locale;

/**
 * La voix qui lit un roman, écran éteint compris (ROM-07).
 *
 * La WebView d'Android n'a pas de synthèse vocale, et une page derrière un écran
 * éteint finit de toute façon par s'endormir. La voix vit donc ici, dans un
 * service au premier plan : Android le garde en vie, montre ses commandes sur
 * l'écran verrouillé et lui envoie les boutons du casque.
 *
 * La page prépare les textes ({@link FileVoix}) et suit ce qui se dit ; elle
 * n'est nécessaire que pour aller chercher les chapitres d'après.
 *
 * ── Qui parle, et quand il se tait ──────────────────────────
 *
 * - Un appel, une autre application qui joue : pause, et reprise si c'était bref.
 * - Le casque débranché : pause. La voix ne sort jamais du haut-parleur du
 *   téléphone sans qu'on l'ait demandé.
 * - Dix minutes de pause, ou l'application balayée : le service s'arrête. La
 *   place est gardée, au mot près.
 *
 * Tout se passe sur le fil principal : les rappels du moteur vocal, qui
 * viennent d'ailleurs, y sont ramenés.
 */
public class VoixService extends Service implements TextToSpeech.OnInitListener, AudioManager.OnAudioFocusChangeListener {

    static final String JOUE = "joue", PAUSE = "pause", ATTENTE = "attente", ARRET = "arret";
    private static final String CANAL = "voix", LIRE = "lire", CHAPITRE = "chapitre";
    private static final int NOTIF = 71;
    private static final long PAUSE_MAX = 10 * 60 * 1000L, ATTENTE_MAX = 2 * 60 * 1000L;

    /** Ce que la page demande de lire. */
    static final class Demande {
        FileVoix.Chapitre chapitre;
        int idx, position;
        String livre = "", couverture = "", cle = "", agent = "", lien = "";
        Reglages reglages = new Reglages();
    }
    static final class Reglages {
        String langue = "fr", voix = "";
        float vitesse = 1f, hauteur = 1f;
    }

    private static Demande attendue;
    static volatile VoixService vivant;

    static synchronized void lire(Context ctx, Demande d) {
        attendue = d;
        ctx.startForegroundService(new Intent(ctx, VoixService.class).setAction(LIRE));
    }
    private static synchronized Demande prendre() { Demande d = attendue; attendue = null; return d; }

    private final Handler fil = new Handler(Looper.getMainLooper());
    private final FileVoix file = new FileVoix();
    private Demande demande = new Demande();
    private String etat = ARRET;
    private TextToSpeech tts;
    private boolean pret, reprendreAuRetour, finAuChapitre, detruit;
    private int numero, echecs;
    private FileVoix.Morceau enCours;
    private Bitmap image;

    private MediaSession session;
    private AudioManager audio;
    private AudioFocusRequest focus;
    private PowerManager.WakeLock eveil;

    private final Runnable tropLong = () -> finir("");
    private final Runnable minuterie = () -> suspendre("minuterie");
    private final BroadcastReceiver debranche = new BroadcastReceiver() {
        @Override public void onReceive(Context c, Intent i) { if (JOUE.equals(etat)) suspendre(""); }
    };

    // ── La vie du service ───────────────────────────────────

    @Override
    public IBinder onBind(Intent intent) { return null; }

    @Override
    public void onCreate() {
        super.onCreate();
        vivant = this;
        audio = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        AudioAttributes voix = attributs();
        focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN).setAudioAttributes(voix)
                .setWillPauseWhenDucked(true)   // une voix baissée ne se suit pas : elle attend
                .setOnAudioFocusChangeListener(this, fil).build();
        eveil = ((PowerManager) getSystemService(Context.POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "inko:voix");
        eveil.setReferenceCounted(false);
        session = new MediaSession(this, "InkoVoix");
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { reprendre(); }
            @Override public void onPause() { suspendre(""); }
            @Override public void onStop() { finir(""); }
            @Override public void onSkipToNext() { faire("apres"); }
            @Override public void onSkipToPrevious() { faire("avant"); }
            @Override public void onFastForward() { faire("apres"); }
            @Override public void onRewind() { faire("avant"); }
            @Override public void onCustomAction(String action, Bundle extras) { faire(action); }
        }, fil);
        registerReceiver(debranche, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY));
    }

    private static AudioAttributes attributs() {
        return new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String quoi = intent == null || intent.getAction() == null ? "" : intent.getAction();
        if (LIRE.equals(quoi)) {
            Demande d = prendre();
            if (d != null) demande = d;
            montrer();   // sous cinq secondes, sinon Android arrête l'application
            if (d != null) commencer(d);
        } else if (file.vide()) stopSelf();
        else faire(quoi);
        return START_NOT_STICKY;
    }

    /** L'application balayée de la liste : la voix se tait avec elle. */
    @Override
    public void onTaskRemoved(Intent racine) { finir(""); }

    @Override
    public void onDestroy() {
        detruit = true;
        if (vivant == this) vivant = null;
        fil.removeCallbacksAndMessages(null);
        try { unregisterReceiver(debranche); } catch (IllegalArgumentException e) { Log.w("Inko", "voix : " + e.getMessage()); }
        audio.abandonAudioFocusRequest(focus);
        if (tts != null) tts.shutdown();
        session.release();
        if (eveil.isHeld()) eveil.release();
        super.onDestroy();
    }

    // ── Ce qu'on lui demande ────────────────────────────────

    private void commencer(Demande d) {
        file.poser(d.chapitre, d.idx, d.position);
        image = null;
        finAuChapitre = false;
        fil.removeCallbacks(minuterie);
        chercherImage(d);
        regler(d.reglages);
        reprendre();
    }

    /** Les commandes de la page, de l'écran verrouillé et du casque. */
    void faire(String quoi) {
        switch (quoi) {
            case "pause": suspendre(""); break;
            case "reprendre": reprendre(); break;
            case "arreter": finir(""); break;
            case "avant": bouger(file::reculer); break;
            case "apres": bouger(() -> { if (!file.avancer()) auBout(); }); break;
            case CHAPITRE: bouger(() -> { if (!file.chapitreSuivant()) auBout(); }); break;
            default: Log.w("Inko", "voix : commande inconnue");
        }
    }
    void surLeFil(Runnable r) { fil.post(r); }

    private void bouger(Runnable geste) {
        taire();
        if (ATTENTE.equals(etat)) etat = JOUE;
        geste.run();
        if (ARRET.equals(etat) || ATTENTE.equals(etat)) return;   // au bout du dernier chapitre
        montrer();
        if (JOUE.equals(etat)) dire(); else prevenir("");
    }

    void ajouter(FileVoix.Chapitre c) {
        if (c == null) file.completer(); else file.ajouter(c);
        if (ATTENTE.equals(etat)) auBout();
    }

    void regler(Reglages r) {
        demande.reglages = r;
        if (!pret) return;
        appliquer(r);
        // Ça s'entend tout de suite, au mot près.
        if (JOUE.equals(etat)) { taire(); dire(); }
    }

    /** @param minutes 0 pour aucune, -1 pour la fin du chapitre. */
    void minuter(int minutes) {
        fil.removeCallbacks(minuterie);
        finAuChapitre = minutes < 0;
        if (minutes > 0) fil.postDelayed(minuterie, minutes * 60000L);
    }

    void reprendre() {
        if (file.vide()) return;
        fil.removeCallbacks(tropLong);
        reprendreAuRetour = false;
        if (audio.requestAudioFocus(focus) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) { suspendre("occupe"); return; }
        etat = JOUE;
        echecs = 0;
        session.setActive(true);
        reserverLesBoutons();
        if (tts == null) { pret = false; tts = new TextToSpeech(this, this); }
        montrer();
        dire();
    }

    private void suspendre(String raison) {
        if (ARRET.equals(etat)) return;
        taire();
        etat = PAUSE;
        reprendreAuRetour = false;
        fil.removeCallbacks(tropLong);
        fil.postDelayed(tropLong, PAUSE_MAX);
        if (eveil.isHeld()) eveil.release();
        montrer();
        prevenir(raison);
    }

    private void finir(String raison) {
        if (ARRET.equals(etat) && file.vide()) { stopSelf(); return; }
        taire();
        etat = ARRET;
        noter();
        prevenir(raison);
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    // ── Dire ────────────────────────────────────────────────

    @Override
    public void onInit(int statut) {
        fil.post(() -> {
            if (detruit) return;
            if (statut != TextToSpeech.SUCCESS) { tts = null; finir("moteur"); return; }
            tts.setAudioAttributes(attributs());
            tts.setOnUtteranceProgressListener(ecoute);
            pret = true;
            if (!appliquer(demande.reglages)) { finir("langue"); return; }
            if (JOUE.equals(etat)) dire();
        });
    }

    /** @return faux si aucune voix de ce téléphone ne parle cette langue. */
    private boolean appliquer(Reglages r) {
        tts.setSpeechRate(r.vitesse);
        tts.setPitch(r.hauteur);
        return VoixPlugin.poserVoix(tts, r.langue, r.voix);
    }

    private void dire() {
        if (!JOUE.equals(etat) || !pret) return;
        FileVoix.Morceau m = file.morceau();
        if (m == null) { auBout(); return; }
        enCours = m;
        eveil.acquire(PAUSE_MAX);   // le processeur ne s'endort pas entre deux paragraphes
        if (tts.speak(m.texte, TextToSpeech.QUEUE_FLUSH, null, String.valueOf(++numero)) != TextToSpeech.SUCCESS) { rate(); return; }
        prevenir("");
    }

    private void taire() {
        enCours = null;
        numero++;   // ce que le moteur dira encore de l'ancien morceau ne compte plus
        if (tts != null && pret) tts.stop();
    }

    /** Le chapitre est fini : le suivant, l'attendre, ou s'arrêter là. */
    private void auBout() {
        boolean arret = finAuChapitre;
        if (file.chapitreSuivant()) {
            etat = JOUE;
            fil.removeCallbacks(tropLong);
            montrer();
            if (arret) { finAuChapitre = false; suspendre("minuterie"); } else dire();
        } else if (file.complet() || arret) finir(file.complet() ? "fin" : "minuterie");
        else {
            etat = ATTENTE;
            eveil.acquire(ATTENTE_MAX);
            fil.removeCallbacks(tropLong);
            fil.postDelayed(tropLong, ATTENTE_MAX);
            prevenir("");
        }
    }

    /** Un moteur qui échoue sans arrêt ferait défiler tout le livre sans un mot. */
    private void rate() {
        if (++echecs >= 3) { suspendre("moteur"); return; }
        if (enCours != null) file.dit(enCours);
        fil.postDelayed(this::dire, 400);
    }

    private final UtteranceProgressListener ecoute = new UtteranceProgressListener() {
        private void suivre(String id, Runnable r) {
            fil.post(() -> { if (!detruit && enCours != null && String.valueOf(numero).equals(id)) r.run(); });
        }
        @Override public void onStart(String id) { }
        @Override public void onRangeStart(String id, int debut, int fin, int image) {
            suivre(id, () -> { file.mot(enCours, debut); if (VoixPlugin.regardee()) prevenir(""); });
        }
        @Override public void onDone(String id) { suivre(id, () -> { echecs = 0; file.dit(enCours); dire(); }); }
        @Override public void onError(String id) { suivre(id, VoixService.this::rate); }
        @Override public void onError(String id, int code) { onError(id); }
    };

    @Override
    public void onAudioFocusChange(int quoi) {
        if (quoi == AudioManager.AUDIOFOCUS_GAIN) { if (reprendreAuRetour) reprendre(); return; }
        if (!JOUE.equals(etat) && !ATTENTE.equals(etat)) return;
        suspendre("");
        reprendreAuRetour = quoi != AudioManager.AUDIOFOCUS_LOSS;
    }

    /**
     * Android envoie les boutons d'un casque à la dernière application qui a joué
     * un son. La voix, elle, sort du moteur vocal, une AUTRE application : sans ce
     * court silence joué par nous, « pause » irait au lecteur de musique d'hier.
     */
    private void reserverLesBoutons() {
        try {
            byte[] rien = new byte[3200];
            AudioTrack t = new AudioTrack.Builder().setAudioAttributes(attributs())
                    .setAudioFormat(new AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(8000).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
                    .setBufferSizeInBytes(rien.length).setTransferMode(AudioTrack.MODE_STATIC).build();
            t.write(rien, 0, rien.length);
            t.play();
            fil.postDelayed(t::release, 1000);
        } catch (RuntimeException e) { Log.w("Inko", "voix : boutons du casque non réservés", e); }
    }

    // ── Ce que la page en sait ──────────────────────────────

    private void prevenir(String raison) {
        FileVoix.Chapitre c = file.chapitre();
        if (c != null) VoixPlugin.dire(etat, c.id, file.idx(), file.position(), raison);
    }
    String etat() { return etat; }
    void raconter() { prevenir(""); }

    /** La place, pour la page qui n'était plus là quand la voix s'est tue. */
    private void noter() {
        FileVoix.Chapitre c = file.chapitre();
        if (c == null) return;
        SharedPreferences.Editor e = VoixPlugin.prefs(this).edit();
        e.putString("chapitre", c.id).putInt("idx", file.idx()).putInt("position", file.position()).putLong("t", System.currentTimeMillis()).apply();
    }

    // ── L'écran verrouillé ──────────────────────────────────

    private void chercherImage(Demande d) {
        if (d.cle.isEmpty()) return;
        new Thread(() -> {
            if (!Widgets.image(this, d.cle).exists() && !Widgets.telecharger(this, d.cle, d.couverture, d.agent)) return;
            Bitmap b = BitmapFactory.decodeFile(Widgets.image(this, d.cle).getPath());
            fil.post(() -> { if (!detruit && demande == d && b != null) { image = b; montrer(); } });
        }).start();
    }

    private PendingIntent vers(String quoi) {
        return PendingIntent.getService(this, quoi.hashCode(), new Intent(this, VoixService.class).setAction(quoi),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
    private Notification.Action bouton(int icone, int nom, String quoi) {
        return new Notification.Action.Builder(Icon.createWithResource(this, icone), getString(nom), vers(quoi)).build();
    }

    /** Peint la notification, qui est aussi la commande de l'écran verrouillé, et le reste du système (montre, voiture). */
    private void montrer() {
        FileVoix.Chapitre c = file.chapitre() != null ? file.chapitre() : demande.chapitre;
        String titre = c == null || c.titre.isEmpty() ? getString(R.string.voix_canal) : c.titre;
        boolean joue = !PAUSE.equals(etat);

        MediaMetadata.Builder m = new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, titre)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, demande.livre)
                .putString(MediaMetadata.METADATA_KEY_ALBUM, demande.livre);
        if (image != null) m.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, image);
        session.setMetadata(m.build());
        session.setPlaybackState(new PlaybackState.Builder()
                .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_STOP
                        | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS)
                .addCustomAction(new PlaybackState.CustomAction.Builder(CHAPITRE, getString(R.string.voix_chapitre), R.drawable.ic_voix_chapitre).build())
                .setState(joue ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED, PlaybackState.PLAYBACK_POSITION_UNKNOWN, 1f)
                .build());

        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        NotificationChannel canal = new NotificationChannel(CANAL, getString(R.string.voix_canal), NotificationManager.IMPORTANCE_LOW);
        canal.setDescription(getString(R.string.voix_canal_aide));
        canal.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(canal);
        Notification.Builder b = new Notification.Builder(this, CANAL)
                .setSmallIcon(R.drawable.ic_voix)
                .setContentTitle(titre)
                .setContentText(demande.livre)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setShowWhen(false)
                .setOnlyAlertOnce(true)
                .setOngoing(joue)
                .setContentIntent(Widgets.ouvrir(this, ""))
                .setDeleteIntent(vers("arreter"))
                .addAction(bouton(R.drawable.ic_voix_avant, R.string.voix_avant, "avant"))
                .addAction(joue ? bouton(R.drawable.ic_voix_pause, R.string.fond_pause, "pause") : bouton(R.drawable.ic_voix_lire, R.string.voix_reprendre, "reprendre"))
                .addAction(bouton(R.drawable.ic_voix_apres, R.string.voix_apres, "apres"))
                .addAction(bouton(R.drawable.ic_voix_chapitre, R.string.voix_chapitre, CHAPITRE))
                .addAction(bouton(R.drawable.ic_voix_arret, R.string.voix_arreter, "arreter"))
                .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(0, 1, 2));
        if (image != null) b.setLargeIcon(image);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) startForeground(NOTIF, b.build(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        else startForeground(NOTIF, b.build());
    }

    /** La langue du livre, avec le pays du téléphone quand c'est la même : un Québécois entend sa voix. */
    static Locale pays(String langue) {
        Locale ici = Locale.getDefault(), l = Locale.forLanguageTag(langue.replace('_', '-'));
        return l.getCountry().isEmpty() && l.getLanguage().equals(ici.getLanguage()) ? ici : l;
    }
}
