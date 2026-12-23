package app.inko.mobile;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONException;
import org.json.JSONObject;

import java.time.LocalDate;

/**
 * « Mon objectif » : les chapitres des sept derniers jours et les jours d'affilée (PLT-12).
 *
 * La page donne un compte PAR JOUR, pas un total : le widget refait la somme à
 * chaque réveil. Un total gardé tel quel annoncerait encore, dix jours plus
 * tard, un objectif atteint la semaine d'avant.
 */
public class WidgetObjectif extends AppWidgetProvider {

    @Override
    public void onUpdate(Context ctx, AppWidgetManager g, int[] ids) { for (int id : ids) peindre(ctx, g, id); }

    @Override
    public void onAppWidgetOptionsChanged(Context ctx, AppWidgetManager g, int id, Bundle options) { peindre(ctx, g, id); }

    /** Un chapitre de plus aujourd'hui, et la série de jours qui continue ou repart. */
    static void lu(Context ctx) throws JSONException {
        JSONObject d = Widgets.donnees(ctx, Widgets.OBJECTIF);
        if (d.optInt("cible", 0) <= 0) return;   // la page n'a encore rien dit
        LocalDate auj = LocalDate.now();
        JSONObject jours = d.optJSONObject("jours");
        if (jours == null) jours = new JSONObject();
        String cle = auj.toString(), dernier = d.optString("dernier", "");
        jours.put(cle, jours.optInt(cle, 0) + 1);
        if (!cle.equals(dernier)) d.put("serie", auj.minusDays(1).toString().equals(dernier) ? d.optInt("serie", 0) + 1 : 1);
        Widgets.garder(ctx, Widgets.OBJECTIF, d.put("jours", jours).put("dernier", cle).toString());
    }

    static void peindre(Context ctx, AppWidgetManager g, int id) {
        JSONObject d = Widgets.donnees(ctx, Widgets.OBJECTIF);
        JSONObject jours = d.optJSONObject("jours");
        int cible = d.optInt("cible", 0), lus = 0;
        LocalDate auj = LocalDate.now();
        if (jours != null) for (int i = 0; i < 7; i++) lus += jours.optInt(auj.minusDays(i).toString(), 0);

        RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_objectif);
        v.setOnClickPendingIntent(android.R.id.background, Widgets.ouvrir(ctx, "/stats.html"));
        boolean attend = cible <= 0;
        v.setImageViewBitmap(R.id.widget_image, anneau(ctx, attend ? 0 : Math.min(1f, (float) lus / cible)));
        v.setTextViewText(R.id.widget_compte, attend ? "–" : String.valueOf(lus));
        v.setTextViewText(R.id.widget_titre, attend ? ctx.getString(R.string.widget_objectif_attente)
                : lus >= cible ? ctx.getString(R.string.widget_objectif_atteint) : ctx.getString(R.string.widget_objectif_reste, cible - lus));
        // La série de jours tient encore aujourd'hui si l'on a lu hier.
        String dernier = d.optString("dernier", "");
        int serie = dernier.compareTo(auj.minusDays(1).toString()) >= 0 ? d.optInt("serie", 0) : 0;
        v.setViewVisibility(R.id.widget_sous_titre, attend || serie < 2 ? View.GONE : View.VISIBLE);
        v.setTextViewText(R.id.widget_sous_titre, ctx.getString(R.string.widget_objectif_serie, serie));
        g.updateAppWidget(id, v);
    }

    /** L'anneau du profil. Les deux gris sont translucides : le même dessin va au clair et au sombre. */
    private static Bitmap anneau(Context ctx, float part) {
        float dp = Math.min(3f, ctx.getResources().getDisplayMetrics().density), trait = 6 * dp;
        int c = Math.round(60 * dp);
        Bitmap b = Bitmap.createBitmap(c, c, Bitmap.Config.ARGB_8888);
        Canvas toile = new Canvas(b);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(trait);
        p.setStrokeCap(Paint.Cap.ROUND);
        RectF r = new RectF(trait / 2, trait / 2, c - trait / 2, c - trait / 2);
        p.setColor(ctx.getColor(R.color.widget_creux));
        toile.drawArc(r, 0, 360, false, p);
        if (part > 0) {
            p.setColor(ctx.getColor(R.color.widget_vif));
            toile.drawArc(r, -90, 360 * part, false, p);
        }
        return b;
    }
}
