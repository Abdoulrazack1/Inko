package android.view;
import android.content.Context;
import android.content.res.Resources;
import android.graphics.Canvas;
public class View {
    public static final int VISIBLE = 0, GONE = 8, IMPORTANT_FOR_ACCESSIBILITY_NO = 2;
    public View(Context context) {}
    public void setBackgroundColor(int color) {}
    public void setImportantForAccessibility(int mode) {}
    public boolean postDelayed(Runnable action, long delayMillis) { return true; }
    public void postInvalidateOnAnimation() {}
    public ViewPropertyAnimator animate() { return null; }
    public final ViewParent getParent() { return null; }
    public final int getWidth() { return 0; }
    public final int getHeight() { return 0; }
    public Resources getResources() { return null; }
    protected void onSizeChanged(int w, int h, int oldw, int oldh) {}
    protected void onDraw(Canvas canvas) {}
}
