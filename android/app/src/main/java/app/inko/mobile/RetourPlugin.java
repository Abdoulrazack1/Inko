package app.inko.mobile;

import android.webkit.WebView;

import androidx.activity.BackEventCompat;
import androidx.activity.OnBackPressedCallback;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.Locale;

/**
 * UXD-16 — le retour prédictif d'Android.
 *
 * Depuis Android 14, le geste de retour montre où il mène AVANT qu'on lâche.
 * Le système ne sait le faire que si l'application lui dit d'avance si elle
 * prendra le geste. La page le sait ; elle l'annonce ici.
 *
 * `libre` : rien à fermer et nulle part où revenir. Aucun de nos rappels
 * n'écoute, et c'est Android qui anime la sortie vers l'écran d'accueil.
 * Sinon : l'avancement du doigt est transmis à la page, qui fait suivre la
 * feuille ou l'écran, puis le retour lui est confié.
 *
 * Avant Android 14, seul `handleOnBackPressed` est appelé : le retour reste
 * celui d'avant.
 */
@CapacitorPlugin(name = "InkoRetour")
public class RetourPlugin extends Plugin {

    private OnBackPressedCallback rappel;

    @Override
    public void load() {
        rappel = new OnBackPressedCallback(false) {
            @Override
            public void handleOnBackStarted(BackEventCompat e) { suivre(e); }

            @Override
            public void handleOnBackProgressed(BackEventCompat e) { suivre(e); }

            @Override
            public void handleOnBackCancelled() { dire("window.INKO_NATIF.gesteAnnule()"); }

            @Override
            public void handleOnBackPressed() { dire("window.INKO_NATIF.retour()"); }
        };
        getActivity().getOnBackPressedDispatcher().addCallback(rappel);
    }

    private void suivre(BackEventCompat e) {
        dire(String.format(Locale.ROOT, "window.INKO_NATIF.gesteSuivi(%.3f,%b)",
            e.getProgress(), e.getSwipeEdge() == BackEventCompat.EDGE_RIGHT));
    }

    private void dire(String appel) {
        if (getBridge() == null) return;
        WebView vue = getBridge().getWebView();
        // Une page en cours de chargement n'a pas encore INKO_NATIF : on
        // n'appelle rien plutôt que de lever une erreur.
        if (vue != null) vue.evaluateJavascript("window.INKO_NATIF&&window.INKO_NATIF.retour&&" + appel, null);
    }

    /** @param call `pris` : la page prendra le prochain retour. */
    @PluginMethod
    public void etat(PluginCall call) {
        final boolean pris = Boolean.TRUE.equals(call.getBoolean("pris", true));
        getActivity().runOnUiThread(() -> {
            rappel.setEnabled(pris);
            call.resolve();
        });
    }
}
