package app.inko.mobile;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.BitmapShader;
import android.graphics.Shader;
import android.os.Bundle;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/**
 * Ce que les quatre widgets partagent (PLT-12).
 *
 * Même sens que {@link WidgetReprise} : la page pousse ses données, le widget
 * peint ce qu'il trouve. Un widget est réveillé par le lanceur, souvent sans
 * page, sans session et sans réseau : tout ce qu'il montre est donc déjà là,
 * couvertures comprises, dans l'espace privé de l'application.
 */
final class Widgets {

    static final String PREFS = WidgetReprise.PREFS;
    static final String REPRISE = "reprise", NOUVEAUTES = "nouveautes", FILE = "file", OBJECTIF = "objectif";
    /** La langue choisie dans Inko, telle que la page la donne. */
    static final String LANGUE = "langue";
    static final String[] TYPES = { REPRISE, NOUVEAUTES, FILE, OBJECTIF };
    /** Au-delà, une RemoteViews pèse trop lourd et le widget disparaît. */
    static final int ENTREES_MAX = 6;
    private static final int IMAGE_LARGEUR = 192, OCTETS_MAX = 6 * 1024 * 1024;

    private Widgets() {}

    static Class<? extends AppWidgetProvider> classe(String type) {
        switch (type) {
            case NOUVEAUTES: return WidgetNouveautes.class;
            case FILE: return WidgetFile.class;
            case OBJECTIF: return WidgetObjectif.class;
            default: return WidgetReprise.class;
        }
    }

    // ── Les données ─────────────────────────────────────────

