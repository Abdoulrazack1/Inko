package app.inko.mobile;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** « Pause », sur la notification : la page en cours est abandonnée, le reste attend dans l'application. */
public class TelechargementPause extends BroadcastReceiver {
    @Override
    public void onReceive(Context ctx, Intent intent) {
        TelechargementWorker.mettreEnPause(ctx, true);
        TelechargementPlugin.prevenir();
    }
}
