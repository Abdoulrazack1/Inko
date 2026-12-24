package app.inko.mobile;

import android.animation.ValueAnimator;
import android.app.Activity;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RadialGradient;
import android.graphics.Shader;
import android.os.SystemClock;
import android.view.View;
import android.view.ViewGroup;

/**
 * Le passage, pendant que l'application s'ouvre (UXD-131).
 *
 * L'écran de démarrage ne montrait que le kanji de l'icône sur un aplat. Le
 * système n'accepte rien d'autre qu'un rond : on lui donne la lune (ou le
 * soleil, dans les thèmes clairs), et cette vue peint le paysage autour, l'astre
 * à la même place et à la même taille.
 *
 * Le dessin est celui de `web/assets/img/scenes/passage-*.svg`, aux mêmes
 * cotes. Il est tracé ici plutôt que lu dans un fichier : Android garde un
 * dessin vectoriel dans une image de 2048 points au plus, floue en plein écran.
 *
 * UXD-19 : la scène couvre la page jusqu'à ce que celle-ci ait annoncé son
 * thème. Sinon on verrait une vue encore vide, donc blanche.
 */
final class SceneDemarrage extends View {

    /** Au-delà, la scène part même si la page n'a rien dit. */
    private static final long DEMARRAGE_MAX_MS = 3000;
    private static final long FONDU_MS = 260;

    /** Le rayon de l'astre : 80 dp ici et dans demarrage_icone.xml, 170 dans le dessin du web. */
    private static final float ASTRE_DP = 80, ASTRE = 170;

    private final Paint pinceau = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path trace = new Path();
    private final boolean jour;
    private final boolean anime = ValueAnimator.areAnimatorsEnabled();
    private final long debut = SystemClock.uptimeMillis();
    private Shader ciel, halo, eau;

    private SceneDemarrage(Context contexte, boolean jour) {
        super(contexte);
        this.jour = jour;
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    }

