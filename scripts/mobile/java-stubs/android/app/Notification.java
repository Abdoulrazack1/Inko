package android.app;
import android.content.Context;
public class Notification {
    public static final int VISIBILITY_PUBLIC = 1;
    public abstract static class Style {}
    public static class MediaStyle extends Style {
        public MediaStyle setMediaSession(android.media.session.MediaSession.Token token) { return this; }
        public MediaStyle setShowActionsInCompactView(int... actions) { return this; }
    }
    public static class Action {
        public static final class Builder {
            @Deprecated public Builder(int icon, CharSequence title, PendingIntent intent) {}
            public Builder(android.graphics.drawable.Icon icon, CharSequence title, PendingIntent intent) {}
            public Action build() { return new Action(); }
        }
    }
    public static class Builder {
        public Builder(Context ctx, String channelId) {}
        public Builder(Context ctx) {}
        public Builder setContentTitle(CharSequence t) { return this; }
        public Builder setContentText(CharSequence t) { return this; }
        public Builder setSmallIcon(int icon) { return this; }
        public Builder setAutoCancel(boolean b) { return this; }
        public Builder setContentIntent(PendingIntent pi) { return this; }
        public Builder setOngoing(boolean b) { return this; }
        public Builder setOnlyAlertOnce(boolean b) { return this; }
        public Builder setProgress(int max, int progress, boolean indeterminate) { return this; }
        public Builder addAction(Action a) { return this; }
        public Builder setVisibility(int visibility) { return this; }
        public Builder setShowWhen(boolean show) { return this; }
        public Builder setDeleteIntent(PendingIntent intent) { return this; }
        public Builder setLargeIcon(android.graphics.Bitmap b) { return this; }
        public Builder setStyle(Style style) { return this; }
        public Notification build() { return new Notification(); }
    }
}
