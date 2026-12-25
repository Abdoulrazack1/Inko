package app.inko.mobile;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Prend les chapitres confiés, page après page (DL-07).
 *
 * L'une après l'autre, comme dans la page web : aller plus vite assommerait le
 * site, et c'est ainsi qu'on fait bannir une adresse. Une page déjà là n'est pas
 * redemandée ; une page en cours s'écrit à côté (« .part ») et ne prend son nom
 * qu'entière. Couper le courant au milieu ne laisse donc jamais une moitié
 * d'image qui passerait pour la bonne.
 *
 * Aucune classe d'Android ici, pour la même raison que {@link FileFond}.
 */
final class Telechargeur {

    /** Ce qu'il est advenu d'un chapitre — ou du passage entier. */
    enum Fin { OK, ARRET, RESEAU, PLACE, REFUS }

    interface Suivi {
        /** Demandé avant chaque page : pause, condition perdue, heure passée. */
        boolean arreter();
        /** Un chapitre que personne n'a demandé attend le Wi-Fi. */
        boolean permis(FileFond.Travail t);
        void page(FileFond.Travail t, int faites, int total);
        void fin(FileFond.Travail t, Fin fin, int absentes);
    }

    private enum Reponse { PRISE, REFUSEE, INJOIGNABLE }

    /** En dessous, on s'arrête avant qu'Android ne se plaigne. */
    static final long PLACE_MIN = 80L * 1024 * 1024;

    /**
     * MangaDex demande que les applications se nomment, et refuse ses images à
     * un agent de navigateur. Partagé avec {@link ImagesSources}.
     */
    static final String AGENT = "Inko-Android (+https://github.com/Abdoulrazack1/Inko)";
    private static final String[] HOTES_NOMMES = { "mangadex.org", "mangadex.network" };

    private final FileFond file;
    private final String agent, jeton;
    private final int pause;
    private final long placeMin;
    Extensions extensions;
    /** Les sites qui refusent l'application en direct : on passe par le hub sans redemander. */
    private final Set<String> refus = new HashSet<>();

    /** @param agent celui de la vue web ; @param jeton du hub, ou {@code null} */
    Telechargeur(FileFond file, String agent, String jeton) { this(file, agent, jeton, 60, PLACE_MIN); }

    Telechargeur(FileFond file, String agent, String jeton, int pauseMs, long placeMin) {
        this.file = file;
        this.agent = agent;
        this.jeton = jeton;
        this.pause = pauseMs;
        this.placeMin = placeMin;
    }

    static boolean seNomme(String hote) {
        if (hote == null) return false;
        for (String h : HOTES_NOMMES) if (hote.equals(h) || hote.endsWith("." + h)) return true;
        return false;
    }

    /**
     * Toute la file, une fois. Un chapitre confié pendant ce temps est pris
     * aussi : la file est relue à chaque tour.
     *
     * @return OK si tout ce qui pouvait être essayé l'a été
     */
    Fin tourner(Suivi suivi) throws IOException {
        Set<String> vus = new HashSet<>();
        for (FileFond.Travail t; (t = file.prochain(vus)) != null; ) {
            if (suivi.arreter()) return Fin.ARRET;
            vus.add(t.nom);
            if (!suivi.permis(t)) continue;
            Fin fin = prendre(t, suivi);
            if (fin == Fin.ARRET || fin == Fin.PLACE) return fin;
            if (fin == Fin.REFUS) file.echouer(t.nom, false, "Le site refuse ces pages");
            if (fin == Fin.RESEAU) {
                // Quarante chapitres du même site éteint : une seule attente,
                // pas quarante. Tous comptent l'essai, tous reviendront ensemble.
                String chemin = chemin(t);
                for (FileFond.Travail autre : file.restants()) {
                    if (!chemin.equals(chemin(autre)) || (vus.contains(autre.nom) && !autre.nom.equals(t.nom))) continue;
                    vus.add(autre.nom);
                    file.echouer(autre.nom, true, "Le site ne répond pas");
                }
            }
            suivi.fin(t, fin, fin == Fin.OK ? file.absentes(t.nom) : 0);
        }
        return Fin.OK;
    }

    private static String chemin(FileFond.Travail t) { return t.base + " " + (t.urls.isEmpty() ? "" : hote(t.urls.get(0))); }

