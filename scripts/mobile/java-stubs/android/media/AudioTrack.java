package android.media;
public class AudioTrack {
    public int setLoopPoints(int debut, int fin, int fois) { return 0; }
    public static final int MODE_STATIC = 0;
    public int write(byte[] audioData, int offsetInBytes, int sizeInBytes) { return 0; }
    public void play() throws IllegalStateException {}
    public void release() {}
    public static class Builder {
        public Builder setAudioAttributes(AudioAttributes attributes) { return this; }
        public Builder setAudioFormat(AudioFormat format) { return this; }
        public Builder setBufferSizeInBytes(int bufferSizeInBytes) { return this; }
        public Builder setTransferMode(int mode) { return this; }
        public AudioTrack build() throws UnsupportedOperationException { return null; }
    }
}
