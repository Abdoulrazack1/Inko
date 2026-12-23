package app.inko.mobile;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

/**
 * Fait tourner la file de la voix (ROM-07) sur le poste : une commande par ligne,
 * champs séparés par des tabulations. Lancé par test/unit/mobile/voix.test.js.
 */
public final class EssaiVoix {
    public static void main(String[] args) throws IOException {
        FileVoix f = new FileVoix();
        FileVoix.Morceau m = null;
        BufferedReader entree = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
        StringBuilder dit = new StringBuilder();
        for (String ligne; (ligne = entree.readLine()) != null;) {
            String[] a = ligne.split("\t", -1);
            switch (a[0]) {
                case "poser": f.poser(chapitre(a, 4), Integer.parseInt(a[2]), Integer.parseInt(a[3])); break;
                case "ajouter": f.ajouter(chapitre(a, 2)); break;
                case "completer": f.completer(); break;
                case "dire":   // le morceau entier, jusqu'au bout
                    m = f.morceau();
                    if (m != null) f.dit(m);
                    dit.append(m == null ? "(rien)" : m.texte).append('\n');
                    break;
                case "commencer": m = f.morceau(); dit.append(m == null ? "(rien)" : m.texte).append('\n'); break;
                case "mot": f.mot(m, Integer.parseInt(a[1])); break;
                case "suivant": dit.append(f.chapitreSuivant()).append('\n'); break;
                case "avancer": dit.append(f.avancer()).append('\n'); break;
                case "reculer": f.reculer(); break;
                case "ou": dit.append(f.chapitre().id).append(' ').append(f.idx()).append(' ').append(f.position()).append(' ').append(f.complet()).append('\n'); break;
                case "coupe": dit.append(FileVoix.coupe(a[1], Integer.parseInt(a[2]), Integer.parseInt(a[3]))).append('\n'); break;
                default: throw new IllegalArgumentException(ligne);
            }
        }
        System.out.print(dit);
    }

    private static FileVoix.Chapitre chapitre(String[] a, int depuis) {
        return new FileVoix.Chapitre(a[1], "Chapitre " + a[1], Arrays.copyOfRange(a, Math.min(depuis, a.length), a.length));
    }
}
