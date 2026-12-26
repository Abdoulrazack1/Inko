package app.inko.mobile;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.graphics.Bitmap;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

/** « À lire ensuite » : la file, en couvertures (PLT-12). On choisit avec les yeux. */
public class WidgetFile extends AppWidgetProvider {

    @Override
    public void onUpdate(Context ctx, AppWidgetManager g, int[] ids) { for (int id : ids) peindre(ctx, g, id); }

    @Override
    public void onAppWidgetOptionsChanged(Context ctx, AppWidgetManager g, int id, Bundle options) { peindre(ctx, g, id); }

    static void peindre(Context brut, AppWidgetManager g, int id) {
        Context ctx = Widgets.enLangue(brut);
        JSONObject d = Widgets.donnees(ctx, Widgets.FILE);
        JSONArray liste = Widgets.entrees(d);
        Widgets.afficher(ctx, g, id, 250, 180, (l, h) -> faire(ctx, d, liste, l, h));
    }

    private static RemoteViews faire(Context ctx, JSONObject d, JSONArray l, int largeur, int hauteur) {
        RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_file);
        v.setOnClickPendingIntent(android.R.id.background, Widgets.ouvrir(ctx, "/accueil.html"));
        v.removeAllViews(R.id.widget_entrees);
        v.setTextViewText(R.id.widget_surtitre, ctx.getString(R.string.widget_file));
        v.setTextViewText(R.id.widget_vide, ctx.getString(R.string.widget_file_vide));
        boolean vide = l.length() == 0;
        v.setImageViewBitmap(R.id.widget_affiche, prunier(ctx, largeur, hauteur, vide));
        v.setViewVisibility(R.id.widget_vide, vide ? View.VISIBLE : View.GONE);
        v.setViewVisibility(R.id.widget_entrees, vide ? View.GONE : View.VISIBLE);
        // Étroit, le conseil prend toute la largeur ; haut, il a droit à plus de lignes.
        v.setViewPadding(R.id.widget_vide, 0, 0, largeur < 220 ? 0 : Widgets.px(ctx, largeur * .32f), 0);
        v.setInt(R.id.widget_vide, "setMaxLines", Math.max(2, (hauteur - 56) / 18));
        int total = d.optInt("total", l.length());
        v.setTextViewText(R.id.widget_compte, total > 0 ? String.valueOf(total) : "");

        // Une rangée, ou deux si l'on y voit plus de séries. La couverture prend
        // la hauteur offerte, titres et penché ôtés : jamais coupée.
        int offerte = largeur - 28, rangees = 1, haut = hautPour(hauteur, 1);
        int n = Math.min(l.length(), parRangee(offerte, haut));
        int deux = hautPour(hauteur, 2), nDeux = Math.min(l.length(), 2 * parRangee(offerte, deux));
        if (deux >= 70 && nDeux > n) { rangees = 2; haut = deux; n = nDeux; }
        if (n == 0) return v;
        int large = haut * 2 / 3, cols = (n + rangees - 1) / rangees;
        // Serrées comme des cartes en main : la place en trop va aux bords, pas entre elles.
        int place = Math.min(offerte / cols, Math.round(large * 1.4f));
        for (int r = 0; r < rangees; r++) {
            int debut = r * cols, combien = Math.min(cols, n - debut);
            RemoteViews ligne = new RemoteViews(ctx.getPackageName(), R.layout.widget_rangee);
            int bord = Widgets.px(ctx, (offerte - combien * place) / 2f);
            ligne.setViewPadding(R.id.widget_rangee, bord, 0, bord, 0);
            for (int i = 0; i < combien; i++) {
                JSONObject e = l.optJSONObject(debut + i);
                if (e == null) continue;
                RemoteViews c = new RemoteViews(ctx.getPackageName(), R.layout.widget_couverture);
                // En demi-lune, comme l'éventail de l'accueil : droite au milieu, penchée et plus basse vers les bords.
                float ecart = i - (combien - 1) / 2f;
                c.setImageViewBitmap(R.id.widget_image, Widgets.vignette(ctx, e, large, haut, ecart * (combien > 4 ? 4 : 6), Math.min(rangees > 1 ? 6 : 18, ecart * ecart * 6)));
                c.setTextViewText(R.id.widget_titre, e.optString("t", ""));
                c.setInt(R.id.widget_titre, "setMaxWidth", Widgets.px(ctx, place - 6));
                c.setOnClickPendingIntent(R.id.widget_ligne, Widgets.ouvrir(ctx, e.optString("l", "")));
                ligne.addView(R.id.widget_rangee, c);
            }
            v.addView(R.id.widget_entrees, ligne);
        }
        return v;
    }

    /** La hauteur d'une couverture : 46 dp de titre et de marges, 60 par rangée pour son nom, son ombre et son penché. */
    private static int hautPour(int hauteur, int rangees) { return Widgets.borner((hauteur - 46) / rangees - 60, 60, 200); }

    private static int parRangee(int largeur, int haut) { return Widgets.borner(Math.round(largeur / (haut * 2 / 3 * 1.2f)), 1, Widgets.ENTREES_MAX); }

    /** Le prunier de Harunobu, la nuit. Vide, on voit la lanterne ; sinon les fleurs, au-dessus des couvertures. */
    private static Bitmap prunier(Context ctx, int l, int h, boolean vide) {
        int nuit = ctx.getColor(R.color.affiche_sumi);
        Affiche a = new Affiche(ctx, l, h).fond(nuit);
        a.poser(Affiche.estampe(ctx, R.drawable.widget_prunier), a.tout(), .5f, vide ? .7f : 0, null);
        if (vide) a.voile(nuit, true, new float[] { 0, .5f, 1 }, new float[] { .9f, .66f, 0 });
        else a.voile(nuit, false, new float[] { 0, .45f, 1 }, new float[] { .3f, .4f, .9f });
        return a.rendre(false);
    }
}
