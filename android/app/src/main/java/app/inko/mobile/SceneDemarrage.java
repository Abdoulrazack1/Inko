package app.inko.mobile;

import android.animation.ValueAnimator;
import android.app.Activity;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.os.SystemClock;
import android.view.View;
import android.view.ViewGroup;

/**
 * Une estampe en plein écran, pendant que l'application s'ouvre (UXD-131).
 *
 * L'écran de démarrage ne montrait que le kanji de l'icône sur un aplat. Le
 * système n'accepte rien d'autre qu'un rond : on lui donne un médaillon de
 * l'œuvre (demarrage_icone), et cette vue montre l'œuvre entière. Le soir, le
 * pont Kyōbashi de Hiroshige ; dans les thèmes clairs, la vague de Hokusai.
 * Domaine public : voir NOTICE.md.
 *
 * UXD-19 : elle couvre la page jusqu'à ce que celle-ci ait annoncé son thème.
 * Sinon on verrait une vue encore vide, donc blanche.
 */
final class SceneDemarrage extends View {

    /**
     * Au-delà, la scène part même si la page n'a rien dit. Large : un téléphone
     * lent y passait plus de trois secondes, et découvrait une page vide.
     */
    private static final long DEMARRAGE_MAX_MS = 8000;
    private static final long APPROCHE_MS = 4000;
    private static final long FONDU_MS = 260;
    /** L'image s'approche d'autant, en APPROCHE_MS : ça travaille. */
    private static final float APPROCHE = .05f;

    private final Paint pinceau = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    private final Bitmap estampe;
    /** Ce qu'un écran étroit garde de la largeur : 0 à gauche, 1 à droite. */
    private final float cadrage;
    private final boolean anime = ValueAnimator.areAnimatorsEnabled();
    private final long debut = SystemClock.uptimeMillis();

    private SceneDemarrage(Context contexte, boolean jour) {
        super(contexte);
        estampe = BitmapFactory.decodeResource(getResources(), jour ? R.drawable.estampe_jour : R.drawable.estampe_nuit);
        cadrage = jour ? .5f : .82f;
        setBackgroundColor(contexte.getColor(jour ? R.color.scene_jour : R.color.scene_nuit));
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
    protected void onDraw(Canvas toile) {
        // Une mémoire pleine ne rend pas d'image : le fond suffit.
        if (estampe == null) return;
        float temps = Math.min(1, (SystemClock.uptimeMillis() - debut) / (float) APPROCHE_MS);
        float approche = anime ? 1 + APPROCHE * temps : 1;
        float echelle = approche * Math.max(getWidth() / (float) estampe.getWidth(), getHeight() / (float) estampe.getHeight());
        float l = estampe.getWidth() * echelle, h = estampe.getHeight() * echelle;
        float x = (getWidth() - l) * cadrage, y = (getHeight() - h) / 2;
        toile.drawBitmap(estampe, null, new RectF(x, y, x + l, y + h), pinceau);
        if (anime && temps < 1) postInvalidateOnAnimation();
    }
}
