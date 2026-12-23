package app.inko.mobile;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.SharedPreferences;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * Widget d'écran d'accueil « Reprendre » (audit P3.5).
 *
 * Reprendre sa lecture demandait quatre gestes : ouvrir Inko, attendre le
 * chargement, trouver la série, retrouver le chapitre. Le widget les remplace
 * par un seul appui, depuis l'écran d'accueil — et il AFFICHE où on en est,
 * ce qui suffit souvent sans même ouvrir l'application.
 *
 * ── Pourquoi il ne va pas chercher les données lui-même ─────
 *
 * Un widget ne peut pas appeler l'API : il n'a ni session, ni cookie, ni
 * l'adresse du hub — celle-ci vit dans le stockage du WebView, auquel un
 * `AppWidgetProvider` n'a pas accès. Et il tourne dans un processus qui peut
 * être réveillé alors que l'application n'a jamais démarré.
 *
 * Le sens est donc inversé, comme pour {@link RaccourcisPlugin} : c'est la PAGE
 * qui pousse son état dans les `SharedPreferences` quand elle lit, et le widget
 * se contente de peindre ce qu'il y trouve. Il n'a aucune logique, donc rien
 * qui puisse diverger de l'application.
 *
 * ── Pourquoi l'appui réutilise l'intention des notifications ─
 *
 * Ouvrir le bon chapitre demande de faire naviguer une page pas encore
 * chargée. Ce problème est déjà résolu : {@link RaccourcisPlugin} reçoit un
 * chemin via `EXTRA_LIEN`, le valide, et la page vient le chercher quand elle
 * est prête. Le widget dépose exactement la même intention — un seul chemin
 * d'entrée à sécuriser, et un seul à maintenir.
 */
public class WidgetReprise extends AppWidgetProvider {

    /** Espace propre au widget : il survit à la désinstallation du hub, pas à celle de l'app. */
    static final String PREFS = "inko_widget";
    static final String CLE_TITRE = "titre";
    static final String CLE_SOUS_TITRE = "sous_titre";
    static final String CLE_LIEN = "lien";

    @Override
    public void onUpdate(Context ctx, AppWidgetManager gestionnaire, int[] ids) {
        for (int id : ids) peindre(ctx, gestionnaire, id);
    }

    static void peindre(Context ctx, AppWidgetManager gestionnaire, int id) {
        JSONObject e = Widgets.entrees(Widgets.donnees(ctx, Widgets.REPRISE)).optJSONObject(0);
        if (e == null) e = avant(ctx);

        RemoteViews vues = new RemoteViews(ctx.getPackageName(), R.layout.widget_reprise);
        // Un widget vide ne doit pas ressembler à un widget cassé : il DIT
        // pourquoi il est vide, et reste cliquable pour ouvrir l'application.
        String titre = e.optString("t", "");
        boolean vide = titre.isEmpty();
        vues.setTextViewText(R.id.widget_titre, vide ? ctx.getString(R.string.widget_vide_titre) : titre);
        vues.setTextViewText(R.id.widget_sous_titre, vide ? ctx.getString(R.string.widget_vide_sous_titre) : e.optString("s", ""));
        vues.setViewVisibility(R.id.widget_image, vide ? View.GONE : View.VISIBLE);
        if (!vide) vues.setImageViewBitmap(R.id.widget_image, Widgets.vignette(ctx, e, 44, 66));
        vues.setOnClickPendingIntent(android.R.id.background, Widgets.ouvrir(ctx, e.optString("l", "")));
        gestionnaire.updateAppWidget(id, vues);
    }

    /** Ce qu'une version d'avant la couverture a laissé : le widget ne se vide pas à la mise à jour. */
    private static JSONObject avant(Context ctx) {
        SharedPreferences p = Widgets.prefs(ctx);
        JSONObject e = new JSONObject();
        try { e.put("t", p.getString(CLE_TITRE, "")).put("s", p.getString(CLE_SOUS_TITRE, "")).put("l", p.getString(CLE_LIEN, "")); }
        catch (JSONException x) { /* des textes : cela n'arrive pas */ }
        return e;
    }
}
