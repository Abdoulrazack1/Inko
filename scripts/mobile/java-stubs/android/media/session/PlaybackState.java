package android.media.session;
public final class PlaybackState {
    public static final long ACTION_STOP = 1, ACTION_PAUSE = 2, ACTION_PLAY = 4, ACTION_SKIP_TO_PREVIOUS = 16, ACTION_SKIP_TO_NEXT = 32, ACTION_PLAY_PAUSE = 512, PLAYBACK_POSITION_UNKNOWN = -1;
    public static final int STATE_PAUSED = 2, STATE_PLAYING = 3;
    public static final class CustomAction {
        public static final class Builder {
            public Builder(String action, CharSequence name, int icon) {}
            public CustomAction build() { return null; }
        }
    }
    public static final class Builder {
        public Builder setState(int state, long position, float playbackSpeed) { return this; }
        public Builder setActions(long actions) { return this; }
        public Builder addCustomAction(CustomAction customAction) { return this; }
        public PlaybackState build() { return null; }
    }
}