    private Fin prendre(FileFond.Travail t, Suivi suivi) throws IOException {
        File dossier = file.images(t.nom);
        if (!dossier.isDirectory() && !dossier.mkdirs() && !dossier.isDirectory()) throw new IOException("Dossier impossible à créer");
        int total = t.urls.size(), faites = 0, absentes = 0;
        boolean relu = t.relais.isEmpty();
        File[] deja = file.pages(t.nom, total);
        for (File f : deja) if (f != null) faites++;
        suivi.page(t, faites, total);

        for (int i = 0; i < total; i++) {
            if (suivi.arreter()) return Fin.ARRET;
            if (deja[i] != null) continue;
            if (dossier.getUsableSpace() < placeMin) return Fin.PLACE;

            Reponse r = chercher(t, i, dossier);
            if (r != Reponse.PRISE && !relu) {
                // Confié hier soir, pris ce matin : l'adresse a pu expirer.
                relu = true;
                List<String> neuves = relire(t);
                if (neuves != null && neuves.size() == total && !neuves.equals(t.urls)) {
                    t.urls.clear();
                    t.urls.addAll(neuves);
                    file.corriger(t);
                    r = chercher(t, i, dossier);
                }
            }
            if (r != Reponse.PRISE && !suivi.arreter()) {
                dormir(300);
                r = chercher(t, i, dossier);
            }
            // Rien ne répond : ce n'est pas la page qui manque, c'est le réseau.
            // La compter absente rendrait un chapitre troué pour un tunnel.
            if (r == Reponse.INJOIGNABLE) return suivi.arreter() ? Fin.ARRET : Fin.RESEAU;
            if (r == Reponse.REFUSEE) absentes++; else suivi.page(t, ++faites, total);
            dormir(pause);
        }
        if (faites == 0) return Fin.REFUS;
        file.finir(t.nom, absentes);
        return Fin.OK;
    }

    /**
     * Le même ordre que la page web : la copie que le hub a peut-être déjà, le
     * site lui-même, puis le hub qui le demande à notre place.
     */
    private Reponse chercher(FileFond.Travail t, int i, File dossier) {
        String url = t.urls.get(i), site = hote(url);
        int mihon = extensions == null ? -1 : url.indexOf(Extensions.CHEMIN);
        if (mihon > 0) return parExtension(url.substring(mihon), dossier, i);
        boolean hub = !t.base.isEmpty();
        String parHub = hub ? t.base + "/img?u=" + encoder(url) : null;
        if (hub && essayer(parHub + "&cache=seul", dossier, i) == Reponse.PRISE) return Reponse.PRISE;

        Reponse direct = Reponse.REFUSEE;
        if (!hub || !refus.contains(site)) {
            direct = essayer(url, dossier, i);
            if (direct == Reponse.PRISE || !hub) return direct;
        }
        Reponse r = essayer(parHub, dossier, i);
        if (r == Reponse.PRISE) refus.add(site);
        // Le site refuse, et le hub, qui saurait lui parler, est éteint : la
        // page n'est pas perdue, elle attend le retour à la maison.
        return r;
    }

    /** SRC-13 : la page d'une extension Mihon n'a pas d'adresse sur Internet, l'extension la demande. */
    interface Extensions {
        String CHEMIN = "/_inko_mihon_/";

        /** Écrit l'image dans {@code vers} et rend son type. */
        String prendre(String chemin, File vers) throws IOException;
    }

    private Reponse parExtension(String chemin, File dossier, int i) {
        File part = new File(dossier, FileFond.numero(i) + ".part");
        try {
            String type = extensions.prendre(chemin, part).toLowerCase(Locale.ROOT);
            if (type.startsWith("text/") || type.contains("json")) { part.delete(); return Reponse.REFUSEE; }
            if (part.length() > 0 && part.renameTo(new File(dossier, FileFond.numero(i) + extension(type, chemin)))) return Reponse.PRISE;
        } catch (IOException | RuntimeException e) {
            // Réseau ou site : la page attendra le prochain passage.
        }
        part.delete();
        return Reponse.INJOIGNABLE;
    }

