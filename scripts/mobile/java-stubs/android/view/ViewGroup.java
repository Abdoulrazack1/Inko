package android.view;
import android.content.Context;
public abstract class ViewGroup extends View implements ViewParent {
    public ViewGroup(Context context) { super(context); }
    public void addView(View child, LayoutParams params) {}
    public void removeView(View view) {}
    public static class LayoutParams {
        public static final int MATCH_PARENT = -1;
        public LayoutParams(int width, int height) {}
    }
}
