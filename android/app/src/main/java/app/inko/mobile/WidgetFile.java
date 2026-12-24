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

    static void peindre(Context ctx, AppWidgetManager g, int id) {
        JSONObject d = Widgets.donnees(ctx, Widgets.FILE);
        JSONArray liste = Widgets.entrees(d);
        Widgets.afficher(ctx, g, id, 250, 180, (l, h) -> faire(ctx, d, liste, l, h));
    }

    private static RemoteViews faire(Context ctx, JSONObject d, JSONArray l, int largeur, int hauteur) {
        RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_file);
        v.setOnClickPendingIntent(android.R.id.background, Widgets.ouvrir(ctx, "/accueil.html"));
        v.removeAllViews(R.id.widget_entrees);
        boolean vide = l.length() == 0;
        v.setImageViewBitmap(R.id.widget_affiche, prunier(ctx, largeur, hauteur, vide));
        v.setViewVisibility(R.id.widget_vide, vide ? View.VISIBLE : View.GONE);
        v.setViewVisibility(R.id.widget_entrees, vide ? View.GONE : View.VISIBLE);
        v.setViewPadding(R.id.widget_vide, 0, 0, Widgets.px(ctx, largeur * .32f), 0);
        int total = d.optInt("total", l.length());
        v.setTextViewText(R.id.widget_compte, total > 0 ? String.valueOf(total) : "");

        // La couverture prend la hauteur offerte, titres et penché ôtés, et le
        // nombre de colonnes suit : jamais une couverture coupée.
        int haut = Widgets.borner(hauteur - 108, 60, 168), large = haut * 2 / 3;
        int n = Math.min(l.length(), Widgets.borner(Math.round((largeur - 28) / (large * 1.2f)), 1, Widgets.ENTREES_MAX));
        int place = (largeur - 28) / Math.max(1, n);
        for (int i = 0; i < n; i++) {
            JSONObject e = l.optJSONObject(i);
            if (e == null) continue;
            RemoteViews c = new RemoteViews(ctx.getPackageName(), R.layout.widget_couverture);
            // En demi-lune, comme l'éventail de l'accueil : droite au milieu, penchée et plus basse vers les bords.
            float ecart = i - (n - 1) / 2f;
            c.setImageViewBitmap(R.id.widget_image, Widgets.vignette(ctx, e, large, haut, ecart * (n > 4 ? 4 : 6), Math.min(18, ecart * ecart * 6)));
            c.setTextViewText(R.id.widget_titre, e.optString("t", ""));
            c.setInt(R.id.widget_titre, "setMaxWidth", Widgets.px(ctx, place - 6));
            c.setOnClickPendingIntent(R.id.widget_ligne, Widgets.ouvrir(ctx, e.optString("l", "")));
            v.addView(R.id.widget_entrees, c);
        }
        return v;
    }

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
