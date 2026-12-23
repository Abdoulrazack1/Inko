package android.speech.tts;
import android.content.Context;
import android.os.Bundle;
import java.util.Locale;
import java.util.Set;
public class TextToSpeech {
    public static final int SUCCESS = 0, QUEUE_FLUSH = 0, LANG_AVAILABLE = 0;
    public interface OnInitListener { void onInit(int status); }
    public class Engine {
        public static final String ACTION_INSTALL_TTS_DATA = "android.speech.tts.engine.INSTALL_TTS_DATA", KEY_FEATURE_NOT_INSTALLED = "notInstalled";
    }
    public TextToSpeech(Context context, OnInitListener listener) {}
    public int speak(CharSequence text, int queueMode, Bundle params, String utteranceId) { return 0; }
    public int stop() { return 0; }
    public void shutdown() {}
    public int setSpeechRate(float speechRate) { return 0; }
    public int setPitch(float pitch) { return 0; }
    public int setAudioAttributes(android.media.AudioAttributes audioAttributes) { return 0; }
    public int setLanguage(Locale loc) { return 0; }
    public Set<Voice> getVoices() { return null; }
    public int setVoice(Voice voice) { return 0; }
    public Voice getDefaultVoice() { return null; }
    public int setOnUtteranceProgressListener(UtteranceProgressListener listener) { return 0; }
}