    /** Pose la scène sur toute la fenêtre, barres du système comprises. */
    static void poser(Activity activite, boolean jour) {
        SceneDemarrage scene = new SceneDemarrage(activite, jour);
        ((ViewGroup) activite.getWindow().getDecorView()).addView(scene, new ViewGroup.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        scene.postDelayed(scene::guetter, 50);
    }

    private void guetter() {
        if (!BarresPlugin.pagePrete && SystemClock.uptimeMillis() - debut < DEMARRAGE_MAX_MS) {
            postDelayed(this::guetter, 50);
            return;
        }
        animate().alpha(0).setDuration(FONDU_MS).withEndAction(() -> {
            if (getParent() != null) ((ViewGroup) getParent()).removeView(this);
        });
    }

    @Override
    protected void onSizeChanged(int l, int h, int avantL, int avantH) {
        float u = unite(), demi = h / 2f / u;
        ciel = new LinearGradient(0, 600 - demi, 0, 828, jour ? 0xFFF6ECD6 : 0xFF0D1B3E, jour ? 0xFFECDCBB : 0xFF33548C, Shader.TileMode.CLAMP);
        eau = new LinearGradient(0, 828, 0, 600 + demi, jour ? 0xFF8DBAB3 : 0xFF132450, jour ? 0xFF2F7F83 : 0xFF070E22, Shader.TileMode.CLAMP);
        halo = new RadialGradient(600, 600, 330, jour ? 0x4DE8693A : 0x57FBEECB, jour ? 0x00E8693A : 0x00FBEECB, Shader.TileMode.CLAMP);
    }

    /** Une unité du dessin du web, en points de l'écran. */
    private float unite() {
        return ASTRE_DP / ASTRE * getResources().getDisplayMetrics().density;
    }

    @Override
    protected void onDraw(Canvas toile) {
        float u = unite(), l = getWidth() / u, h = getHeight() / u;
        double t = anime ? (SystemClock.uptimeMillis() - debut) / 1000.0 : 0;
        toile.save();
        // Le milieu de l'écran devient le point (600, 600) du dessin.
        toile.translate(getWidth() / 2f - 600 * u, getHeight() / 2f - 600 * u);
        toile.scale(u, u);
        aplat(toile, ciel, 600 - l / 2, 600 - h / 2, 600 + l / 2, 828);
        if (!jour) etoiles(toile, 600 - l / 2, 600 - h / 2, l, h);
        aplat(toile, halo, 270, 270, 930, 930);
        rond(toile, 600, 600, ASTRE, jour ? 0xFFC8281E : 0xFFFBEECB);
        if (jour) nuages(toile); else crateres(toile);
        collines(toile);
        aplat(toile, eau, 600 - l / 2, 828, 600 + l / 2, 600 + h / 2);
        reflets(toile, t);
        barque(toile, t);
        toile.restore();
        if (anime) postInvalidateOnAnimation();
    }

    private void aplat(Canvas toile, Shader matiere, float x1, float y1, float x2, float y2) {
        pinceau.setColor(0xFF000000);
        pinceau.setShader(matiere);
        toile.drawRect(x1, y1, x2, y2, pinceau);
        pinceau.setShader(null);
    }

    private void rond(Canvas toile, float x, float y, float r, int couleur) {
        pinceau.setColor(couleur);
        toile.drawCircle(x, y, r, pinceau);
    }

    private void etoiles(Canvas toile, float gauche, float haut, float l, float h) {
        long x = 77200;
        for (int i = 0; i < 110; i++) {
            float[] v = new float[3];
            for (int k = 0; k < 3; k++) { x = (x * 1103515245L + 12345) & 0x7fffffffL; v[k] = (x >> 8) % 10000 / 10000f; }
            rond(toile, gauche + v[0] * l, haut + v[1] * h * .6f, 1.2f + v[2] * 2.4f, ((int) (60 + v[2] * 170) << 24) | 0xFFFFFF);
        }
    }

    private void crateres(Canvas toile) {
        for (float[] c : new float[][] { { 536, 546, 28 }, { 650, 650, 42 }, { 636, 512, 16 }, { 560, 668, 13 } }) rond(toile, c[0], c[1], c[2], 0xFFEFDFB2);
    }

    private void nuages(Canvas toile) {
        pinceau.setColor(0xCCFFFAF0);
        toile.drawRoundRect(666, 560, 986, 594, 17, 17, pinceau);
        toile.drawRoundRect(752, 602, 908, 626, 12, 12, pinceau);
        toile.drawRoundRect(226, 676, 524, 708, 16, 16, pinceau);
    }

    private void collines(Canvas toile) {
        pinceau.setColor(jour ? 0xFF5E9690 : 0xFF1C3260);
        trace.reset();
        trace.moveTo(-20, 830);
        trace.rQuadTo(110, -54, 230, -34); trace.rQuadTo(80, -40, 170, 8); trace.rQuadTo(60, 6, 110, 26);
        trace.close();
        trace.moveTo(1220, 830);
        trace.rQuadTo(-40, -52, -180, -54); trace.rQuadTo(-70, -20, -150, 22); trace.rQuadTo(-50, 6, -90, 32);
        trace.close();
        toile.drawPath(trace, pinceau);
    }

    private void reflets(Canvas toile, double t) {
        for (int i = 0; i < 20; i++) {
            float large = 300 - i * 9 + (i * 37) % 50, x = 600 + (i * 53) % 46 - 23 + (float) Math.sin(t * 1.3 + i * .8) * 7, y = 846 + i * 18;
            int clair = (int) (255 * Math.max(.12, .85 - i * .045));
            pinceau.setColor((clair << 24) | (jour ? 0xFFF4DD : 0xFBEECB));
            toile.drawRoundRect(x - large / 2, y, x + large / 2, y + 4 + i * .22f, 3, 3, pinceau);
        }
    }

    /** La barque de `barque-*.svg`, qui traverse lentement le reflet. */
    private void barque(Canvas toile, double t) {
        int encre = jour ? 0xFF0D2F35 : 0xFF050A1A, vif = jour ? 0xFFC8281E : 0xFFD1532A;
        toile.save();
        toile.translate(430 + (float) (-Math.cos(t * .5) * 34), 838 + (float) Math.sin(t * 1.6) * 4);
        toile.rotate((float) Math.sin(t * 1.1) * 1.5f, 160, 150);
        pinceau.setColor(encre);
        trace.reset();
        trace.moveTo(10, 128); trace.rQuadTo(150, 62, 300, -4); trace.rLineTo(-38, 64); trace.rQuadTo(-10, 10, -24, 10); trace.lineTo(70, 198); trace.rQuadTo(-14, 0, -22, -10); trace.close();
        trace.moveTo(118, 150); trace.lineTo(118, 78); trace.rQuadTo(0, -30, 26, -30); trace.rQuadTo(26, 0, 26, 30); trace.rLineTo(10, 72); trace.close();
        toile.drawPath(trace, pinceau);
        toile.drawCircle(144, 36, 19, pinceau);
        ligne(toile, 176, 74, 250, 222, 8);
        ligne(toile, 276, 118, 276, 84, 5);
        pinceau.setColor(vif);
        trace.reset();
        trace.moveTo(96, 34); trace.rLineTo(48, -34); trace.rLineTo(48, 34); trace.rQuadTo(-48, 14, -96, 0); trace.close();
        toile.drawPath(trace, pinceau);
        trace.reset();
        trace.moveTo(38, 160); trace.rQuadTo(116, 34, 232, -2);
        pinceau.setStyle(Paint.Style.STROKE);
        pinceau.setStrokeWidth(5);
        toile.drawPath(trace, pinceau);
        pinceau.setStyle(Paint.Style.FILL);
        pinceau.setColor(0xFFFFC764);
        trace.reset();
        trace.moveTo(262, 86); trace.rLineTo(28, 0); trace.rLineTo(-4, 28); trace.rLineTo(-20, 0); trace.close();
        toile.drawPath(trace, pinceau);
        toile.restore();
    }

    private void ligne(Canvas toile, float x1, float y1, float x2, float y2, float epaisseur) {
        pinceau.setStrokeWidth(epaisseur);
        toile.drawLine(x1, y1, x2, y2, pinceau);
    }
}
