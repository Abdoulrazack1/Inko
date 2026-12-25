package app.inko.mobile;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.List;

/**
 * La file des chapitres confiés au téléphone (DL-07), sur le disque.
 *
 * ── Pourquoi des fichiers ───────────────────────────────────
 *
 * Le téléphone peut redémarrer, Android peut fermer l'application au milieu
 * d'une page : rien ne doit vivre en mémoire. Un chapitre confié est un petit
 * fichier texte ; une page prise est un fichier image. Savoir où l'on en est,
 * c'est regarder ce qui existe — il n'y a pas de compteur à tenir à jour, donc
 * pas de compteur qui ment après une coupure.
 *
 * <pre>
 *   fond/ordre            les noms, dans l'ordre de la file
 *   fond/NOM.travail      ce qu'il faut prendre
 *   fond/NOM.fini         tout est passé ; dedans, le nombre de pages absentes
 *   fond/NOM.echec        combien d'essais ratés, et pourquoi
 *   chapitres/NOM/0000.jpg …
 * </pre>
 *
 * Aucune classe d'Android ici : le même code s'essaie sur un ordinateur
 * (test/unit/mobile/telechargement-fond.test.js).
 */
final class FileFond {

    /** Au-delà, on cesse d'insister : la personne décide. */
    static final int ESSAIS_MAX = 3;
    /** Le réseau revient tout seul ; un site qui refuse, non. De plus en plus espacés, douze essais tiennent une journée. */
    static final int ESSAIS_RESEAU_MAX = 12;

    static final class Travail {
        String nom, id, info, titre;
        /** L'API du hub, ou vide quand le téléphone est seul. */
        String base;
        /** Où redemander la liste des pages : certaines adresses ne vivent qu'un quart d'heure. */
        String relais;
        boolean seul;   // demandé par personne : jamais sur le réseau mobile
        final List<String> urls = new ArrayList<>();
    }

    static final class Echec {
        int essais;
        boolean reseau;
        String message = "";
        boolean bloque() { return essais >= (reseau ? ESSAIS_RESEAU_MAX : ESSAIS_MAX); }
    }

    private final File fond, chapitres;

    FileFond(File racine) {
        fond = new File(racine, "fond");
        chapitres = new File(racine, "chapitres");
    }

    /** Un nom de dossier, et rien d'autre : il vient d'une source distante. */
    static boolean nomValide(String nom) {
        return nom != null && nom.matches("[A-Za-z0-9_-]{1,120}");
    }

    // ── Déposer, ranger, retirer ────────────────────────────

    synchronized void deposer(Travail t) throws IOException {
        if (!nomValide(t.nom)) throw new IOException("Nom de chapitre refusé");
        noter(t);
        // Confié de nouveau, c'est reprendre : les pages déjà là restent.
        new File(fond, t.nom + ".fini").delete();
        new File(fond, t.nom + ".echec").delete();
        ecrireOrdre(ordre());   // le nouveau, encore inconnu de l'ordre, y passe en dernier
    }

    /** Les adresses des pages ont changé en route ; le chapitre a pu être retiré entre-temps. */
    synchronized void corriger(Travail t) throws IOException {
        if (new File(fond, t.nom + ".travail").isFile()) noter(t);
    }

    private void noter(Travail t) throws IOException {
        StringBuilder s = new StringBuilder("inko-fond 1\n");
        for (String l : new String[] { t.id, t.info, t.titre, t.base, t.relais, t.seul ? "seul" : "" }) s.append(uneLigne(l)).append('\n');
        for (String u : t.urls) s.append(uneLigne(u)).append('\n');
        ecrire(new File(fond, t.nom + ".travail"), s.toString());
    }

    synchronized List<String> ordre() {
        List<String> o = new ArrayList<>();
        for (String l : lignes(new File(fond, "ordre"))) {
            if (nomValide(l) && !o.contains(l) && new File(fond, l + ".travail").isFile()) o.add(l);
        }
        // Un travail que l'ordre a oublié (coupure entre deux écritures) passe à la fin.
        String[] tous = fond.list();
        if (tous == null) return o;
        Arrays.sort(tous);
        for (String f : tous) {
            if (!f.endsWith(".travail")) continue;
            String nom = f.substring(0, f.length() - 8);
            if (!o.contains(nom)) o.add(nom);
        }
        return o;
    }

    synchronized void ordonner(List<String> noms) throws IOException {
        List<String> o = ordre(), neuf = new ArrayList<>();
        for (String n : noms) if (o.contains(n) && !neuf.contains(n)) neuf.add(n);
        for (String n : o) if (!neuf.contains(n)) neuf.add(n);
        ecrireOrdre(neuf);
    }

    /** L'application a pris note : la file oublie le chapitre, les pages restent. */
    synchronized void oublier(String nom) {
        if (!nomValide(nom)) return;
        for (String fin : new String[] { ".travail", ".fini", ".echec" }) new File(fond, nom + fin).delete();
        try { ecrireOrdre(ordre()); } catch (IOException e) { /* `ordre()` écarte de lui-même ce qui n'existe plus */ }
    }

    synchronized void effacer(String nom) {
        if (!nomValide(nom)) return;
        oublier(nom);
        effacerImages(nom);
    }

