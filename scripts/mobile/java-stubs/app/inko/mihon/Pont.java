package app.inko.mihon;

/** Bouchon de android/moteur-mihon (Kotlin) : les signatures que l'app appelle. */
public final class Pont {
    public static final String IMAGES = "/_inko_mihon_/";

    public interface Rappel {
        void fini(org.json.JSONObject reponse);
        void rate(String message);
    }

    public static void demander(android.content.Context contexte, String action, org.json.JSONObject a, Rappel rappel) { }
    public static okhttp3.Response image(android.content.Context contexte, String chemin) throws java.io.IOException { return null; }
}
