package app.inko.mobile;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Shader;

/**
 * L'image de fond d'un widget (UXD-132) : une estampe ou une couverture, un
 * voile sous le texte, des coins ronds. Toutes les mesures sont en dp.
 *
 * Les œuvres sont du domaine public, les mêmes que dans l'application : NOTICE.md.
 */
final class Affiche {

    /** Une RemoteViews trop lourde fait disparaître le widget : 300 000 points, soit 1,2 Mo. */
    private static final float POINTS_MAX = 300_000f;

    final float largeur, hauteur;
    final Canvas toile;
    private final Context ctx;
    private final Bitmap image;
    private final float echelle;

    Affiche(Context ctx, float largeur, float hauteur) {
        this.ctx = ctx;
        this.largeur = largeur;
        this.hauteur = hauteur;
        echelle = (float) Math.min(Math.min(2.5f, ctx.getResources().getDisplayMetrics().density), Math.sqrt(POINTS_MAX / (largeur * hauteur)));
        image = Bitmap.createBitmap(Math.max(1, Math.round(largeur * echelle)), Math.max(1, Math.round(hauteur * echelle)), Bitmap.Config.ARGB_8888);
        toile = new Canvas(image);
        toile.scale(echelle, echelle);
    }

    static Bitmap estampe(Context ctx, int dessin) { return BitmapFactory.decodeResource(ctx.getResources(), dessin); }

    static int teinte(int couleur, float opacite) { return (Math.round(opacite * 255) << 24) | (couleur & 0xffffff); }

    Affiche fond(int couleur) {
        Paint p = new Paint();
        p.setColor(couleur);
        toile.drawRect(0, 0, largeur, hauteur, p);
        return this;
    }

    /** L'image remplit le cadre ; `fx` et `fy` disent quelle partie on garde quand elle déborde (0 à 1). */
    Affiche poser(Bitmap b, RectF cadre, float fx, float fy, Paint encre) {
        if (b == null) return this;   // mémoire pleine : le fond suffit
        float l = cadre.right - cadre.left, h = cadre.bottom - cadre.top;
        float z = Math.max(l / b.getWidth(), h / b.getHeight()), bl = b.getWidth() * z, bh = b.getHeight() * z;
        float x = cadre.left + (l - bl) * fx, y = cadre.top + (h - bh) * fy;
        toile.save();
        toile.clipRect(cadre);
        toile.drawBitmap(b, null, new RectF(x, y, x + bl, y + bh), encre == null ? new Paint(Paint.FILTER_BITMAP_FLAG) : encre);
        toile.restore();
        return this;
    }

    RectF tout() { return new RectF(0, 0, largeur, hauteur); }

    /** Un voile d'une seule couleur, dont l'opacité suit la largeur ou la hauteur. */
    Affiche voile(int couleur, boolean enLargeur, float[] places, float[] opacites) {
        int[] teintes = new int[opacites.length];
        for (int i = 0; i < teintes.length; i++) teintes[i] = teinte(couleur, opacites[i]);
        Paint p = new Paint();
        p.setShader(new LinearGradient(0, 0, enLargeur ? largeur : 0, enLargeur ? 0 : hauteur, teintes, places, Shader.TileMode.CLAMP));
        toile.drawRect(0, 0, largeur, hauteur, p);
        return this;
    }

    /** Les coins ronds, pour Android 11 et avant. `basCarre` : un bandeau, arrondi en haut seulement. */
    Bitmap rendre(boolean basCarre) {
        float rayon = ctx.getResources().getDimension(R.dimen.widget_rayon) / ctx.getResources().getDisplayMetrics().density * echelle;
        Bitmap b = Bitmap.createBitmap(image.getWidth(), image.getHeight(), Bitmap.Config.ARGB_8888);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setShader(new BitmapShader(image, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP));
        new Canvas(b).drawRoundRect(new RectF(0, 0, b.getWidth(), b.getHeight() + (basCarre ? 2 * rayon : 0)), rayon, rayon, p);
        return b;
    }
}
