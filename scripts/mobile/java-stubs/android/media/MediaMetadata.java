package android.media;
public final class MediaMetadata {
    public static final String METADATA_KEY_TITLE = "android.media.metadata.TITLE", METADATA_KEY_ARTIST = "android.media.metadata.ARTIST",
            METADATA_KEY_ALBUM = "android.media.metadata.ALBUM", METADATA_KEY_ALBUM_ART = "android.media.metadata.ALBUM_ART";
    public static final class Builder {
        public Builder putString(String key, String value) { return this; }
        public Builder putBitmap(String key, android.graphics.Bitmap value) { return this; }
        public MediaMetadata build() { return null; }
    }
}
