package app.inko.mobile;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioTrack;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Handler;
import android.os.Looper;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Tourner les pages depuis un casque ou une montre (PLT-15).
 *
 * Android n'envoie ces boutons qu'à une session de média, et seulement à celle
 * de la dernière application qui a joué un son. D'où la session ci-dessous, et
 * un instant de silence pour la faire reconnaître. Le silence ne demande pas
 * la parole : une musique en cours continue.
 *
 * La montre, elle, montre les commandes de la notification de média du
 * téléphone : il en faut donc une, tant que la lecture est à l'écran.
 *
 * Rien de tout cela sans le réglage, éteint au départ : les boutons ne
 * commandent plus la musique pendant la lecture, et cela se choisit.
 */
@CapacitorPlugin(name = "InkoCasque")
public class CasquePlugin extends Plugin {

    private static final String CANAL = "casque";
    private static final int NOTIF = 72;

    private MediaSession session;
    private boolean voulu;
    private String titre = "", livre = "";

    @PluginMethod
    public void setActif(PluginCall call) {
        voulu = Boolean.TRUE.equals(call.getBoolean("actif", false));
        titre = call.getString("titre", "");
        livre = call.getString("livre", "");
        new Handler(Looper.getMainLooper()).post(() -> { if (voulu) ouvrir(); else fermer(); });
        call.resolve();
    }

    /** L'écran s'éteint ou une autre application passe devant : on ne tourne pas une page qu'on ne voit pas. */
    @Override
    public void handleOnPause() { fermer(); }

    @Override
    public void handleOnResume() { if (voulu) ouvrir(); }

    @Override
    public void handleOnDestroy() { fermer(); }

    private void ouvrir() {
        // La voix d'un roman a déjà sa session, et ses boutons sont les siens.
        if (VoixService.vivant != null) return;
        Context ctx = getContext();
        if (session == null) {
            session = new MediaSession(ctx, "InkoCasque");
            session.setCallback(new MediaSession.Callback() {
                @Override public void onSkipToNext() { tourner("suivant"); }
                @Override public void onSkipToPrevious() { tourner("precedent"); }
                @Override public void onFastForward() { tourner("suivant"); }
                @Override public void onRewind() { tourner("precedent"); }
                // Beaucoup d'écouteurs n'ont qu'un bouton : il avance.
                @Override public void onPlay() { tourner("suivant"); }
                @Override public void onPause() { tourner("suivant"); }
            }, new Handler(Looper.getMainLooper()));
            session.setPlaybackState(new PlaybackState.Builder()
                    .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE
                            | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS)
                    .setState(PlaybackState.STATE_PLAYING, PlaybackState.PLAYBACK_POSITION_UNKNOWN, 0f).build());
            session.setActive(true);
            silence();
        }
        session.setMetadata(new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, titre)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, livre).build());

        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        NotificationChannel canal = new NotificationChannel(CANAL, ctx.getString(R.string.casque_canal), NotificationManager.IMPORTANCE_LOW);
        canal.setDescription(ctx.getString(R.string.casque_canal_aide));
        nm.createNotificationChannel(canal);
        nm.notify(NOTIF, new Notification.Builder(ctx, CANAL)
                .setSmallIcon(R.drawable.ic_voix)
                .setContentTitle(titre)
                .setContentText(livre)
                .setShowWhen(false)
                .setOnlyAlertOnce(true)
                .setOngoing(true)
                .setContentIntent(Widgets.ouvrir(ctx, ""))
                .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken())).build());
    }

    private void fermer() {
        if (session == null) return;
        session.setActive(false);
        session.release();
        session = null;
        ((NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE)).cancel(NOTIF);
    }

    private void tourner(String sens) {
        if (getBridge() != null) VolumePlugin.tourner(getBridge().getWebView(), sens);
    }

    private static void silence() {
        try {
            byte[] rien = new byte[4410];
            AudioTrack t = new AudioTrack.Builder()
                    .setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                    .setAudioFormat(new AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(22050).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
                    .setBufferSizeInBytes(rien.length).setTransferMode(AudioTrack.MODE_STATIC).build();
            t.write(rien, 0, rien.length);
            // Deux secondes, en boucle : un son trop bref n'est pas toujours compté (Android 15).
            t.setLoopPoints(0, rien.length / 2, -1);
            t.play();
            new Handler(Looper.getMainLooper()).postDelayed(t::release, 2000);
        } catch (RuntimeException e) { /* sortie son occupée : la session suffit sur beaucoup d'appareils */ }
    }
}
