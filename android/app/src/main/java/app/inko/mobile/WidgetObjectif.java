package app.inko.mobile;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.ColorMatrix;
import android.graphics.ColorMatrixColorFilter;
import android.graphics.Paint;
import android.graphics.RectF;
import android.os.Bundle;
import android.util.TypedValue;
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

    static void peindre(Context brut, AppWidgetManager g, int id) {
        Context ctx = Widgets.enLangue(brut);
        JSONObject d = Widgets.donnees(ctx, Widgets.OBJECTIF);
        JSONObject jours = d.optJSONObject("jours");
        int cible = d.optInt("cible", 0), somme = 0;
        LocalDate auj = LocalDate.now();
        if (jours != null) for (int i = 0; i < 7; i++) somme += jours.optInt(auj.minusDays(i).toString(), 0);
        // La série de jours tient encore aujourd'hui si l'on a lu hier.
        String dernier = d.optString("dernier", "");
        int serie = dernier.compareTo(auj.minusDays(1).toString()) >= 0 ? d.optInt("serie", 0) : 0;
        int lus = somme;
        boolean attend = cible <= 0;

        Widgets.afficher(ctx, g, id, 180, 70, (l, h) -> {
            RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_objectif);
            v.setOnClickPendingIntent(android.R.id.background, Widgets.ouvrir(ctx, "/stats.html"));
            v.setImageViewBitmap(R.id.widget_affiche, vague(ctx, l, h, attend ? 0 : Math.min(1f, (float) lus / cible)));
            v.setViewPadding(R.id.widget_texte, Widgets.px(ctx, l * .46f), Widgets.px(ctx, 4), Widgets.px(ctx, 12), Widgets.px(ctx, 4));
            v.setViewVisibility(R.id.widget_compte, attend ? View.GONE : View.VISIBLE);
            v.setTextViewText(R.id.widget_compte, lus + " / " + cible);
            v.setTextViewTextSize(R.id.widget_compte, TypedValue.COMPLEX_UNIT_SP, h >= 100 ? 28 : 20);
            v.setTextViewText(R.id.widget_titre, attend ? ctx.getString(R.string.widget_objectif_attente)
                    : lus >= cible ? ctx.getString(R.string.widget_objectif_atteint) : ctx.getString(R.string.widget_objectif_reste, cible - lus));
            v.setViewVisibility(R.id.widget_sous_titre, attend || serie < 2 || h < 100 ? View.GONE : View.VISIBLE);
            v.setTextViewText(R.id.widget_sous_titre, ctx.getString(R.string.widget_objectif_serie, serie));
            return v;
        });
    }

    /** La vague de Hokusai, grise, reprend ses couleurs de bas en haut à mesure qu'on lit. */
    private static Bitmap vague(Context ctx, int l, int h, float part) {
        int papier = ctx.getColor(R.color.scene_jour);
        Bitmap b = Affiche.estampe(ctx, R.drawable.widget_vague);
        RectF cadre = new RectF(0, 0, l * .62f, h);
        ColorMatrix m = new ColorMatrix();
        m.setSaturation(0);
        Paint gris = new Paint(Paint.FILTER_BITMAP_FLAG);
        gris.setColorFilter(new ColorMatrixColorFilter(m));
        gris.setAlpha(150);
        Affiche a = new Affiche(ctx, l, h).fond(ctx.getColor(R.color.affiche_clair)).poser(b, cadre, 0, .45f, gris);
        a.toile.save();
        a.toile.clipRect(new RectF(0, h * (1 - part), l, h));
        a.poser(b, cadre, 0, .45f, null);
        a.toile.restore();
        return a.voile(papier, true, new float[] { 0, .3f, .52f, 1 }, new float[] { 0, 0, 1, 1 }).rendre(false);
    }
}
