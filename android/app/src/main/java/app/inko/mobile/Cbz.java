package app.inko.mobile;

import java.io.File;
import java.io.FileInputStream;
import java.io.FilterOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.zip.CRC32;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

/**
 * Un chapitre en un seul fichier CBZ (DL-06) : le format de toutes les liseuses
 * de bandes dessinées, donc lisible ailleurs que dans Inko.
 *
 * Les images y sont rangées telles quelles, sans compression : elles le sont
 * déjà, et surtout chacune occupe alors une plage CONTINUE du fichier. On note
 * où elle commence, et l'application lit une page sans ouvrir l'archive.
 *
 * Aucune classe d'Android ici, pour la même raison que {@link FileFond}.
 */
final class Cbz {

    /** Où se trouve une page dans le fichier. */
    static final class Page {
        final long debut, taille;
        final String extension;
        Page(long debut, long taille, String extension) { this.debut = debut; this.taille = taille; this.extension = extension; }
    }

    private Cbz() {}

    /** @param pages une case par page, {@code null} si elle manque ; le retour suit les mêmes cases */
    static List<Page> ecrire(File[] pages, String comicInfo, OutputStream sortie) throws IOException {
        List<Page> out = new ArrayList<>();
        Compteur c = new Compteur(sortie);
        ZipOutputStream z = new ZipOutputStream(c);
        z.setMethod(ZipOutputStream.STORED);
        byte[] bloc = new byte[16384];
        for (int i = 0; i < pages.length; i++) {
            if (pages[i] == null) { out.add(null); continue; }
            CRC32 crc = new CRC32();
            long taille = 0;
            try (InputStream in = new FileInputStream(pages[i])) {
                for (int n; (n = in.read(bloc)) > 0; taille += n) crc.update(bloc, 0, n);
            }
            String nom = pages[i].getName(), ext = nom.substring(nom.lastIndexOf('.'));
            entree(z, String.format(java.util.Locale.ROOT, "%03d%s", i + 1, ext), taille, crc.getValue());
            long debut = c.passes;
            try (InputStream in = new FileInputStream(pages[i])) {
                for (int n; (n = in.read(bloc)) > 0; ) z.write(bloc, 0, n);
            }
            z.closeEntry();
            out.add(new Page(debut, taille, ext));
        }
        byte[] info = comicInfo.getBytes(StandardCharsets.UTF_8);
        CRC32 crc = new CRC32();
        crc.update(info);
        entree(z, "ComicInfo.xml", info.length, crc.getValue());
        z.write(info);
        z.closeEntry();
        z.finish();
        z.flush();
        return out;
    }

    private static void entree(ZipOutputStream z, String nom, long taille, long crc) throws IOException {
        ZipEntry e = new ZipEntry(nom);
        e.setMethod(ZipEntry.STORED);
        e.setSize(taille);
        e.setCompressedSize(taille);
        e.setCrc(crc);
        z.putNextEntry(e);
    }

    /** Ce que les autres liseuses affichent : la série, le numéro, le nombre de pages, la source. */
    static String comicInfo(String serie, String numero, int pages, String source) {
        return "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<ComicInfo>\n" + champ("Series", serie) + champ("Number", numero)
                + champ("PageCount", String.valueOf(pages)) + champ("Publisher", source) + "</ComicInfo>\n";
    }

    private static String champ(String nom, String v) {
        if (v == null || v.isEmpty()) return "";
        StringBuilder s = new StringBuilder();
        for (char c : v.toCharArray()) {
            if (c == '&') s.append("&amp;"); else if (c == '<') s.append("&lt;"); else if (c == '>') s.append("&gt;");
            else if (c >= ' ') s.append(c);   // un caractère de contrôle rend le XML illisible
        }
        return "  <" + nom + ">" + s + "</" + nom + ">\n";
    }

    /** Un nom que toutes les cartes mémoire acceptent (FAT compris). */
    static String nomFichier(String s) {
        String n = (s == null ? "" : s).replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]+", " ").replaceAll("\\s+", " ").trim();
        if (n.length() > 80) n = n.substring(0, 80).trim();
        return n.replaceAll("[. ]+$", "");
    }

    /** « 0012 » et « 0012.5 » : l'ordre des noms est celui de la lecture. */
    static String numero(String chapitre) {
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("^(\\d+)(\\.\\d+)?$").matcher(chapitre == null ? "" : chapitre.trim());
        if (!m.find()) return nomFichier(chapitre);
        String n = m.group(1);
        while (n.length() < 4) n = "0" + n;
        return n + (m.group(2) == null ? "" : m.group(2));
    }

    // ── Le repérage, sur le disque de l'application ─────────

    static final class Repere {
        String adresse = "";
        final List<Page> pages = new ArrayList<>();
        long octets() { long n = 0; for (Page p : pages) if (p != null) n += p.taille; return n; }

        String texte() {
            StringBuilder s = new StringBuilder("inko-cbz 1\n").append(adresse).append('\n');
            for (Page p : pages) s.append(p == null ? "-" : p.debut + " " + p.taille + " " + p.extension).append('\n');
            return s.toString();
        }

        static Repere lire(List<String> l) {
            if (l.size() < 2 || !"inko-cbz 1".equals(l.get(0))) return null;
            Repere r = new Repere();
            r.adresse = l.get(1);
            for (String x : l.subList(2, l.size())) {
                String[] m = x.split(" ");
                try { r.pages.add(m.length < 3 ? null : new Page(Long.parseLong(m[0]), Long.parseLong(m[1]), m[2])); }
                catch (NumberFormatException e) { return null; }
            }
            return r;
        }
    }

    /** Une plage du fichier, et rien au-delà : la page suivante n'est pas la sienne. */
    static final class Plage extends java.io.FilterInputStream {
        private long reste;
        Plage(InputStream in, long taille) { super(in); reste = taille; }
        @Override public int read() throws IOException { if (reste <= 0) return -1; int b = in.read(); if (b >= 0) reste--; return b; }
        @Override public int read(byte[] b, int de, int n) throws IOException {
            if (n == 0) return 0;
            if (reste <= 0) return -1;
            int lu = in.read(b, de, (int) Math.min(n, reste));
            if (lu > 0) reste -= lu;
            return lu;
        }
        @Override public long skip(long n) throws IOException { long s = in.skip(Math.min(n, reste)); reste -= s; return s; }
        @Override public int available() throws IOException { return (int) Math.min(in.available(), reste); }
        @Override public boolean markSupported() { return false; }
    }

    private static final class Compteur extends FilterOutputStream {
        long passes;
        Compteur(OutputStream out) { super(out); }
        @Override public void write(int b) throws IOException { out.write(b); passes++; }
        @Override public void write(byte[] b, int de, int n) throws IOException { out.write(b, de, n); passes += n; }
    }
}
