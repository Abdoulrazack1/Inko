package app.inko.mobile;

import android.graphics.Color;
import android.view.Window;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Les barres du système, à la couleur du thème de l'application (MOB-07).
 *
 * Elles restaient blanches autour d'une interface sombre : Capacitor les
 * accorde au thème du TÉLÉPHONE, alors que celui d'Inko se choisit dans
 * l'application.
 *
 * Deux gestes, parce qu'Android a changé de règle. Jusqu'à Android 14, une
 * barre a sa propre couleur. Depuis Android 15 elle est transparente et laisse
 * voir le fond de la fenêtre : c'est lui qu'il faut peindre.
 */
@CapacitorPlugin(name = "InkoBarres")
public class BarresPlugin extends Plugin {

    @PluginMethod
    public void peindre(PluginCall call) {
        final int fond;
        try {
            fond = Color.parseColor(call.getString("fond", ""));
        } catch (IllegalArgumentException e) {
            call.reject("Couleur illisible");
            return;
        }
        final boolean sombre = Boolean.TRUE.equals(call.getBoolean("sombre", true));
        getActivity().runOnUiThread(() -> {
            colorer(getActivity().getWindow(), fond, sombre);
            call.resolve();
        });
    }

    @SuppressWarnings("deprecation")   // sans effet depuis Android 15, nécessaires avant
    private static void colorer(Window fenetre, int fond, boolean sombre) {
        fenetre.getDecorView().setBackgroundColor(fond);
        fenetre.setStatusBarColor(fond);
        fenetre.setNavigationBarColor(fond);
        WindowInsetsControllerCompat c = WindowCompat.getInsetsController(fenetre, fenetre.getDecorView());
        c.setAppearanceLightStatusBars(!sombre);      // « light » : icônes foncées
        c.setAppearanceLightNavigationBars(!sombre);
    }
}
