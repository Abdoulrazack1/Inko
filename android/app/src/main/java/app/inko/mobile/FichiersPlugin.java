package app.inko.mobile;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;

import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Enregistrer un fichier sur le téléphone, ou l'envoyer à une autre application (MOB-31).
 *
 * Une WebView ne télécharge rien d'elle-même et n'a pas de feuille de partage :
 * « Exporter », « Enregistrer l'image » et « Partager » ne faisaient rien du
 * tout, sans un mot. La page dépose le fichier ici par morceaux (fichiers-app.js),
 * puis dit quoi en faire.
 *
 * Depuis Android 10, un fichier va droit dans Téléchargements, une image dans
 * Photos, sans permission. Avant, il en faudrait une sur tout le stockage :
 * Android demande plutôt où ranger ce fichier-là.
 */
@CapacitorPlugin(name = "InkoFichiers")
public class FichiersPlugin extends Plugin {

    /** L'application qui reçoit peut lire le fichier un moment après l'envoi. */
    private static final long GARDE = 60 * 60 * 1000L;

    /** Dans la mémoire temporaire de l'application, sous son seul nom : jamais ailleurs. */
    private File depose(String nom) {
        String sur = new File(String.valueOf(nom)).getName();
        if (sur.isEmpty() || ".".equals(sur) || "..".equals(sur)) sur = "inko";
        return new File(new File(getContext().getCacheDir(), "partage"), sur);
    }

    @PluginMethod
    public void deposer(PluginCall call) {
        File f = depose(call.getString("nom", "inko"));
        boolean debut = Boolean.TRUE.equals(call.getBoolean("debut", false));
        File dossier = f.getParentFile();
        if (dossier == null) { call.reject("Dossier absent"); return; }
        if (debut) {
            File[] anciens = dossier.listFiles();
            if (anciens != null) {
                for (File a : anciens) if (System.currentTimeMillis() - a.lastModified() > GARDE && !a.delete()) a.deleteOnExit();
            }
        }
        if (!dossier.isDirectory() && !dossier.mkdirs()) { call.reject("Dossier absent"); return; }
        try (OutputStream o = new FileOutputStream(f, !debut)) {
            o.write(Base64.decode(call.getString("donnees", ""), Base64.DEFAULT));
            call.resolve();
        } catch (IOException | IllegalArgumentException e) {
            call.reject(e.getMessage());
        }
    }

    @PluginMethod
    public void enregistrer(PluginCall call) {
        File f = depose(call.getString("nom", "inko"));
        String type = call.getString("type", "application/octet-stream");
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(type).putExtra(Intent.EXTRA_TITLE, f.getName());
            try { startActivityForResult(call, i, "choisi"); } catch (ActivityNotFoundException e) { call.reject("Aucune application pour ranger un fichier"); }
            return;
        }
        boolean image = type.startsWith("image/");
        ContentResolver r = getContext().getContentResolver();
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, f.getName());
        v.put(MediaStore.MediaColumns.MIME_TYPE, type);
        v.put(MediaStore.MediaColumns.RELATIVE_PATH, (image ? Environment.DIRECTORY_PICTURES : Environment.DIRECTORY_DOWNLOADS) + "/Inko");
        v.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri u = null;
        try {
            u = r.insert(image ? MediaStore.Images.Media.EXTERNAL_CONTENT_URI : MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
            if (u == null) throw new IOException("Refusé par Android");
            copier(f, r, u);
            v.clear();
            v.put(MediaStore.MediaColumns.IS_PENDING, 0);
            r.update(u, v, null, null);
            if (!f.delete()) f.deleteOnExit();
            rendre(call, image ? "photos" : "telechargements");
        } catch (IOException | RuntimeException e) {
            // Un fichier à moitié écrit ne reste pas.
            if (u != null) r.delete(u, null, null);
            call.reject(String.valueOf(e.getMessage()));
        }
    }

    @ActivityCallback
    private void choisi(PluginCall call, ActivityResult resultat) {
        if (call == null) return;
        Uri u = resultat.getData() == null ? null : resultat.getData().getData();
        if (resultat.getResultCode() != Activity.RESULT_OK || u == null) { rendre(call, "annule"); return; }
        File f = depose(call.getString("nom", "inko"));
        // Hors du fil de l'écran : un livre peut peser des centaines de mégaoctets.
        new Thread(() -> {
            try {
                copier(f, getContext().getContentResolver(), u);
                if (!f.delete()) f.deleteOnExit();
                rendre(call, "choisi");
            } catch (IOException | RuntimeException e) { call.reject(String.valueOf(e.getMessage())); }
        }).start();
    }

    @PluginMethod
    public void partager(PluginCall call) {
        Activity a = getActivity();
        if (a == null) { call.reject("Inko n’est pas à l’écran"); return; }
        Intent i = new Intent(Intent.ACTION_SEND).setType(call.getString("type", "text/plain"));
        String titre = call.getString("titre"), texte = call.getString("texte"), nom = call.getString("nom");
        if (titre != null) i.putExtra(Intent.EXTRA_SUBJECT, titre);
        if (texte != null) i.putExtra(Intent.EXTRA_TEXT, texte);
        try {
            if (nom != null) {
                File f = depose(nom);
                Uri u = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
                i.putExtra(Intent.EXTRA_STREAM, u);
                // La fiche d'aperçu du système, puis l'application choisie, ont le droit de lire ce fichier-là.
                i.setClipData(ClipData.newRawUri(f.getName(), u));
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            }
            a.startActivity(Intent.createChooser(i, null));
            call.resolve();
        } catch (ActivityNotFoundException | IllegalArgumentException e) {
            call.reject(String.valueOf(e.getMessage()));
        }
    }

    private static void rendre(PluginCall call, String ou) {
        JSObject o = new JSObject();
        o.put("ou", ou);
        call.resolve(o);
    }

    private static void copier(File f, ContentResolver r, Uri u) throws IOException {
        try (InputStream de = new FileInputStream(f); OutputStream vers = r.openOutputStream(u, "w")) {
            if (vers == null) throw new FileNotFoundException("Emplacement fermé");
            byte[] tampon = new byte[64 * 1024];
            for (int n; (n = de.read(tampon)) > 0; ) vers.write(tampon, 0, n);
        }
    }
}
