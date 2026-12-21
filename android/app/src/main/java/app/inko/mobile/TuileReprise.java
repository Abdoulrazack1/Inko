package app.inko.mobile;

import android.app.PendingIntent;
import android.content.Intent;
import android.os.Build;
import android.service.quicksettings.Tile;
import android.service.quicksettings.TileService;

/**
 * PLT-13 — tuile des réglages rapides « Reprendre Inko ».
 *
 * On tire le volet des notifications, on touche la tuile, et la dernière
 * planche lue s'ouvre : le même chemin que le raccourci « Reprendre »
 * (`accueil.html?reprendre=1`, que la page remplace aussitôt par le
 * chapitre en cours).
 *
 * La tuile n'a pas d'état (ni allumée ni éteinte) : c'est un bouton.
 */
public class TuileReprise extends TileService {

    @Override
    public void onStartListening() {
        Tile t = getQsTile();
        if (t == null) return;
        t.setState(Tile.STATE_INACTIVE);
        t.setLabel(getString(R.string.tuile_reprendre));
        t.updateTile();
    }

    @Override
    public void onClick() {
        Intent i = new Intent(this, MainActivity.class);
        i.setAction(Intent.ACTION_MAIN);
        i.addCategory(Intent.CATEGORY_LAUNCHER);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        i.putExtra(RaccourcisPlugin.EXTRA, "accueil.html?reprendre=1");
        if (Build.VERSION.SDK_INT >= 34) {
            // Android 14 exige une PendingIntent : l'ancienne forme lève.
            PendingIntent pi = PendingIntent.getActivity(this, 0, i,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            startActivityAndCollapse(pi);
        } else {
            startActivityAndCollapseAncien(i);
        }
    }

    @SuppressWarnings("deprecation")
    private void startActivityAndCollapseAncien(Intent i) {
        startActivityAndCollapse(i);
    }
}
