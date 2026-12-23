package android.speech.tts;
public abstract class UtteranceProgressListener {
    public abstract void onStart(String utteranceId);
    public abstract void onDone(String utteranceId);
    @Deprecated public abstract void onError(String utteranceId);
    public void onError(String utteranceId, int errorCode) {}
    public void onRangeStart(String utteranceId, int start, int end, int frame) {}
}