    static SharedPreferences prefs(Context ctx) { return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    /** Vide si la page n'a encore rien dit, ou si ce qui est gardé ne se lit plus. */
    static JSONObject donnees(Context ctx, String type) {
        try { return new JSONObject(prefs(ctx).getString("donnees_" + type, "{}")); }
        catch (JSONException e) { return new JSONObject(); }
    }

    static void garder(Context ctx, String type, String json) {
        prefs(ctx).edit().putString("donnees_" + type, json).apply();
        menage(ctx);
        repeindre(ctx, type);
    }

    static JSONArray entrees(JSONObject d) {
        JSONArray l = d.optJSONArray("entrees");
        return l == null ? new JSONArray() : l;
    }

    /** Déconnexion, ou changement de profil : l'écran d'accueil oublie tout. */
    static void toutOublier(Context ctx) {
        String langue = prefs(ctx).getString(LANGUE, "");
        prefs(ctx).edit().clear().putString(LANGUE, langue).apply();
        menage(ctx);
        for (String t : TYPES) repeindre(ctx, t);
    }

    // ── La langue ───────────────────────────────────────────

    /** Les textes dans la langue d'Inko ; celle du téléphone tant que la page n'a rien dit. */
    static Context enLangue(Context ctx) {
        String code = prefs(ctx).getString(LANGUE, "");
        if (code.isEmpty()) return ctx;
        Configuration c = new Configuration(ctx.getResources().getConfiguration());
        c.setLocale(Locale.forLanguageTag(code));
        return ctx.createConfigurationContext(c);
    }

    static Locale locale(Context ctx) { return ctx.getResources().getConfiguration().getLocales().get(0); }

    // ── Peindre ─────────────────────────────────────────────

    static int[] ids(Context ctx, String type) {
        int[] ids = AppWidgetManager.getInstance(ctx).getAppWidgetIds(new ComponentName(ctx, classe(type)));
        return ids == null ? new int[0] : ids;
    }

    static void repeindre(Context ctx, String type) {
        AppWidgetManager g = AppWidgetManager.getInstance(ctx);
        for (int id : ids(ctx, type)) peindre(ctx, g, id, type);
    }

    static void peindre(Context ctx, AppWidgetManager g, int id, String type) {
        switch (type) {
            case NOUVEAUTES: WidgetNouveautes.peindre(ctx, g, id); break;
            case FILE: WidgetFile.peindre(ctx, g, id); break;
            case OBJECTIF: WidgetObjectif.peindre(ctx, g, id); break;
            default: WidgetReprise.peindre(ctx, g, id);
        }
    }

    /**
     * L'appui dépose la même intention qu'une notification : un seul chemin
     * d'entrée, validé par {@link RaccourcisPlugin}.
     */
    static PendingIntent ouvrir(Context ctx, String lien) {
        Intent i = new Intent(ctx, MainActivity.class);
        i.setAction(Intent.ACTION_MAIN);
        i.addCategory(Intent.CATEGORY_LAUNCHER);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (lien != null && !lien.isEmpty()) i.putExtra(RaccourcisPlugin.EXTRA_LIEN, lien);
        // Le code change avec le lien : à code égal, Android réutilise
        // l'intention d'avant, et toutes les rangées ouvriraient la même série.
        return PendingIntent.getActivity(ctx, lien == null ? 0 : lien.hashCode(), i,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** Un widget dessiné pour une taille donnée, en dp. */
    interface Dessin { RemoteViews faire(int largeur, int hauteur); }

    /**
     * Le lanceur donne deux tailles : debout (étroit, haut) et couché. Une image
     * faite pour l'une se déforme dans l'autre. Sur une tablette, on fait les
     * deux ; l'écran d'accueil d'un téléphone reste debout.
     */
    static void afficher(Context ctx, AppWidgetManager g, int id, int largeur, int hauteur, Dessin d) {
        Bundle o = g.getAppWidgetOptions(id);
        RemoteViews debout = d.faire(taille(o, AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, largeur), taille(o, AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, hauteur));
        if (ctx.getResources().getConfiguration().smallestScreenWidthDp < 600) { g.updateAppWidget(id, debout); return; }
        RemoteViews couche = d.faire(taille(o, AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, largeur), taille(o, AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, hauteur));
        g.updateAppWidget(id, new RemoteViews(couche, debout));
    }

    /** Un lanceur qui ne dit rien donne 0 : on prend la taille déclarée. */
    private static int taille(Bundle o, String quoi, int defaut) {
        int n = o == null ? 0 : o.getInt(quoi, 0);
        return n > 0 ? n : defaut;
    }

    static int px(Context ctx, float dp) { return Math.round(dp * ctx.getResources().getDisplayMetrics().density); }

    static int borner(int n, int min, int max) { return Math.max(min, Math.min(max, n)); }

    // ── Les couvertures ─────────────────────────────────────

    static File dossier(Context ctx) { return new File(ctx.getFilesDir(), "widgets"); }

    /** La clé vient de la page et devient un nom de fichier : rien d'autre que de l'hexadécimal. */
    static boolean cleValide(String cle) { return cle != null && cle.matches("[a-f0-9]{8,32}"); }

    static File image(Context ctx, String cle) { return new File(dossier(ctx), cle + ".jpg"); }

    /** Les couvertures citées par les données gardées. */
    static Set<String> citees(Context ctx) {
        Set<String> s = new HashSet<>();
        for (String t : TYPES) {
            JSONArray l = entrees(donnees(ctx, t));
            for (int i = 0; i < l.length(); i++) {
                JSONObject e = l.optJSONObject(i);
                if (e != null && cleValide(e.optString("c", ""))) s.add(e.optString("c", ""));
            }
        }
        return s;
    }

    /** Une série sortie des widgets n'y laisse pas sa couverture. */
    private static void menage(Context ctx) {
        File[] f = dossier(ctx).listFiles();
        if (f == null) return;
        Set<String> gardees = citees(ctx);
        for (File x : f) if (!gardees.contains(x.getName().replace(".jpg", ""))) x.delete();
    }

    /** À appeler hors du fil principal. @return faux si l'image n'est pas venue : le widget dessine l'initiale. */
    static boolean telecharger(Context ctx, String cle, String url, String agent) {
        if (!cleValide(cle) || url == null || !url.matches("https?://\\S{1,2000}")) return false;
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(10000);
            c.setReadTimeout(15000);
            c.setRequestProperty("User-Agent", Telechargeur.seNomme(c.getURL().getHost()) ? Telechargeur.AGENT : agent);
            c.setRequestProperty("Accept", "image/*");
            if (c.getResponseCode() != 200) return false;
            ByteArrayOutputStream o = new ByteArrayOutputStream();
            try (InputStream in = c.getInputStream()) {
                byte[] bloc = new byte[16384];
                for (int n; (n = in.read(bloc)) > 0;) {
                    o.write(bloc, 0, n);
                    if (o.size() > OCTETS_MAX) return false;
                }
            }
            byte[] brut = o.toByteArray();
            BitmapFactory.Options lu = new BitmapFactory.Options();
            lu.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(brut, 0, brut.length, lu);
            if (lu.outWidth <= 0) return false;
            lu.inJustDecodeBounds = false;
            lu.inSampleSize = Math.max(1, Integer.highestOneBit(lu.outWidth / IMAGE_LARGEUR));
            Bitmap b = BitmapFactory.decodeByteArray(brut, 0, brut.length, lu);
            if (b == null) return false;
            dossier(ctx).mkdirs();
            File part = new File(dossier(ctx), cle + ".part");
            try (FileOutputStream f = new FileOutputStream(part)) { b.compress(Bitmap.CompressFormat.JPEG, 85, f); }
            return part.renameTo(image(ctx, cle));
        } catch (IOException | RuntimeException e) {
            return false;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    /** La couverture gardée, ou nul si elle n'est pas (encore) venue. */
    static Bitmap couverture(Context ctx, JSONObject entree) {
        String cle = entree.optString("c", "");
        return cleValide(cle) ? BitmapFactory.decodeFile(image(ctx, cle).getPath()) : null;
    }

    private static final int[] PLANCHES = { R.drawable.widget_guerrier, R.drawable.widget_lecteurs, R.drawable.widget_prunier, R.drawable.widget_vague };

    /** Sans couverture : une œuvre ancienne, toujours la même pour une même série. */
    static Bitmap couvertureOuPlanche(Context ctx, JSONObject entree) {
        Bitmap b = couverture(ctx, entree);
        return b != null ? b : Affiche.estampe(ctx, PLANCHES[Math.floorMod(entree.optString("t", "").hashCode(), PLANCHES.length)]);
    }

    static Bitmap vignette(Context ctx, JSONObject entree, int largeurDp, int hauteurDp) {
        return vignette(ctx, entree, largeurDp, hauteurDp, 0, 0);
    }

    /**
     * La couverture aux coins ronds, penchée de `angle` degrés et descendue de
     * `chute` dp. Dessinée ici : une RemoteViews ne sait pas tourner une vue, ni,
     * avant Android 12, arrondir une image.
     */
    static Bitmap vignette(Context ctx, JSONObject entree, int largeurDp, int hauteurDp, float angle, float chute) {
        // 2,5 suffit à l'œil, et la transaction vers le lanceur est bornée.
        float dp = Math.min(2.5f, ctx.getResources().getDisplayMetrics().density);
        double a = Math.toRadians(Math.abs(angle));
        float ombre = angle == 0 && chute == 0 ? 0 : 5;
        float l = (float) (largeurDp * Math.cos(a) + hauteurDp * Math.sin(a)) + 2 * ombre;
        float h = (float) (largeurDp * Math.sin(a) + hauteurDp * Math.cos(a)) + 2 * ombre;
        Bitmap b = Bitmap.createBitmap(Math.round(l * dp), Math.round((h + chute) * dp), Bitmap.Config.ARGB_8888);
        b.setDensity(Math.round(160 * dp));   // sans quoi un écran plus fin la montrerait plus petite
        Canvas toile = new Canvas(b);
        toile.scale(dp, dp);
        toile.translate(l / 2, chute + h / 2);
        toile.rotate(angle);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
        Bitmap image = couvertureOuPlanche(ctx, entree);
        if (image != null) {
            float z = Math.max((float) largeurDp / image.getWidth(), (float) hauteurDp / image.getHeight());
            Matrix m = new Matrix();
            m.setScale(z, z);
            m.postTranslate(-image.getWidth() * z / 2, -image.getHeight() * z / 2);
            BitmapShader s = new BitmapShader(image, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
            s.setLocalMatrix(m);
            p.setShader(s);
        } else p.setColor(ctx.getColor(R.color.widget_creux));
        if (ombre > 0) p.setShadowLayer(ombre, 0, 1, 0x99000000);
        toile.drawRoundRect(new RectF(-largeurDp / 2f, -hauteurDp / 2f, largeurDp / 2f, hauteurDp / 2f), 5, 5, p);
        return b;
    }
}