    private HttpURLConnection ouvrir(String url, String accepte) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(30000);
        String a = seNomme(c.getURL().getHost()) ? AGENT : agent;
        if (a != null) c.setRequestProperty("User-Agent", a);
        c.setRequestProperty("Accept", accepte);
        return c;
    }

    private Reponse essayer(String url, File dossier, int i) {
        File part = new File(dossier, FileFond.numero(i) + ".part");
        HttpURLConnection c = null;
        try {
            c = ouvrir(url, "image/*");
            int statut = c.getResponseCode();
            // 5xx et 429 : le site est là mais déborde. Réessayer plus tard a un sens.
            if (statut >= 500 || statut == 429) return Reponse.INJOIGNABLE;
            String type = c.getContentType() == null ? "" : c.getContentType().toLowerCase(Locale.ROOT);
            // Un portail de gare répond 200 avec sa page de connexion.
            if (statut == 200 && type.startsWith("text/html")) return Reponse.INJOIGNABLE;
            if (statut != 200 || type.startsWith("text/") || type.contains("json")) return Reponse.REFUSEE;
            long annonce = c.getContentLengthLong(), recu = 0;
            try (InputStream in = c.getInputStream(); FileOutputStream f = new FileOutputStream(part)) {
                byte[] bloc = new byte[16384];
                for (int n; (n = in.read(bloc)) > 0; recu += n) f.write(bloc, 0, n);
                f.getFD().sync();
            }
            if (recu == 0 || (annonce > 0 && recu != annonce)) { part.delete(); return Reponse.INJOIGNABLE; }
            if (part.renameTo(new File(dossier, FileFond.numero(i) + extension(type, url)))) return Reponse.PRISE;
            part.delete();
            return Reponse.INJOIGNABLE;
        } catch (IOException | IllegalArgumentException | ClassCastException e) {
            part.delete();
            return Reponse.INJOIGNABLE;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    // ── Redemander les adresses ─────────────────────────────

    private List<String> relire(FileFond.Travail t) {
        HttpURLConnection c = null;
        try {
            c = ouvrir(t.relais, "application/json");
            if (jeton != null && !t.base.isEmpty() && t.relais.startsWith(t.base + "/")) c.setRequestProperty("Authorization", "Bearer " + jeton);
            if (c.getResponseCode() != 200) return null;
            ByteArrayOutputStream o = new ByteArrayOutputStream();
            try (InputStream in = c.getInputStream()) {
                byte[] bloc = new byte[8192];
                for (int n; (n = in.read(bloc)) > 0 && o.size() < 4_000_000; ) o.write(bloc, 0, n);
            }
            return adresses(o.toString("UTF-8"), !t.urls.isEmpty() && t.urls.get(0).contains("/data-saver/"));
        } catch (IOException | IllegalArgumentException | ClassCastException e) {
            return null;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static final String TEXTE = "\"((?:[^\"\\\\]|\\\\.)*)\"";

    /** Les deux réponses connues : celle du hub ({@code pages[].url}) et celle de MangaDex. */
    static List<String> adresses(String json, boolean allegee) {
        List<String> out = new ArrayList<>();
        Matcher pages = Pattern.compile("\"pages\"\\s*:\\s*\\[").matcher(json);
        if (pages.find()) {
            Matcher m = Pattern.compile("\"url\"\\s*:\\s*" + TEXTE).matcher(json);
            for (int de = pages.end(); m.find(de); de = m.end()) out.add(texte(m.group(1)));
            return out;
        }
        Matcher base = Pattern.compile("\"baseUrl\"\\s*:\\s*" + TEXTE).matcher(json);
        Matcher hash = Pattern.compile("\"hash\"\\s*:\\s*" + TEXTE).matcher(json);
        Matcher liste = Pattern.compile("\"" + (allegee ? "dataSaver" : "data") + "\"\\s*:\\s*\\[([^\\]]*)\\]").matcher(json);
        if (!base.find() || !hash.find() || !liste.find()) return out;
        String debut = texte(base.group(1)) + (allegee ? "/data-saver/" : "/data/") + texte(hash.group(1)) + "/";
        Matcher nom = Pattern.compile(TEXTE).matcher(liste.group(1));
        while (nom.find()) out.add(debut + texte(nom.group(1)));
        return out;
    }

    private static String texte(String brut) {
        if (brut.indexOf('\\') < 0) return brut;
        StringBuilder s = new StringBuilder();
        for (int i = 0; i < brut.length(); i++) {
            char c = brut.charAt(i);
            if (c != '\\' || i + 1 >= brut.length()) { s.append(c); continue; }
            char d = brut.charAt(++i);
            if (d == 'u' && i + 4 < brut.length()) {
                s.append((char) Integer.parseInt(brut.substring(i + 1, i + 5), 16));
                i += 4;
            } else s.append(d);   // dans une adresse, seul « \/ » se rencontre
        }
        return s.toString();
    }

    // ── Petits outils ───────────────────────────────────────

    /** DL-03 : combien de millisecondes avant l'heure choisie ; 0 si on y est. « 22-7 » passe minuit. */
    static long avantPlage(String plage, int heure, int minute) {
        if (plage == null || !plage.matches("\\d{1,2}-\\d{1,2}")) return 0;
        String[] m = plage.split("-");
        int de = Integer.parseInt(m[0]), a = Integer.parseInt(m[1]);
        boolean dedans = de == a || (de < a ? heure >= de && heure < a : heure >= de || heure < a);
        return dedans ? 0 : (((de - heure + 24) % 24) * 60L - minute) * 60_000L;
    }

    /** Le type annoncé d'abord ; le nom du fichier ne sert qu'à défaut. */
    static String extension(String type, String url) {
        for (String t : new String[] { "png", "webp", "gif", "avif" }) if (type.contains(t)) return "." + t;
        if (type.contains("jpeg") || type.contains("jpg")) return ".jpg";
        String chemin = url.replaceAll("[?#].*$", "").toLowerCase(Locale.ROOT);
        for (String t : new String[] { "png", "webp", "gif", "avif", "jpg" }) if (chemin.endsWith("." + t)) return "." + t;
        return chemin.endsWith(".jpeg") ? ".jpg" : ".img";
    }

    private static String hote(String url) {
        try { return new URL(url).getHost(); } catch (IOException e) { return url; }
    }

    private static String encoder(String s) {
        try { return URLEncoder.encode(s, "UTF-8"); } catch (java.io.UnsupportedEncodingException e) { throw new IllegalStateException(e); }
    }

    private static void dormir(long ms) {
        try { Thread.sleep(ms); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
    }
}
