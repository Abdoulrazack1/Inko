package app.inko.mobile;

import java.util.ArrayDeque;
import java.util.Deque;

/**
 * Ce que la voix a à dire, et où elle en est (ROM-07).
 *
 * Des chapitres, chacun en paragraphes. La page les prépare et en garde un ou
 * deux d'avance ici : écran éteint, la lecture n'attend ni elle ni le réseau.
 *
 * Aucune classe d'Android : test/unit/mobile/voix.test.js la fait tourner.
 */
final class FileVoix {

    /** Un moteur vocal refuse les textes de plus de 4000 signes (getMaxSpeechInputLength). */
    static final int MORCEAU_MAX = 3500;

    static final class Chapitre {
        final String id, titre;
        final String[] textes;

        Chapitre(String id, String titre, String[] textes) {
            this.id = id;
            this.titre = titre;
            this.textes = textes;
        }
    }

    /** Un paragraphe, ou un bout de paragraphe trop long pour être dit d'une traite. */
    static final class Morceau {
        final String texte;
        final int debut, fin;
        final boolean dernier;

        private Morceau(String texte, int debut, int fin, boolean dernier) {
            this.texte = texte;
            this.debut = debut;
            this.fin = fin;
            this.dernier = dernier;
        }
    }

    private final Deque<Chapitre> chapitres = new ArrayDeque<>();
    private int idx, position;
    private boolean complet;

    /** Repart de ce chapitre. Ce qui attendait derrière est oublié. */
    void poser(Chapitre c, int i, int p) {
        chapitres.clear();
        chapitres.add(c);
        complet = false;
        idx = Math.max(0, Math.min(i, c.textes.length));
        position = idx < c.textes.length ? debutDuMot(c.textes[idx], p) : 0;
    }

    void ajouter(Chapitre c) {
        for (Chapitre x : chapitres) if (x.id.equals(c.id)) return;
        chapitres.add(c);
    }

    /** Il n'y a rien après le dernier chapitre reçu. */
    void completer() { complet = true; }
    boolean complet() { return complet && chapitres.size() <= 1; }

    Chapitre chapitre() { return chapitres.peek(); }
    int idx() { return idx; }
    int position() { return position; }
    boolean vide() { return chapitres.isEmpty(); }

    /** Ce qui reste du paragraphe, ou `null` au bout du chapitre. */
    Morceau morceau() {
        Chapitre c = chapitres.peek();
        while (c != null && idx < c.textes.length) {
            String t = c.textes[idx];
            if (position < t.length() && !t.substring(position).trim().isEmpty()) {
                int fin = coupe(t, position, MORCEAU_MAX);
                return new Morceau(t.substring(position, fin), position, fin, fin >= t.length());
            }
            idx++;
            position = 0;
        }
        return null;
    }

    /** Ce morceau est dit jusqu'au bout. */
    void dit(Morceau m) {
        if (m.dernier) { idx++; position = 0; } else position = m.fin;
    }

    /** Le moteur en est à ce signe du morceau. */
    void mot(Morceau m, int depuis) {
        if (depuis >= 0 && m.debut + depuis <= m.fin) position = m.debut + depuis;
    }

    /** @return faux si le chapitre d'après n'est pas (encore) là. */
    boolean chapitreSuivant() {
        if (chapitres.size() < 2) return false;
        chapitres.remove();
        idx = 0;
        position = 0;
        return true;
    }

    /** Le paragraphe d'après ; au bout du chapitre, le chapitre d'après. */
    boolean avancer() {
        Chapitre c = chapitres.peek();
        if (c == null) return false;
        if (idx + 1 < c.textes.length) { idx++; position = 0; return true; }
        return chapitreSuivant();
    }

    /** Au début du paragraphe, puis à celui d'avant : le geste d'une touche « précédent ». */
    void reculer() {
        Chapitre c = chapitres.peek();
        if (c == null) return;
        if (idx >= c.textes.length) idx = Math.max(0, c.textes.length - 1);
        else if (position <= 40 && idx > 0) idx--;
        position = 0;
    }

    static int debutDuMot(String t, int i) {
        int k = Math.max(0, Math.min(i, t.length()));
        while (k > 0 && !Character.isWhitespace(t.charAt(k - 1))) k--;
        return k;
    }

    /** Où s'arrêter : à la fin d'une phrase, sinon entre deux mots, sinon net. */
    static int coupe(String t, int depuis, int max) {
        if (t.length() - depuis <= max) return t.length();
        int mot = -1;
        for (int i = depuis + max; i > depuis + max / 3; i--) {
            char c = t.charAt(i - 1);
            if ("。！？".indexOf(c) >= 0) return i;
            if (!Character.isWhitespace(c)) continue;
            if (mot < 0) mot = i;
            if (i >= 2 && ".!?…»”".indexOf(t.charAt(i - 2)) >= 0) return i;
        }
        if (mot > 0) return mot;
        int fin = depuis + max;
        return Character.isHighSurrogate(t.charAt(fin - 1)) ? fin - 1 : fin;
    }
}
