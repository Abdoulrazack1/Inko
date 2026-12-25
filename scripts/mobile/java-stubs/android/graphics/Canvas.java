package android.graphics;
public class Canvas {
    public Canvas(Bitmap bitmap) {}
    public void drawRoundRect(RectF rect, float rx, float ry, Paint paint) {}
    public void drawArc(RectF oval, float startAngle, float sweepAngle, boolean useCenter, Paint paint) {}
    public void drawBitmap(Bitmap bitmap, Rect src, RectF dst, Paint paint) {}
    public void drawRect(float left, float top, float right, float bottom, Paint paint) {}
    public int save() { return 0; }
    public void restore() {}
    public boolean clipRect(RectF rect) { return true; }
    public void scale(float sx, float sy) {}
    public void translate(float dx, float dy) {}
    public void rotate(float degrees) {}
    public void drawText(String text, float x, float y, Paint paint) {}
}