    /** Les images seules : le chapitre est rangé ailleurs, ou retiré. */
    void effacerImages(String nom) {
        if (!nomValide(nom)) return;
        File d = images(nom);
        File[] pages = d.listFiles();
        if (pages != null) for (File p : pages) p.delete();
        d.delete();
    }

    // ── Lire ────────────────────────────────────────────────

    Travail lire(String nom) {
        if (!nomValide(nom)) return null;
        List<String> l = lignes(new File(fond, nom + ".travail"));
        if (l.size() < 8 || !"inko-fond 1".equals(l.get(0))) return null;
        Travail t = new Travail();
        t.nom = nom; t.id = l.get(1); t.info = l.get(2); t.titre = l.get(3); t.base = l.get(4); t.relais = l.get(5);
        t.seul = "seul".equals(l.get(6));
        t.urls.addAll(l.subList(7, l.size()));
        return t;
    }

    /** Le premier qui reste à prendre, hors de ceux qu'on vient d'essayer. */
    synchronized Travail prochain(Collection<String> vus) {
        for (Travail t : restants()) if (!vus.contains(t.nom)) return t;
        return null;
    }

    boolean fini(String nom) { return new File(fond, nom + ".fini").isFile(); }

    int absentes(String nom) {
        List<String> l = lignes(new File(fond, nom + ".fini"));
        return l.isEmpty() ? 0 : entier(l.get(0));
    }

    Echec echec(String nom) {
        Echec e = new Echec();
        List<String> l = lignes(new File(fond, nom + ".echec"));
        if (l.size() < 3) return e;
        e.essais = entier(l.get(0)); e.reseau = "reseau".equals(l.get(1)); e.message = l.get(2);
        return e;
    }

    /** Ceux qui restent à prendre : ni finis, ni abandonnés. */
    List<Travail> restants() {
        List<Travail> out = new ArrayList<>();
        for (String nom : ordre()) {
            if (fini(nom) || echec(nom).bloque()) continue;
            Travail t = lire(nom);
            if (t != null) out.add(t);
        }
        return out;
    }

    void finir(String nom, int absentes) throws IOException {
        if (!new File(fond, nom + ".travail").isFile()) return;   // retiré entre-temps
        new File(fond, nom + ".echec").delete();
        ecrire(new File(fond, nom + ".fini"), absentes + "\n");
    }

    void echouer(String nom, boolean reseau, String message) throws IOException {
        if (!new File(fond, nom + ".travail").isFile()) return;
        Echec avant = echec(nom);
        int n = avant.reseau == reseau ? avant.essais + 1 : 1;
        ecrire(new File(fond, nom + ".echec"), n + "\n" + (reseau ? "reseau" : "refus") + "\n" + uneLigne(message) + "\n");
    }

    // ── Les pages ───────────────────────────────────────────

    File images(String nom) { return new File(chapitres, nom); }

    /** La place prise par un chapitre. */
    long octets(String nom) {
        long n = 0;
        File[] la = images(nom).listFiles();
        if (la != null) for (File f : la) n += f.length();
        return n;
    }

    static String numero(int i) { return String.format(java.util.Locale.ROOT, "%04d", i); }

    /** Page par page : le fichier, ou {@code null} s'il manque. */
    File[] pages(String nom, int total) {
        File[] out = new File[total];
        File[] la = images(nom).listFiles();
        if (la == null) return out;
        for (File f : la) {
            String n = f.getName();
            if (n.length() < 6 || n.endsWith(".part")) continue;
            int i = entier(n.substring(0, 4));
            if (n.charAt(4) == '.' && i < total && numero(i).equals(n.substring(0, 4))) out[i] = f;
        }
        return out;
    }

    // ── Écrire sans jamais laisser un fichier à moitié ──────

    private void ecrireOrdre(List<String> o) throws IOException {
        StringBuilder s = new StringBuilder();
        for (String n : o) s.append(n).append('\n');
        ecrire(new File(fond, "ordre"), s.toString());
    }

    static void ecrire(File cible, String texte) throws IOException {
        File parent = cible.getParentFile();
        if (!parent.isDirectory() && !parent.mkdirs() && !parent.isDirectory()) throw new IOException("Dossier impossible à créer");
        File neuf = new File(parent, cible.getName() + ".neuf");
        try (FileOutputStream f = new FileOutputStream(neuf); Writer w = new OutputStreamWriter(f, StandardCharsets.UTF_8)) {
            w.write(texte);
            w.flush();
            f.getFD().sync();
        }
        // `renameTo` ne remplace pas un fichier existant partout ; `move` le promet, d'un seul coup.
        Files.move(neuf.toPath(), cible.toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
    }

    static List<String> lignes(File f) {
        List<String> out = new ArrayList<>();
        if (!f.isFile()) return out;
        try (BufferedReader r = new BufferedReader(new InputStreamReader(new FileInputStream(f), StandardCharsets.UTF_8))) {
            String l;
            while ((l = r.readLine()) != null) out.add(l);
        } catch (IOException e) {
            out.clear();
        }
        return out;
    }

    private static String uneLigne(String s) { return s == null ? "" : s.replaceAll("[\\r\\n]+", " ").trim(); }

    private static int entier(String s) {
        try { return Math.max(0, Integer.parseInt(s.trim())); } catch (NumberFormatException e) { return 0; }
    }
}
