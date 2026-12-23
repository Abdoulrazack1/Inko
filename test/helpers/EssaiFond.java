package app.inko.mobile;

import java.io.File;
import java.util.Arrays;

/**
 * Le téléchargement en tâche de fond, conduit depuis un terminal : le même code
 * que dans l'application, sans Android autour. Appelé par
 * test/unit/mobile/telechargement-fond.test.js, une commande par processus —
 * c'est ce qui fait de chaque appel un « redémarrage du téléphone ».
 */
public final class EssaiFond {
    public static void main(String[] a) throws Exception {
        FileFond file = new FileFond(new File(a[1]));
        switch (a[0]) {
            case "deposer": {
                FileFond.Travail t = new FileFond.Travail();
                t.nom = a[2]; t.id = "id:" + a[2]; t.info = "{\"mangaTitle\":\"Été\"}"; t.titre = "Titre\nsur deux lignes"; t.base = a[3]; t.relais = a[4];
                t.seul = a[2].startsWith("seul");
                t.urls.addAll(Arrays.asList(a).subList(5, a.length));
                file.deposer(t);
                break;
            }
            case "ordonner": file.ordonner(Arrays.asList(a).subList(2, a.length)); break;
            case "oublier": file.oublier(a[2]); break;
            case "cbz": {   // cbz <racine> <nom> <total> <sortie> <série> <numéro>
                Cbz.Repere r = new Cbz.Repere();
                r.adresse = "content://essai/" + a[2];
                try (java.io.OutputStream o = new java.io.FileOutputStream(a[4])) {
                    r.pages.addAll(Cbz.ecrire(file.pages(a[2], Integer.parseInt(a[3])), Cbz.comicInfo(a[5], a[6], 2, "mangadex"), o));
                }
                File repere = new File(a[1], "cbz/" + a[2]);
                FileFond.ecrire(repere, r.texte());
                System.out.println(Cbz.nomFichier(a[5]) + "|" + Cbz.numero(a[6]) + "|" + r.octets());
                // Relu depuis le disque, puis page par page, comme dans l'application.
                for (Cbz.Page p : Cbz.Repere.lire(FileFond.lignes(repere)).pages) {
                    if (p == null) { System.out.println("absente"); continue; }
                    java.io.FileInputStream in = new java.io.FileInputStream(a[4]);
                    in.getChannel().position(p.debut);
                    java.security.MessageDigest m = java.security.MessageDigest.getInstance("SHA-256");
                    int n = 0;
                    try (java.io.InputStream plage = new Cbz.Plage(in, p.taille)) {
                        byte[] bloc = new byte[1000];
                        for (int lu; (lu = plage.read(bloc)) > 0; n += lu) m.update(bloc, 0, lu);
                    }
                    System.out.println(p.extension + " " + n + " " + new java.math.BigInteger(1, m.digest()).toString(16));
                }
                return;
            }
            case "plage": System.out.println(Telechargeur.avantPlage(a[2], Integer.parseInt(a[3]), Integer.parseInt(a[4])) / 60000); return;
            case "effacer": file.effacer(a[2]); break;
            case "tourner": {   // un passage de TelechargementWorker
                int arretApres = Integer.parseInt(a[2]);
                long place = a.length > 3 ? Long.parseLong(a[3]) : 0;
                int[] n = { 0 };
                Telechargeur.Fin fin = new Telechargeur(file, "Essai", "secret", 0, place).tourner(new Telechargeur.Suivi() {
                    public boolean arreter() { return n[0] >= arretApres; }
                    public boolean permis(FileFond.Travail t) { return !t.seul; }
                    public void page(FileFond.Travail t, int faites, int total) { n[0]++; System.out.println("page " + faites + "/" + total); }
                    public void fin(FileFond.Travail t, Telechargeur.Fin f, int absentes) { System.out.println("fin " + t.nom + " " + f); }
                });
                System.out.println("passage " + fin);
                break;
            }
            default: throw new IllegalArgumentException(a[0]);
        }
        for (String nom : file.ordre()) {
            FileFond.Travail t = file.lire(nom);
            StringBuilder s = new StringBuilder();
            for (File f : file.pages(nom, t.urls.size())) s.append(' ').append(f == null ? "-" : f.getName() + ":" + f.length());
            FileFond.Echec e = file.echec(nom);
            System.out.println("etat " + nom + " titre=" + t.titre + " fini=" + file.fini(nom) + " absentes=" + file.absentes(nom) + " essais=" + e.essais + " bloque=" + e.bloque() + s);
        }
    }
}
