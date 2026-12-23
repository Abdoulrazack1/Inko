package app.inko.mobile;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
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
        JSONArray l = Widgets.entrees(d);
        RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_file);
        v.setOnClickPendingIntent(android.R.id.background, Widgets.ouvrir(ctx, "/accueil.html"));
        v.removeAllViews(R.id.widget_entrees);
        v.setViewVisibility(R.id.widget_vide, l.length() == 0 ? View.VISIBLE : View.GONE);
        int total = d.optInt("total", l.length());
        v.setTextViewText(R.id.widget_compte, total > 0 ? String.valueOf(total) : "");

        // La couverture prend la hauteur offerte, titre et en-tête ôtés, et le
        // nombre de colonnes suit : jamais une couverture coupée.
        int haut = Widgets.borner(Widgets.hauteur(g, id) - 78, 66, 168), large = haut * 2 / 3;
        int place = Widgets.borner((Widgets.largeur(g, id) - 28 + 10) / (large + 10), 1, Widgets.ENTREES_MAX);
        for (int i = 0; i < Math.min(place, l.length()); i++) {
            JSONObject e = l.optJSONObject(i);
            if (e == null) continue;
            RemoteViews c = new RemoteViews(ctx.getPackageName(), R.layout.widget_couverture);
            c.setImageViewBitmap(R.id.widget_image, Widgets.vignette(ctx, e, large, haut));
            c.setTextViewText(R.id.widget_titre, e.optString("t", ""));
            c.setInt(R.id.widget_titre, "setMaxWidth", Math.round(large * ctx.getResources().getDisplayMetrics().density));
            c.setOnClickPendingIntent(R.id.widget_ligne, Widgets.ouvrir(ctx, e.optString("l", "")));
            v.addView(R.id.widget_entrees, c);
        }
        g.updateAppWidget(id, v);
    }
}
