package app.inko.mobile;

import java.io.IOException;
import java.io.InputStream;

/**
 * Une image demandée au réseau quand la WebView la lit, pas avant.
 *
 * La WebView sert les demandes qu'on intercepte l'une après l'autre : attendre
 * un site d'images dans `shouldInterceptRequest` retenait aussi les pages et
 * les scripts de l'app. La réponse part donc tout de suite, et l'attente se
 * fait ici, où chaque image a la sienne. Un échec coupe la lecture : la page
 * reçoit une image en erreur, comme pour une réponse refusée.
 */
final class ImageTardive extends InputStream {

    interface Demande { InputStream ouvrir() throws IOException; }

    private final Demande demande;
    private volatile InputStream corps;
    private IOException echec;
    private volatile boolean fermee;

    ImageTardive(Demande demande) {
        this.demande = demande;
    }

    private synchronized InputStream corps() throws IOException {
        if (echec != null) throw echec;
        if (fermee) throw new IOException("Image fermée");
        if (corps == null) {
            try {
                corps = demande.ouvrir();
            } catch (IOException e) {
                echec = e;
            } catch (RuntimeException e) {
                echec = new IOException(e.getMessage(), e);
            }
            if (echec != null) throw echec;
            if (fermee) corps.close();   // fermée pendant l'attente
        }
        return corps;
    }

    @Override
    public int read() throws IOException {
        return corps().read();
    }

    @Override
    public int read(byte[] b, int debut, int taille) throws IOException {
        return corps().read(b, debut, taille);
    }

    /** Ne lance pas la demande : la WebView peut appeler ceci avant de lire. */
    @Override
    public int available() throws IOException {
        InputStream c = corps;
        return c == null ? 0 : c.available();
    }

    /** N'attend pas une demande en cours : la page a pu être quittée entre-temps. */
    @Override
    public void close() throws IOException {
        fermee = true;
        InputStream c = corps;
        if (c != null) c.close();
    }
}
