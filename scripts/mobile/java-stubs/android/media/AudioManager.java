package android.media;
public class AudioManager {
    public static final int AUDIOFOCUS_GAIN = 1, AUDIOFOCUS_LOSS = -1, AUDIOFOCUS_REQUEST_GRANTED = 1;
    public static final String ACTION_AUDIO_BECOMING_NOISY = "android.media.AUDIO_BECOMING_NOISY";
    public interface OnAudioFocusChangeListener { void onAudioFocusChange(int focusChange); }
    public int requestAudioFocus(AudioFocusRequest focusRequest) { return 0; }
    public int abandonAudioFocusRequest(AudioFocusRequest focusRequest) { return 0; }
}
