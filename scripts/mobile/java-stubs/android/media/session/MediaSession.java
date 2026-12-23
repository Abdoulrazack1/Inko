package android.media.session;
import android.content.Context;
import android.os.Bundle;
import android.os.Handler;
public final class MediaSession {
    public MediaSession(Context context, String tag) {}
    public void setCallback(Callback callback, Handler handler) {}
    public void setActive(boolean active) {}
    public void release() {}
    public Token getSessionToken() { return null; }
    public void setPlaybackState(PlaybackState state) {}
    public void setMetadata(android.media.MediaMetadata metadata) {}
    public static final class Token {}
    public abstract static class Callback {
        public void onPlay() {}
        public void onPause() {}
        public void onStop() {}
        public void onSkipToNext() {}
        public void onSkipToPrevious() {}
        public void onFastForward() {}
        public void onRewind() {}
        public void onCustomAction(String action, Bundle extras) {}
    }
}
