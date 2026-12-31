package app.inko.mobile;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.os.Bundle;
import android.util.TypedValue;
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

    /** Redimensionné : l'image se refait à la nouvelle taille. */
    @Override
    public void onAppWidgetOptionsChanged(Context ctx, AppWidgetManager g, int id, Bundle options) { peindre(ctx, g, id); }

    static void peindre(Context brut, AppWidgetManager gestionnaire, int id) {
        Context ctx = Widgets.enLangue(brut);
        JSONObject lu = Widgets.entrees(Widgets.donnees(ctx, Widgets.REPRISE)).optJSONObject(0);
        JSONObject e = lu == null ? avant(ctx) : lu;
        // Un widget vide ne doit pas ressembler à un widget cassé : il DIT
        // pourquoi il est vide, et reste cliquable pour ouvrir l'application.
        boolean vide = e.optString("t", "").isEmpty();
        Widgets.afficher(ctx, gestionnaire, id, 180, 70, (l, h) -> {
            RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_reprise);
            // La couverture prend toute la hauteur, sans manger plus d'un gros tiers.
            float couv = vide ? l * (l < 260 ? .3f : .4f) : Math.min(h * .68f, l * .36f);
            v.setImageViewBitmap(R.id.widget_affiche, vide ? lecteurs(ctx, l, h, couv) : lecture(ctx, e, l, h, couv));
            v.setTextViewText(R.id.widget_titre, vide ? ctx.getString(R.string.widget_vide_titre) : e.optString("t", ""));
            v.setTextViewText(R.id.widget_sous_titre, vide ? ctx.getString(R.string.widget_vide_sous_titre) : ou(ctx, e, l < 200 ? "\n" : " · "));
            v.setTextColor(R.id.widget_titre, ctx.getColor(vide ? R.color.affiche_encre : R.color.affiche_clair));
            v.setTextColor(R.id.widget_sous_titre, ctx.getColor(vide ? R.color.affiche_encre_douce : R.color.affiche_clair_doux));
            int corps = h >= 100 && !(vide && l < 260) ? 20 : vide && l < 200 ? 14 : 16;
            if (!vide) corps = sansCouper(ctx, e.optString("t", ""), corps, l - couv - 28);
            v.setTextViewTextSize(R.id.widget_titre, TypedValue.COMPLEX_UNIT_SP, corps);
            // Étroit, le chapitre et la page ont chacun leur ligne, et le titre en rend une.
            v.setInt(R.id.widget_titre, "setMaxLines", h >= (l < 200 ? 100 : 85) ? 2 : 1);
            v.setInt(R.id.widget_sous_titre, "setMaxLines", vide && l < 260 && h >= 95 ? 3 : (vide ? l < 300 : l < 200) && h >= 64 ? 2 : 1);
            v.setViewPadding(R.id.widget_texte, Widgets.px(ctx, couv + (vide ? 10 : 14)), Widgets.px(ctx, 6), Widgets.px(ctx, vide ? 8 : 14), Widgets.px(ctx, 10));
            v.setOnClickPendingIntent(android.R.id.background, Widgets.ouvrir(ctx, e.optString("l", "")));
            return v;
        });
    }

    /** Étroit, « Chainsaw » se coupait en « Chai / nsaw » : le titre rapetisse jusqu'à ce que son plus long mot tienne. */
    private static int sansCouper(Context ctx, String titre, int corps, float largeur) {
        Paint p = new Paint();
        p.setTypeface(Typeface.create("serif", Typeface.BOLD));
        for (; corps > 12; corps--) {
            p.setTextSize(corps * ctx.getResources().getConfiguration().fontScale);
            float plusLong = 0;
            for (String mot : titre.split("\\s+")) plusLong = Math.max(plusLong, p.measureText(mot));
            if (plusLong <= largeur) break;
        }
        return corps;
    }

    /** « Chapitre 129 · page 4/47 ». */
    private static String ou(Context ctx, JSONObject e, String lien) {
        if (!e.has("ch")) return e.optString("s", "");   // gardé par une version d'avant
        String ch = e.optString("ch", "");
        int pages = e.optInt("pages", 0), pct = e.optInt("p", 0);
        String debut = ch.isEmpty() ? "" : ctx.getString(R.string.widget_chapitre, ch);
        String detail = pages > 0 ? ctx.getString(R.string.widget_page, e.optInt("page", 0), pages) : pct > 0 ? pct + " %" : "";
        return debut + (debut.isEmpty() || detail.isEmpty() ? "" : lien) + detail;
    }

    /** La couverture entière sur son propre décor assombri, comme en tête de l'accueil ; l'avancement en bas. */
    private static Bitmap lecture(Context ctx, JSONObject e, int l, int h, float couv) {
        Bitmap b = Widgets.couvertureOuPlanche(ctx, e);
        Affiche a = new Affiche(ctx, l, h).fond(ctx.getColor(R.color.affiche_sumi));
        // Réduite à quelques points puis agrandie : un flou, sans le calculer.
        if (b != null) a.poser(Bitmap.createScaledBitmap(b, 8, 12, true), a.tout(), .5f, .3f, null);
        a.fond(Affiche.teinte(ctx.getColor(R.color.affiche_sumi), .68f));
        a.poser(b, new RectF(0, 0, couv, h), .5f, .2f, null);
        int pct = e.optInt("p", 0);
        if (pct > 0) {
            Paint p = new Paint();
            p.setColor(Affiche.teinte(ctx.getColor(R.color.affiche_clair), .24f));
            a.toile.drawRect(0, h - 4, l, h, p);
            p.setColor(ctx.getColor(R.color.affiche_vif));
            a.toile.drawRect(0, h - 4, l * Math.min(100, pct) / 100f, h, p);
        }
        return a.rendre(false);
    }

    /** Rien en cours : les deux lecteurs de Hokusai. */
    private static Bitmap lecteurs(Context ctx, int l, int h, float couv) {
        int papier = ctx.getColor(R.color.affiche_planche);
        return new Affiche(ctx, l, h).fond(papier)
                .poser(Affiche.estampe(ctx, R.drawable.widget_lecteurs), new RectF(0, 0, couv, h), .5f, .16f, null)
                .voile(papier, true, new float[] { 0, .28f, .4f, 1 }, new float[] { 0, 0, 1, 1 })
                .rendre(false);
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
