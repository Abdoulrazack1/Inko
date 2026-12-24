package app.inko.mobile;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Build;
import android.view.Window;
import android.webkit.WebView;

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
 * UXD-15 : elles sont transparentes partout, comme Android 15 l'impose. La
 * page va jusqu'aux bords (`viewport-fit=cover`) et range son texte avec
 * `--zone-haut` et `--zone-bas` (global.css). Une WebView d'avant la version
 * 140 ne sait pas mesurer ces zones : Capacitor laisse alors une marge, et
 * c'est le fond de la fenêtre qu'on y voit. Il porte donc la couleur du thème.
 */
@CapacitorPlugin(name = "InkoBarres")
public class BarresPlugin extends Plugin {

    private static final String MEMOIRE = "inko_barres";

    /** La page a posé son contenu : la scène de démarrage peut partir (UXD-19, UXD-131). */
    static volatile boolean pagePrete = false;

    /** Au lancement : le fond du dernier thème, avant que la page n'existe. */
    static void auLancement(Activity activite, WebView vue) {
        SharedPreferences m = activite.getSharedPreferences(MEMOIRE, Context.MODE_PRIVATE);
        if (!m.contains("fond")) return;
        int fond = m.getInt("fond", Color.BLACK);
        colorer(activite.getWindow(), m.getInt("barres", fond), m.getBoolean("sombre", true));
        if (vue != null) vue.setBackgroundColor(fond);
    }

    /** Le système garde ce choix : c'est lui qui dessine l'écran de démarrage. */
    private static void choisirDemarrage(Activity activite, boolean sombre) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return;
        activite.getSplashScreen().setSplashScreenTheme(
            sombre ? R.style.AppTheme_NoActionBarLaunch : R.style.AppTheme_NoActionBarLaunch_Jour);
    }

    /** Le dernier thème était-il sombre ? Oui au tout premier lancement, comme le style du manifeste. */
    static boolean dernierSombre(Activity activite) {
        return activite.getSharedPreferences(MEMOIRE, Context.MODE_PRIVATE).getBoolean("sombre", true);
    }

    @PluginMethod
    public void peindre(PluginCall call) {
        final int fond, barres;
        try {
            fond = Color.parseColor(call.getString("fond", ""));
            // Celle de l'en-tête et des onglets, que les barres prolongent.
            barres = Color.parseColor(call.getString("barres", call.getString("fond", "")));
        } catch (IllegalArgumentException e) {
            call.reject("Couleur illisible");
            return;
        }
        final boolean sombre = Boolean.TRUE.equals(call.getBoolean("sombre", true));
        getActivity().runOnUiThread(() -> {
            Activity activite = getActivity();
            colorer(activite.getWindow(), barres, sombre);
            // Entre deux pages, la vue montre son propre fond : blanc, sans ceci.
            if (getBridge() != null) getBridge().getWebView().setBackgroundColor(fond);
            activite.getSharedPreferences(MEMOIRE, Context.MODE_PRIVATE).edit()
                .putInt("fond", fond).putInt("barres", barres).putBoolean("sombre", sombre).apply();
            choisirDemarrage(activite, sombre);
            call.resolve();
        });
    }

    /** Le thème ne suffit pas : on verrait encore une page vide. */
    @PluginMethod
    public void lever(PluginCall call) {
        pagePrete = true;
        call.resolve();
    }

    @SuppressWarnings("deprecation")   // sans effet depuis Android 15, nécessaires avant
    private static void colorer(Window fenetre, int fond, boolean sombre) {
        fenetre.getDecorView().setBackgroundColor(fond);
        fenetre.setStatusBarColor(Color.TRANSPARENT);
        fenetre.setNavigationBarColor(Color.TRANSPARENT);
        // Sans quoi Android pose son propre voile gris derrière les trois boutons.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            fenetre.setStatusBarContrastEnforced(false);
            fenetre.setNavigationBarContrastEnforced(false);
        }
        WindowInsetsControllerCompat c = WindowCompat.getInsetsController(fenetre, fenetre.getDecorView());
        c.setAppearanceLightStatusBars(!sombre);      // « light » : icônes foncées
        c.setAppearanceLightNavigationBars(!sombre);
    }
}
