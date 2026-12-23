package android.media;
public final class AudioFocusRequest {
    public static final class Builder {
        public Builder(int focusGain) {}
        public Builder setAudioAttributes(AudioAttributes attributes) { return this; }
        public Builder setWillPauseWhenDucked(boolean pauseOnDuck) { return this; }
        public Builder setOnAudioFocusChangeListener(AudioManager.OnAudioFocusChangeListener listener, android.os.Handler handler) { return this; }
        public AudioFocusRequest build() { return null; }
    }
}
