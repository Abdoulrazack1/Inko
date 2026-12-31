package app.inko.mobile;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.icu.text.RelativeDateTimeFormatter;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.UnsupportedEncodingException;
import java.net.URLDecoder;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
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

    /** Le bandeau et une rangée, en dp : widget_liste.xml et widget_ligne.xml comptent pareil. */
    private static final int BANDEAU = 54, RANGEE = 64;

    static void peindre(Context brut, AppWidgetManager g, int id) {
        Context ctx = Widgets.enLangue(brut);
        JSONObject d = Widgets.donnees(ctx, Widgets.NOUVEAUTES);
        JSONArray liste = Widgets.entrees(d);
        Widgets.afficher(ctx, g, id, 250, 118, (l, h) -> faire(ctx, d, liste, l, h));
    }

    private static RemoteViews faire(Context ctx, JSONObject d, JSONArray l, int largeur, int hauteur) {
        RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_liste);
        v.setOnClickPendingIntent(android.R.id.background, Widgets.ouvrir(ctx, "/accueil.html"));
        v.removeAllViews(R.id.widget_entrees);
        v.setTextViewText(R.id.widget_surtitre, ctx.getString(R.string.widget_nouveautes));
        v.setTextViewText(R.id.widget_vide_titre, ctx.getString(R.string.widget_nouveautes));
        boolean vide = l.length() == 0;
        v.setViewVisibility(R.id.widget_plein, vide ? View.GONE : View.VISIBLE);
        v.setViewVisibility(R.id.widget_vide_bloc, vide ? View.VISIBLE : View.GONE);
        if (vide) {
            // Jamais rien reçu, et tout est lu, ne se disent pas pareil.
            v.setTextViewText(R.id.widget_vide, ctx.getString(d.has("entrees") ? R.string.widget_nouveautes_vide : R.string.widget_attente));
            v.setImageViewBitmap(R.id.widget_affiche, oies(ctx, largeur, hauteur, .4f, .2f).rendre(false));
            v.setViewPadding(R.id.widget_vide_texte, Widgets.px(ctx, 16), 0, Widgets.px(ctx, largeur * .4f), 0);
            return v;
        }
        v.setImageViewBitmap(R.id.widget_bandeau, oies(ctx, largeur, BANDEAU, 0, .38f).rendre(true));
        int total = d.optInt("total", l.length());
        v.setTextViewText(R.id.widget_compte, total > 0 ? String.valueOf(total) : "");
        int place = Widgets.borner((hauteur - BANDEAU) / RANGEE, 1, Widgets.ENTREES_MAX);
        for (int i = 0; i < Math.min(place, l.length()); i++) {
            JSONObject e = l.optJSONObject(i);
            if (e == null) continue;
            RemoteViews r = new RemoteViews(ctx.getPackageName(), R.layout.widget_ligne);
            r.setImageViewBitmap(R.id.widget_image, Widgets.vignette(ctx, e, 36, 54));
            r.setTextViewText(R.id.widget_titre, e.optString("t", ""));
            r.setTextViewText(R.id.widget_sous_titre, dire(ctx, e));
            r.setOnClickPendingIntent(R.id.widget_ligne, Widgets.ouvrir(ctx, e.optString("l", "")));
            v.addView(R.id.widget_entrees, r);
        }
        return v;
    }

    /** Les oies de Hiroshige arrivent par la droite ; le papier garde la gauche pour le texte. */
    private static Affiche oies(Context ctx, int l, int h, float fx, float fy) {
        Affiche a = new Affiche(ctx, l, h);
        return a.poser(Affiche.estampe(ctx, R.drawable.widget_oies), a.tout(), fx, fy, null)
                .voile(ctx.getColor(R.color.scene_jour), true, new float[] { 0, .45f, .75f, 1 }, new float[] { .96f, .86f, 0, 0 });
    }

    /** « 3 chapitres à lire · hier ». L'ancienneté se calcule ici : la page n'est plus là pour la corriger. */
    private static String dire(Context ctx, JSONObject e) {
        int n = e.optInt("n", 0);
        String quoi = n > 1 ? ctx.getString(R.string.widget_a_lire_n, n) : n == 1 ? ctx.getString(R.string.widget_a_lire_1) : e.optString("s", "");
        long le = e.optLong("le", 0);
        if (le <= 0) return quoi;
        Locale langue = Widgets.locale(ctx);
        String quand = quand(langue, le);
        return quoi.isEmpty() ? quand : quoi + " · " + quand.toLowerCase(langue);
    }

    /** « aujourd'hui », « hier », « il y a 3 jours » : DateUtils ne parle que la langue du téléphone. */
    private static String quand(Locale langue, long le) {
        long jours = Math.max(0, ChronoUnit.DAYS.between(Instant.ofEpochMilli(le).atZone(ZoneId.systemDefault()).toLocalDate(), LocalDate.now()));
        RelativeDateTimeFormatter f = RelativeDateTimeFormatter.getInstance(langue);
        if (jours == 0) return f.format(RelativeDateTimeFormatter.Direction.THIS, RelativeDateTimeFormatter.AbsoluteUnit.DAY);
        if (jours == 1) return f.format(RelativeDateTimeFormatter.Direction.LAST, RelativeDateTimeFormatter.AbsoluteUnit.DAY);
        if (jours >= 365) return f.format(jours / 365, RelativeDateTimeFormatter.Direction.LAST, RelativeDateTimeFormatter.RelativeUnit.YEARS);
        if (jours >= 60) return f.format(jours / 30, RelativeDateTimeFormatter.Direction.LAST, RelativeDateTimeFormatter.RelativeUnit.MONTHS);
        return f.format(jours, RelativeDateTimeFormatter.Direction.LAST, RelativeDateTimeFormatter.RelativeUnit.DAYS);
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
