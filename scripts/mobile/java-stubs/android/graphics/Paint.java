package android.graphics;
public class Paint {
    public static final int ANTI_ALIAS_FLAG = 1, FILTER_BITMAP_FLAG = 2;
    public enum Style { STROKE }
    public enum Cap { ROUND }
    public enum Align { CENTER }
    public Paint() {}
    public Paint(int flags) {}
    public ColorFilter setColorFilter(ColorFilter filter) { return filter; }
    public void setAlpha(int a) {}
    public void setShadowLayer(float radius, float dx, float dy, int shadowColor) {}
    public Shader setShader(Shader shader) { return shader; }
    public void setColor(int color) {}
    public void setTextAlign(Align align) {}
    public Typeface setTypeface(Typeface typeface) { return typeface; }
    public void setTextSize(float textSize) {}
    public void setStyle(Style style) {}
    public void setStrokeWidth(float width) {}
    public void setStrokeCap(Cap cap) {}
    public float measureText(String text) { return 0; }
    public float ascent() { return 0; }
    public float descent() { return 0; }
}
