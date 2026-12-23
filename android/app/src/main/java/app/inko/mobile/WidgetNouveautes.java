package app.inko.mobile;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.os.Bundle;
import android.text.format.DateUtils;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.UnsupportedEncodingException;
import java.net.URLDecoder;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * « Nouveaux chapitres » : les séries en cours qui ont quelque chose à lire (PLT-12).
 *
 * La page d'accueil pousse sa propre liste. Entre deux ouvertures, {@link VeilleWorker}
 * y ajoute ce qu'il vient d'annoncer : c'est le hub qui a décidé, une seule fois.
 */
public class WidgetNouveautes extends AppWidgetProvider {

    @Override
    public void onUpdate(Context ctx, AppWidgetManager g, int[] ids) { for (int id : ids) peindre(ctx, g, id); }

    @Override
    public void onAppWidgetOptionsChanged(Context ctx, AppWidgetManager g, int id, Bundle options) { peindre(ctx, g, id); }

    static void peindre(Context ctx, AppWidgetManager g, int id) {
        JSONObject d = Widgets.donnees(ctx, Widgets.NOUVEAUTES);
        JSONArray l = Widgets.entrees(d);
        RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_liste);
        v.setTextViewText(R.id.widget_surtitre, ctx.getString(R.string.widget_nouveautes));
        v.setOnClickPendingIntent(android.R.id.background, Widgets.ouvrir(ctx, "/accueil.html"));
        v.removeAllViews(R.id.widget_entrees);
        boolean vide = l.length() == 0;
        v.setViewVisibility(R.id.widget_vide, vide ? View.VISIBLE : View.GONE);
        // Jamais rien reçu, et tout est lu, ne se disent pas pareil.
        v.setTextViewText(R.id.widget_vide, ctx.getString(d.has("entrees") ? R.string.widget_nouveautes_vide : R.string.widget_attente));
        int total = d.optInt("total", l.length());
        v.setTextViewText(R.id.widget_compte, total > 0 ? String.valueOf(total) : "");

        // En-tête et marges : 50 dp. Une rangée : 60.
        int place = Widgets.borner((Widgets.hauteur(g, id) - 50) / 60, 1, Widgets.ENTREES_MAX);
        for (int i = 0; i < Math.min(place, l.length()); i++) {
            JSONObject e = l.optJSONObject(i);
            if (e == null) continue;
            RemoteViews r = new RemoteViews(ctx.getPackageName(), R.layout.widget_ligne);
            r.setImageViewBitmap(R.id.widget_image, Widgets.vignette(ctx, e, 34, 51));
            r.setTextViewText(R.id.widget_titre, e.optString("t", ""));
            r.setTextViewText(R.id.widget_sous_titre, dire(ctx, e));
            r.setOnClickPendingIntent(R.id.widget_ligne, Widgets.ouvrir(ctx, e.optString("l", "")));
            v.addView(R.id.widget_entrees, r);
        }
        g.updateAppWidget(id, v);
    }

    /** « 3 chapitres à lire · hier ». L'ancienneté se calcule ici : la page n'est plus là pour la corriger. */
    private static String dire(Context ctx, JSONObject e) {
        int n = e.optInt("n", 0);
        String quoi = n > 1 ? ctx.getString(R.string.widget_a_lire_n, n) : n == 1 ? ctx.getString(R.string.widget_a_lire_1) : e.optString("s", "");
        long le = e.optLong("le", 0);
        if (le <= 0) return quoi;
        CharSequence quand = DateUtils.getRelativeTimeSpanString(le, System.currentTimeMillis(), DateUtils.DAY_IN_MILLIS);
        return quoi.isEmpty() ? quand.toString() : quoi + " · " + quand.toString().toLowerCase(Locale.getDefault());
    }

    /**
     * Un chapitre que la veille vient d'annoncer passe en tête ; la même série
     * n'y est pas deux fois. Le hub écrit « 3 nouveaux chapitres », puis
     * « Titre · 3 chapitres à lire » (updates.js, `contenuNotification`).
     */
    static void annoncer(Context ctx, String titre, String corps, String lien) {
        String serie = serie(lien);
        if (serie.isEmpty()) return;   // un résumé, pas une série
        JSONObject d = Widgets.donnees(ctx, Widgets.NOUVEAUTES);
        JSONArray avant = Widgets.entrees(d), tout = new JSONArray();
        Matcher combien = Pattern.compile("^(\\d{1,4}) nouveaux").matcher(titre);
        try {
            JSONObject neuf = new JSONObject().put("t", corps.split(" · | reprend : ", 2)[0]).put("l", lien)
                    .put("n", combien.find() ? Integer.parseInt(combien.group(1)) : 1).put("le", System.currentTimeMillis());
            tout.put(neuf);
            boolean deja = false;
            for (int i = 0; i < avant.length(); i++) {
                JSONObject e = avant.optJSONObject(i);
                if (e == null) continue;
                if (serie.equals(serie(e.optString("l", "")))) {
                    deja = true;
                    neuf.put("t", e.optString("t", "")).put("c", e.optString("c", ""));
                } else if (tout.length() < Widgets.ENTREES_MAX) tout.put(e);
            }
            d.put("entrees", tout).put("total", d.optInt("total", avant.length()) + (deja ? 0 : 1));
            Widgets.garder(ctx, Widgets.NOUVEAUTES, d.toString());
        } catch (JSONException e) { /* une notification illisible : le widget garde ce qu'il montrait */ }
    }

    /** Un chapitre de cette série vient d'être fini sur ce téléphone. */
    static void lu(Context ctx, String serie) throws JSONException {
        JSONObject d = Widgets.donnees(ctx, Widgets.NOUVEAUTES);
        JSONArray avant = Widgets.entrees(d), tout = new JSONArray();
        boolean vue = false;
        for (int i = 0; i < avant.length(); i++) {
            JSONObject e = avant.optJSONObject(i);
            if (e == null) continue;
            if (!serie.equals(serie(e.optString("l", "")))) { tout.put(e); continue; }
            vue = true;
            int reste = e.optInt("n", 0) - 1;
            if (reste > 0) tout.put(e.put("n", reste));
            else d.put("total", Math.max(0, d.optInt("total", avant.length()) - 1));
        }
        if (vue) Widgets.garder(ctx, Widgets.NOUVEAUTES, d.put("entrees", tout).toString());
    }

    /** L'identifiant de la série dans un lien d'Inko. La page et le hub n'encodent pas pareil : on compare décodé. */
    static String serie(String lien) {
        Matcher m = Pattern.compile("[?&](?:manga|id)=([^&]+)").matcher(lien == null ? "" : lien);
        if (!m.find()) return "";
        try { return URLDecoder.decode(m.group(1), "UTF-8"); }
        catch (UnsupportedEncodingException | IllegalArgumentException e) { return m.group(1); }
    }
}
