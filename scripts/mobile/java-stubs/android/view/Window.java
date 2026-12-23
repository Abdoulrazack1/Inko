package android.view;
public abstract class Window {
    public abstract View getDecorView();
    @Deprecated public abstract void setStatusBarColor(int color);
    @Deprecated public abstract void setNavigationBarColor(int color);
    public void setStatusBarContrastEnforced(boolean e) { }
    public void setNavigationBarContrastEnforced(boolean e) { }
}
