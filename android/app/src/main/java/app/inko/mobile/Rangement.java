package app.inko.mobile;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import android.util.Log;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Ranger les chapitres dans un dossier choisi — carte mémoire comprise (DL-06).
 *
 * Un chapitre fini devient un CBZ, `Série/Série - Ch. 0012.cbz`, et ses images
 * quittent l'espace privé : la place est prise une seule fois, là où la personne
 * l'a voulu, et le fichier s'ouvre dans n'importe quelle liseuse.
 *
 * Android ne donne pas de chemin vers ce dossier mais une autorisation, que l'on
 * garde. Elle peut disparaître (carte retirée, accès révoqué) : dans ce cas le
 * chapitre reste dans l'application, lisible, et rien n'est perdu.
 */
final class Rangement {

    static final String CLE = "dossier", STOCKAGE = "com.android.externalstorage.documents";
    private static final String BINAIRE = "application/octet-stream";   // un autre type, et Android ajoute son extension

    private Rangement() {}

    // ── Le dossier ──────────────────────────────────────────

    static Uri arbre(Context ctx) {
        String s = TelechargementWorker.prefs(ctx).getString(CLE, null);
        return s == null ? null : Uri.parse(s);
    }

    static void choisir(Context ctx, Uri arbre) {
        ctx.getContentResolver().takePersistableUriPermission(arbre, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        TelechargementWorker.prefs(ctx).edit().putString(CLE, arbre.toString()).apply();
    }

    /** Les chapitres déjà rangés y restent, et restent lisibles : seule la suite revient dans l'application. */
    static void renoncer(Context ctx) { TelechargementWorker.prefs(ctx).edit().remove(CLE).apply(); }

    /** « Manga », ou {@code null} si le dossier n'est plus là. */
    static String nom(Context ctx) {
        Uri a = arbre(ctx);
        return a == null ? null : lireTexte(ctx, DocumentsContract.buildDocumentUriUsingTree(a, DocumentsContract.getTreeDocumentId(a)), DocumentsContract.Document.COLUMN_DISPLAY_NAME);
    }

    static boolean surCarte(Context ctx) {
        Uri a = arbre(ctx);
        return a != null && !DocumentsContract.getTreeDocumentId(a).startsWith("primary:") && STOCKAGE.equals(a.getAuthority());
    }

    // ── Ranger un chapitre fini ─────────────────────────────

    private static File reperes(Context ctx) { return new File(ctx.getFilesDir(), "cbz"); }
    private static File repere(Context ctx, String nom) { return new File(reperes(ctx), nom); }

    static Cbz.Repere lire(Context ctx, String nom) {
        return FileFond.nomValide(nom) ? Cbz.Repere.lire(FileFond.lignes(repere(ctx, nom))) : null;
    }

    /** @return faux si rien n'a bougé : pas de dossier choisi, ou il ne répond plus */
    static boolean ranger(Context ctx, FileFond file, String nom, String info, int total) {
        Uri a = arbre(ctx);
        if (a == null || !FileFond.nomValide(nom)) return false;
        ContentResolver cr = ctx.getContentResolver();
        Uri doc = null;
        try {
            JSONObject i = new JSONObject(info == null || info.isEmpty() ? "{}" : info);
            String serie = Cbz.nomFichier(i.optString("mangaTitle", "")), numero = i.isNull("chapterNum") ? "" : i.optString("chapterNum", "");
            if (serie.isEmpty()) serie = "Inko";
            File[] pages = file.pages(nom, total);
            int la = 0;
            for (File p : pages) if (p != null) la++;
            if (la == 0) return false;
            String titre = serie + (numero.isEmpty() ? "" : " - Ch. " + Cbz.numero(numero)) + ".cbz";
            Cbz.Repere avant = lire(ctx, nom);

            Uri racine = DocumentsContract.buildDocumentUriUsingTree(a, DocumentsContract.getTreeDocumentId(a));
            Uri dossier = sousDossier(ctx, a, racine, serie);
            doc = DocumentsContract.createDocument(cr, dossier, BINAIRE, titre);
            if (doc == null) throw new IOException("Fichier refusé");
            Cbz.Repere r = new Cbz.Repere();
            r.adresse = doc.toString();
            try (OutputStream o = cr.openOutputStream(doc, "w")) {
                if (o == null) throw new IOException("Fichier refusé");
                r.pages.addAll(Cbz.ecrire(pages, Cbz.comicInfo(i.optString("mangaTitle", ""), numero, la, i.optString("source", "")), new BufferedOutputStream(o, 65536)));
            }
            FileFond.ecrire(repere(ctx, nom), r.texte());
            // Le repère d'abord, les images ensuite : une coupure entre les deux
            // laisse deux exemplaires, jamais zéro.
            file.effacerImages(nom);
            if (avant != null && !avant.adresse.equals(r.adresse)) supprimer(cr, avant.adresse);
            return true;
        } catch (IOException | JSONException | RuntimeException e) {
            Log.w("Inko", "Chapitre gardé dans l'application", e);
            if (doc != null) supprimer(cr, doc.toString());
            return false;
        }
    }

    private static Uri sousDossier(Context ctx, Uri arbre, Uri racine, String nom) throws IOException {
        Uri enfants = DocumentsContract.buildChildDocumentsUriUsingTree(arbre, DocumentsContract.getDocumentId(racine));
        String[] colonnes = { DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME, DocumentsContract.Document.COLUMN_MIME_TYPE };
        try (Cursor c = ctx.getContentResolver().query(enfants, colonnes, null, null, null)) {
            while (c != null && c.moveToNext()) {
                if (nom.equalsIgnoreCase(c.getString(1)) && DocumentsContract.Document.MIME_TYPE_DIR.equals(c.getString(2))) {
                    return DocumentsContract.buildDocumentUriUsingTree(arbre, c.getString(0));
                }
            }
        }
        Uri neuf = DocumentsContract.createDocument(ctx.getContentResolver(), racine, DocumentsContract.Document.MIME_TYPE_DIR, nom);
        if (neuf == null) throw new IOException("Dossier refusé");
        return neuf;
    }

    // ── Relire, vérifier, supprimer ─────────────────────────

    static InputStream page(Context ctx, String nom, int i) throws IOException {
        Cbz.Repere r = lire(ctx, nom);
        Cbz.Page p = r == null || i < 0 || i >= r.pages.size() ? null : r.pages.get(i);
        if (p == null) throw new FileNotFoundException(nom + "/" + i);
        ParcelFileDescriptor d = ctx.getContentResolver().openFileDescriptor(Uri.parse(r.adresse), "r");
        if (d == null) throw new FileNotFoundException(r.adresse);
        FileInputStream in = new ParcelFileDescriptor.AutoCloseInputStream(d);
        try {
            in.getChannel().position(p.debut);
            return new Cbz.Plage(in, p.taille);
        } catch (IOException e) {
            in.close();
            throw e;
        }
    }

    /** Le fichier est-il encore là ? La personne peut l'avoir déplacé, ou retiré la carte. */
    static boolean present(Context ctx, String nom) {
        Cbz.Repere r = lire(ctx, nom);
        return r != null && lireTexte(ctx, Uri.parse(r.adresse), DocumentsContract.Document.COLUMN_DISPLAY_NAME) != null;
    }

    static void effacer(Context ctx, String nom) {
        Cbz.Repere r = lire(ctx, nom);
        if (r == null) return;
        supprimer(ctx.getContentResolver(), r.adresse);
        repere(ctx, nom).delete();
    }

    private static void supprimer(ContentResolver cr, String adresse) {
        try { DocumentsContract.deleteDocument(cr, Uri.parse(adresse)); }
        catch (FileNotFoundException | RuntimeException e) { /* déjà parti, ou carte absente */ }
    }

    private static String lireTexte(Context ctx, Uri doc, String colonne) {
        try (Cursor c = ctx.getContentResolver().query(doc, new String[] { colonne }, null, null, null)) {
            return c != null && c.moveToFirst() ? c.getString(0) : null;
        } catch (RuntimeException e) {
            return null;   // autorisation retirée
        }
    }
}
