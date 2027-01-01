// ============================================================
// Livres en français — extension Inko (type 'book', domaine public FR)
// ============================================================
// ⚠ Extension communautaire. Même moteur que Project Gutenberg
// (API Gutendex, gutendex.com) mais VERROUILLÉE sur les livres en
// français : ~4 000 classiques du domaine public (Hugo, Zola, Balzac,
// Dumas, Verne, Flaubert, Maupassant…). Aucune clé requise, texte
// intégral, 100 % légal et gratuit.
//   - listes    : /books?languages=fr&sort=popular | ?sort=descending
//   - recherche : /books?languages=fr&search=…
//   - livre     : /books/<id>
//   - texte     : miroir /cache/epub/<id>/pg<id>.txt (fiable)
//
// IDs : livre = id numérique Gutenberg ; chapitre = "<id>:<rang>" (ou ":full", tout le livre).
// ============================================================
const { execFile } = require('child_process');

const API  = 'https://gutendex.com';
const UA   = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const PER  = 32;
const LANG = 'fr';   // ← la seule différence de fond avec l'extension Gutenberg

function curlGet(url, maxBuffer = 32 * 1024 * 1024, asBuffer = false, delaiMs = 0) {
    // `-m` en SECONDES, au minimum 1 : un appelant qui demande un delai
    // court le fait pour pouvoir se rabattre, pas pour attendre.
    const max = delaiMs ? String(Math.max(1, Math.round(delaiMs / 1000))) : '30';
    return new Promise((resolve, reject) => {
        execFile('curl', ['-s', '-f', '-L', '--compressed', '-m', max, '-A', UA, url],
            { maxBuffer, windowsHide: true, encoding: asBuffer ? 'buffer' : 'utf8' }, (err, stdout) => {
                if (err) return reject(new Error('curl : ' + err.message));
                if (!stdout || !stdout.length) return reject(new Error('réponse vide'));
                resolve(stdout);
            });
    });
}

const cache = new Map();

// ── Gutendex laisse parfois une demande sans réponse (C51) ──
// Mesuré le 31 décembre : une demande pend, et la même, refaite aussitôt,
// répond en 0,1 s. On relance donc sans abandonner la première, et la plus
// rapide gagne. Le tout tient sous les 15 s de la recherche générale du hub.
const DELAI_MS = 14_000, RELANCE_MS = 4000, ESSAIS = 3;
function insister(url, delaiMs) {
    const debut = Date.now();
    return new Promise((ok, ko) => {
        let lances = 0, rates = 0, gagne = false, minuteur = null;
        const lancer = () => {
            const reste = delaiMs - (Date.now() - debut);
            if (gagne || lances >= ESSAIS || (lances && reste < 1000)) return;
            lances++;
            if (lances < ESSAIS) minuteur = setTimeout(lancer, Math.min(RELANCE_MS, delaiMs / ESSAIS));
            curlGet(url, undefined, false, reste).then((brut) => {
                const val = JSON.parse(brut);
                gagne = true; clearTimeout(minuteur); ok(val);
            }).catch((e) => {
                if (gagne || ++rates < lances) return;
                // Refus net : on souffle une seconde avant de redemander.
                clearTimeout(minuteur);
                if (lances >= ESSAIS || delaiMs - (Date.now() - debut) < 2200) return ko(e);
                minuteur = setTimeout(lancer, 1200);
            });
        };
        lancer();
    });
}

// Un délai court demandé par l'appelant (le tri, qui est facultatif) ne
// mérite qu'un essai : on veut échouer VITE pour se rabattre.
async function getJson(url, ttl = 300_000, delaiMs = 0, tout = DELAI_MS) {
    const hit = cache.get(url);
    if (hit && hit.exp > Date.now()) return hit.val;
    const val = delaiMs ? JSON.parse(await curlGet(url, undefined, false, delaiMs)) : await insister(url, tout);
    cache.set(url, { val, exp: Date.now() + ttl });
    return val;
}

function mapBook(b) {
    const cover = b.formats && (b.formats['image/jpeg'] || '');
    return {
        id: String(b.id),
        // « Die Todtenhand : $b Fortsetzung… » : un code de bibliothécaire, resté dans le titre.
        title: (b.title || '').replace(/\s*\$[a-z]\s+/g, ' ').trim() || 'Sans titre',
        titleAlt: '',
        author: (b.authors || []).map(a => a.name).join(', '),
        description: (b.summaries && b.summaries[0]) || (b.subjects || []).slice(0, 4).join(' · ') || '',
        status: 'completed',
        year: null, demographic: null,
        tags: (b.subjects || []).slice(0, 8),
        cover, coverLarge: cover, coverThumb: cover,
        contentRating: 'safe',
        langs: b.languages || ['fr'],
    };
}

// ── La fiche, quand Gutendex se tait (C51) ──────────────────
// gutenberg.org décrit chaque livre dans un petit fichier OPDS. Sa recherche,
// elle, est fermée aux programmes (robots.txt) : on ne s'en sert pas.
const FICHE_MS = 6000;
const lisible = (t) => t.split('<').map((bout, i) => (i ? bout.slice(bout.indexOf('>') + 1) : bout)).join('')
    .replace(/&#(x?)([\da-f]+);/gi, (_, x, n) => String.fromCodePoint(parseInt(n, x ? 16 : 10)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();
async function notice(id) {
    const xml = await curlGet(`https://www.gutenberg.org/ebooks/${encodeURIComponent(id)}.opds`, undefined, false, 15_000);
    return xml.slice(xml.lastIndexOf('<entry>'));
}
async function ficheDuSite(id) {
    const n = encodeURIComponent(id), livre = await notice(id);
    const tous = (re) => [...livre.matchAll(re)].map((m) => lisible(m[1])).filter(Boolean);
    const [title] = tous(/<title>([\s\S]*?)<\/title>/g);
    if (!livre.startsWith('<entry>') || !title) throw new Error('réponse vide');
    return mapBook({
        id, title,
        authors: tous(/<author>\s*<name>([\s\S]*?)<\/name>/g).map((name) => ({ name })),
        summaries: tous(/<p>\s*Summary:([\s\S]*?)<\/p>/g),
        subjects: tous(/<category scheme="[^"]*\/LCSH" term="([^"]*)"/g),
        languages: tous(/<dcterms:language>([\s\S]*?)<\/dcterms:language>/g),
        formats: { 'image/jpeg': `https://www.gutenberg.org/cache/epub/${n}/pg${n}.cover.medium.jpg` },
    });
}

// ── Les fichiers à télécharger ──────────────────────────────
// Un livre à la fois, quand le lecteur le demande : le site réserve ses pages
// aux personnes. Sans mention de droits claire, rien n'est proposé.
const FORMATS = { 'application/epub+zip': 'epub', 'application/x-mobipocket-ebook': 'mobi', 'application/pdf': 'pdf' };
/** `liens` : [type, adresse]. Un seul fichier par format, le premier annoncé. */
function fichiers(liens, droits) {
    const files = new Map();
    for (const [type, href] of droits ? liens : []) {
        const url = /^https?:\/\/(?:www\.)?gutenberg\.org\//.test(href) ? href.replace(/^http:/, 'https:') : '';
        let format = FORMATS[String(type).split(';')[0].trim()];
        if (format === 'mobi' && /kf8/.test(url)) format = 'azw3';
        if (url && format && !files.has(format)) files.set(format, { id: format, format, url, droits });
    }
    return { files: [...files.values()] };
}
async function fichiersDuSite(id) {
    const livre = await notice(id);
    const liens = [...livre.matchAll(/<link\s([^>]*)>/g)].map((m) => {
        const a = (nom) => lisible((new RegExp(`\\b${nom}="([^"]*)"`).exec(m[1]) || [])[1] || '');
        return a('rel') === 'http://opds-spec.org/acquisition' ? [a('type'), new URL(a('href'), 'https://www.gutenberg.org').href] : ['', ''];
    });
    return fichiers(liens, /public domain in the usa/i.test(livre) ? 'domaine-public' : null);
}

// Boucle sur les pages Gutendex (32/page) jusqu'à réunir `limit` résultats
// (audit N-EXT-13 : un appel limit > 32, ex. le bouton « Aléatoire », ne
// recevait qu'une page), garde-fou de 4 requêtes par appel.
// ── Le slash final n'est pas cosmetique ─────────────────────
// `/books?page=1` rend un 301 vers `/books/?page=1`. Suivre cette
// redirection est gratuit... sauf avec un parametre de tri. Mesure du
// 9 novembre, curl, meme machine, meme instant :
//
//   /books/?page=1&sort=popular     0,08 s
//   /books/?page=1                  0,08 s
//   /books/?page=1&sort=descending   15 s
//   /books?page=1&sort=popular      PEND, delai de 30 s atteint
//
// L'extension demandait la derniere forme : la liste mise en avant ne
// revenait jamais, et le bac a sable disait « pas de reponse en 20 s ».
// On croyait la source lente ou tombee — elle repond en 80 ms.
//
// Le tri `descending` reste lent (15 s) cote Gutendex, slash ou pas :
// ca, c'est leur affaire, et le delai de 30 s le couvre.
// ── Le tri est une PREFERENCE, pas une exigence ─────────────
// Mesure du 9 novembre, curl, meme machine, meme instant :
//
//   /books/?languages=fr&page=1                     0,11 s
//   /books/?languages=fr&page=1&sort=popular        PEND (25 s)
//   /books/?languages=fr&page=1&sort=descending     503 apres 15 s
//
// Gutendex ne sait plus servir un tri combine a un filtre de langue.
// L'extension demandait le tri, attendait trente secondes, et rendait
// une erreur : la source paraissait morte alors qu'elle repond en cent
// millisecondes des qu'on ne trie pas.
//
// On essaie donc le tri avec un delai COURT, et on retombe sur la meme
// requete sans tri. Une liste non triee vaut infiniment mieux qu'une
// source absente — et le journal dit qu'on a du s'en passer, pour que
// personne ne croie le tri actif.
//
// « Populaire » est l'ordre habituel de Gutendex : le demander n'apporte rien,
// et avec une langue la demande pend (40 s sans réponse le 26 décembre, contre
// 0,1 s sans lui). Il ne sert donc plus qu'aux nouveautés.
const DELAI_TRI_MS = 4000;
let triAbandonne = false;

async function getJsonOuSansTri(base, extra, ttl, tout) {
    if (!extra || triAbandonne) return getJson(base + (triAbandonne ? '' : extra), ttl, 0, tout);
    try {
        return await getJson(base + extra, ttl, DELAI_TRI_MS);
    } catch (e) {
        triAbandonne = true;
        console.warn(`[gutenberg-fr] tri « ${extra.replace(/^&/, '')} » sans reponse `
            + `(${e.message}) — liste rendue SANS tri pour cette session.`);
        return getJson(base, ttl);
    }
}

async function browse({ limit = PER, offset = 0 } = {}, extra = '', filtre = '', tout = DELAI_MS) {
    const off = Math.max(0, +offset || 0);
    const lim = Math.max(1, +limit || PER);
    let page  = Math.floor(off / PER) + 1;
    let skip  = off % PER;               // entrées déjà servies sur la 1re page
    const acc = [];
    let total = 0, more = true;
    for (let n = 0; n < 4 && acc.length < lim && more; n++, page++) {
        const data = await getJsonOuSansTri(`${API}/books/?languages=${LANG}&page=${page}${filtre}`, extra, undefined, tout);
        const results = (data.results || []).map(mapBook);
        total = data.count || total;
        acc.push(...results.slice(skip));
        skip = 0;
        more = !!data.next && results.length > 0;
    }
    return { total: total || off + acc.length, results: acc.slice(0, lim) };
}

// Décode un texte Gutenberg selon son encodage RÉEL (audit N-EXT-10) : une
// partie des classiques (surtout FR) est en ISO-8859-1 — forcer l'UTF-8 y
// corrompt les accentués (é, à, ç, œ…). 1) l'en-tête du fichier déclare
// souvent « Character set encoding: … » ; 2) sinon décodage UTF-8, repli
// Latin-1 si des caractères de remplacement (U+FFFD) apparaissent.
function decodeBook(buf) {
    if (typeof buf === 'string') return buf;   // repli si jamais on reçoit du texte
    const head = buf.slice(0, 4096).toString('latin1');
    const m = head.match(/Character set encoding\s*:\s*([\w-]+)/i);
    const declared = (m && m[1] || '').toLowerCase();
    if (/8859|latin|1252/.test(declared)) return buf.toString('latin1');
    if (/utf-?8|ascii/.test(declared))    return buf.toString('utf8');
    const utf8 = buf.toString('utf8');
    const bad = (utf8.match(/�/g) || []).length;
    return bad > 2 ? buf.toString('latin1') : utf8;
}

/** Le texte du livre, sans l'en-tête ni la licence de Gutenberg. */
function corpsDuLivre(raw) {
    let t = raw.replace(/\r\n/g, '\n');
    const start = t.search(/\*\*\*\s*START OF (THE|THIS) PROJECT GUTENBERG.*?\*\*\*/i);
    if (start !== -1) t = t.slice(t.indexOf('\n', start) + 1);
    const end = t.search(/\*\*\*\s*END OF (THE|THIS) PROJECT GUTENBERG/i);
    if (end !== -1) t = t.slice(0, end);
    return t.trim();
}
// Un fichier de Gutenberg coupe ses lignes vers 70 signes (C48). On les recolle
// quand la coupure vient de la largeur, pas de l'auteur : le mot suivant n'aurait
// pas tenu, ou la phrase continue en minuscule après une ligne déjà longue. Des
// vers s'ouvrent par une majuscule, une adresse s'arrête tôt : ils restent.
const LARGEUR_MIN = 55, LONGUE = 40;
function estReplie(lignes) {
    const large = Math.max(...lignes.map((l) => l.length)), suites = lignes.slice(1);
    if (!suites.length || large < LARGEUR_MIN) return false;
    if (suites.every((l) => /^[^\p{L}\d]*\p{Lu}/u.test(l))) return false;
    const part = (test) => suites.filter((l, i) => test(l, lignes[i])).length / suites.length;
    return part((l, avant) => avant.length + 1 + l.split(' ')[0].length >= large) >= 0.9
        || (part((l, avant) => avant.length >= LONGUE) >= 0.9 && part((l) => /^[^\p{L}\d]*\p{Ll}/u.test(l)) >= 0.6);
}
// L'italique s'écrit _comme ceci_ dans leurs fichiers ; un tiret bas dans un mot reste.
const italique = (html) => html.replace(/(?<![\p{L}\p{N}_])_(?=[^\s_])([^_]{0,400}[^\s_])_(?![\p{L}\p{N}_])/gu, '<em>$1</em>');
function textToHtml(texte) {
    const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return texte.split(/\n\s*\n/).map((p) => {
        const lignes = p.trim().split('\n').map((l) => l.trim());
        return `<p>${italique(esc(lignes.join(estReplie(lignes) ? ' ' : '\n'))).replace(/\n/g, '<br>')}</p>`;
    }).join('\n');
}

// ── Découper un livre en chapitres ──────────────────────────
// Gutenberg donne le livre entier. Ses titres sont de courts paragraphes :
// « CHAPTER IV. The Rabbit… », « Première partie », ou « IV » tout seul.
// Le numéro d'un chapitre est son rang : l'ancien identifiant « :full »
// (tout le livre) reste lisible, pour les lectures déjà commencées.
const ROMAIN = '(?=[IVXLCDM])M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})';
const RANG = `(?:\\d{1,3}|${ROMAIN}|premi(?:er|[èe]re)|first|one|[a-zà-ÿ]+(?:i[èe]me|nde?)|two|three|four|five|six|seven|eight|nine|ten|second|third|fourth|fifth|dernier|derni[èe]re|last)`;
const MOT_PARTIE = '(?:livre|book|partie|part|volume|tome|acte|act|teil|parte|libro)';
const RE_PARTIE = new RegExp(`^(?:${MOT_PARTIE}\\s+(?:the\\s+)?${RANG}|(?:the\\s+)?${RANG}\\s+${MOT_PARTIE})(?![\\p{L}\\d])`, 'iu');
const RE_CHAPITRE = new RegExp(`^(?:chapter|chapitre|chap\\.|letter|lettre|canto|chant|stave|kapitel|cap[ií]tulo|capitolo|scene|sc[èe]ne)\\s+(?:the\\s+)?${RANG}(?![\\p{L}\\d])`, 'iu');
const RE_NOMME = /^(?:prologue|[ée]pilogue|epilogue|preface|pr[ée]face|introduction|avant-propos|conclusion|postface|afterword|foreword|etymology)\.?$/i;
const RE_ROMAIN = new RegExp(`^(${ROMAIN})(?:\\.?$|\\.?\\s*[-–—:]*\\s+(\\S.*)$)`, 'u');
const MIN_CHAPITRE = 200, TRANCHE = 40_000, MAX_CHAPITRE = 150_000;

const valeurRomaine = (s) => [...s].reduce((t, c, i, l) => {
    const V = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
    return t + (V[c] < (V[l[i + 1]] || 0) ? -V[c] : V[c]);
}, 0);
const plate = (s) => s.replace(/[_*=]/g, '').replace(/\s+/g, ' ').trim();
const sansAccents = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Un paragraphe d'une table des matières : des lignes qui sont presque toutes des titres. */
function estListe(b) {
    const lignes = b.split('\n').map((l) => l.trim());
    const bonnes = lignes.filter((l) => RE_CHAPITRE.test(l) || RE_ROMAIN.test(l) || RE_NOMME.test(l)).length;
    return bonnes >= 2 && bonnes * 2 >= lignes.length;
}

/** Les paragraphes qui sont des titres : [{ i, titre, partie }]. */
function reperer(blocs) {
    const titres = [], romains = [];
    blocs.forEach((b, i) => {
        if (b.length > 240 || b.split('\n').length > 4 || estListe(b)) return;
        const titre = plate(b);
        if (RE_PARTIE.test(titre)) titres.push({ i, titre, partie: true });
        else if (RE_CHAPITRE.test(titre) || RE_NOMME.test(titre)) titres.push({ i, titre, partie: false });
        else {
            const m = RE_ROMAIN.exec(titre);
            // « I said… » n'est pas un titre : un numéro suivi d'une phrase n'en est pas un.
            if (m && (!m[2] || (!/[.!?;:,]["'»”]?$/.test(m[2]) && /^["'«“]?[\p{Lu}\d]/u.test(m[2])))) romains.push({ i, titre, partie: false, n: valeurRomaine(m[1]) });
        }
    });
    // Les numéros seuls ne comptent que s'ils se suivent, et si le livre n'écrit pas « Chapitre ».
    if (titres.filter((t) => !t.partie && !RE_NOMME.test(t.titre)).length < 3) {
        const suite = [];
        for (const r of romains) if (r.n === 1 || (suite.length && r.n === suite[suite.length - 1].n + 1)) suite.push(r);
        const bons = suite.filter((r, k) => r.n > 1 || (suite[k + 1] && suite[k + 1].n === 2));
        // Et s'ils portent l'essentiel du livre : un poème en quatre parties n'est pas un sommaire.
        const taille = (de) => blocs.slice(de).reduce((n, b) => n + b.length, 0);
        if (bons.length >= 3 && taille(bons[0].i) * 2 > taille(0)) titres.push(...bons);
    }
    return titres.sort((a, b) => a.i - b.i);
}

/** Des paragraphes en parts d'environ 40 000 signes, sans couper dans une phrase. */
function trancher(blocs, titre) {
    const total = blocs.reduce((n, b) => n + b.length + 2, 0), n = Math.max(1, Math.round(total / TRANCHE));
    const parts = [[]];
    let lu = 0;
    for (const b of blocs) {
        if (parts.length < n && lu >= (total / n) * parts.length) parts.push([]);
        parts[parts.length - 1].push(b);
        lu += b.length + 2;
    }
    if (parts.length === 1) return [{ titre: titre || 'Livre complet', texte: blocs.join('\n\n') }];
    return parts.map((p, k) => ({ titre: `${titre ? titre + ' · partie' : 'Partie'} ${k + 1} sur ${parts.length}`, texte: p.join('\n\n') }));
}

/** Le livre en morceaux : [{ titre, texte }], au moins un. */
function decouper(texte) {
    const blocs = texte.split(/\n[ \t]*\n\s*/).map((b) => b.trim()).filter(Boolean);
    const taille = (a, b) => blocs.slice(a, b).reduce((n, x) => n + (estListe(x) ? 0 : x.length), 0);
    const trouves = reperer(blocs);
    let titres = trouves.map((t, k) => ({ ...t, corps: taille(t.i + 1, k + 1 < trouves.length ? trouves[k + 1].i : blocs.length) }))
        // « Livre premier », puis la liste de ses chapitres : encore la table.
        .filter((t) => !(t.corps < MIN_CHAPITRE && blocs[t.i + 1] && estListe(blocs[t.i + 1])));

    // Une table des matières : trois titres de suite sans texte. Le dernier de
    // la série est parfois suivi d'une préface : il en est s'il revient plus loin.
    const table = new Set();
    for (let k = 0; k < titres.length;) {
        let f = k;
        while (f < titres.length && titres[f].corps < MIN_CHAPITRE) f++;
        const vides = titres.slice(k, f);
        if (vides.filter((t) => !t.partie).length >= 3) {
            vides.forEach((t) => table.add(t));
            const suivant = titres[f], cle = (t) => sansAccents(t.titre);
            if (suivant && titres.slice(f + 1).some((t) => cle(t) === cle(suivant)) && !vides.some((t) => cle(t) === cle(suivant))) table.add(suivant);
            // « Première partie » juste avant le premier chapitre n'est pas dans la table.
            else for (let j = vides.length - 1; j >= 0 && vides[j].partie; j--) table.delete(vides[j]);
        }
        k = f + 1;
    }
    titres = titres.filter((t) => !table.has(t));

    // Un titre sans texte (« Première partie ») se joint au chapitre qui le suit.
    const chapitres = [];
    let partie = '', debut = null;
    titres.forEach((t, k) => {
        const fin = k + 1 < titres.length ? titres[k + 1].i : blocs.length;
        if (debut === null) debut = t.i;
        if (t.partie) partie = t.titre;
        if (taille(t.i + 1, fin) < MIN_CHAPITRE && k + 1 < titres.length) return;
        let titre = t.titre;
        // « CHAPITRE IV », puis son nom dans le paragraphe d'après.
        const nom = blocs[t.i + 1];
        if (nom && t.i + 1 < fin && titre.length < 24 && nom.length <= 160 && !/[.!?,;:»"”]$/.test(nom) && !/^[-–—«"“_]/.test(nom)) titre += ' · ' + plate(nom);
        chapitres.push({ i: debut, titre: (partie && partie !== t.titre ? partie + ' · ' : '') + titre });
        debut = null;
    });

    // Sans titres reconnus, un long livre se coupe entre deux paragraphes.
    if (chapitres.length < 3) return trancher(blocs, '');
    const rendus = chapitres.flatMap((c, k) => {
        const siens = blocs.slice(c.i, k + 1 < chapitres.length ? chapitres[k + 1].i : blocs.length), titre = c.titre.slice(0, 160);
        const texte = siens.join('\n\n');
        return texte.length > MAX_CHAPITRE ? trancher(siens, titre) : [{ titre, texte }];
    });
    const avant = blocs.slice(0, chapitres[0].i).join('\n\n');
    // Page de titre, dédicace, préface : gardées, à part si elles sont longues.
    if (avant.length > 1500) rendus.unshift({ titre: 'Avant le texte', texte: avant });
    else if (avant) rendus[0].texte = avant + '\n\n' + rendus[0].texte;
    return rendus;
}
// ── Fin du découpage ────────────────────────────────────────

// ── La recherche, quand Gutendex se tait (C51) ──────────────
// Le 31 décembre, ses listes répondaient en 0,1 s mais toute recherche nouvelle
// pendait plus de 45 s. gutenberg.org ferme sa recherche aux programmes
// (robots.txt) et publie à la place son catalogue complet, 5,6 Mo. On ne le
// prend qu'à ce moment-là, on le garde un jour, et on le lit au fil de l'eau :
// ouvert, il pèse 21 Mo, trop pour rester dans la mémoire d'un téléphone.
const CATALOGUE = 'https://www.gutenberg.org/cache/epub/feeds/pg_catalog.csv.gz';
const RECHERCHE_MS = 5000, REPIT_MS = 10 * 60_000, JOUR_MS = 86400_000;
let muetJusqua = 0, catalogue = null;
// La plupart des lignes n'ont aucun accent : les normaliser toutes doublait la durée.
const sansSignes = (t) => (/[^\0-\x7f]/.test(t) ? t.normalize('NFD').replace(/\p{M}/gu, '') : t).toLowerCase();
const enMots = (t) => sansSignes(t).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

// Chaque page du téléphone recharge l'extension : sans cette note, chacune
// attendrait de nouveau Gutendex cinq secondes. Sur le PC, la mémoire suffit.
const NOTE = 'inko-gutendex-muet';
function estMuet() {
    try { muetJusqua = Math.max(muetJusqua, Number(globalThis.sessionStorage.getItem(NOTE)) || 0); } catch (e) { /* pas de navigateur */ }
    return Date.now() < muetJusqua && muetJusqua <= Date.now() + REPIT_MS;
}
function noterMuet(jusqua) {
    muetJusqua = jusqua;
    try { globalThis.sessionStorage.setItem(NOTE, String(jusqua)); } catch (e) { /* pas de navigateur */ }
}

function prendreCatalogue() {
    if (catalogue && catalogue.exp > Date.now()) return catalogue.octets;
    const octets = curlGet(CATALOGUE, 60 * 1024 * 1024, true, 60_000);
    const garde = catalogue = { octets, exp: Date.now() + JOUR_MS };
    octets.catch(() => { if (catalogue === garde) catalogue = null; });
    return octets;
}

/**
 * Appelle `surLigne` pour chaque ligne du CSV ; un champ entre guillemets peut en
 * tenir plusieurs. Sur le téléphone, cela tourne dans la page : on rend la main
 * toutes les dix millisecondes, sinon l'écran se fige plusieurs secondes.
 */
async function lireLignes(octets, surLigne) {
    let flux = new Blob([octets]).stream();
    if (octets[0] === 0x1f && octets[1] === 0x8b) flux = flux.pipeThrough(new DecompressionStream('gzip'));
    const lecteur = flux.getReader(), decode = new TextDecoder();
    let reste = '', pause = Date.now();
    for (;;) {
        const { done, value } = await lecteur.read();
        reste += done ? decode.decode() + '\n' : decode.decode(value, { stream: true });
        let debut = 0, guillemet = reste.indexOf('"'), cite = false;
        for (let fin = reste.indexOf('\n'); fin !== -1; fin = reste.indexOf('\n', fin + 1)) {
            for (; guillemet !== -1 && guillemet < fin; guillemet = reste.indexOf('"', guillemet + 1)) cite = !cite;
            if (cite) continue;
            if (fin > debut) surLigne(reste.slice(debut, fin));
            debut = fin + 1;
            if (Date.now() - pause > 10) { await new Promise((r) => setTimeout(r)); pause = Date.now(); }
        }
        reste = reste.slice(debut);
        if (done) return;
    }
}
const enChamps = (ligne) => [...ligne.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map((m) => (m[1] === undefined ? m[2] : m[1].replace(/""/g, '"')).trim());

async function chercherAuCatalogue(q, langue, { limit = PER, offset = 0 }, by) {
    const mots = enMots(q), phrase = mots.join(' '), trouves = [];
    if (!mots.length) return { total: 0, results: [] };
    /** @type {string[]} */
    let col = [];
    let lus = 0;
    await lireLignes(await prendreCatalogue(), (ligne) => {
        if (!col.length) { col = enChamps(ligne.replace(/^\uFEFF/, '')); return; }
        lus++;
        const plate = sansSignes(ligne);
        if (!mots.every((m) => plate.includes(m))) return;
        const champs = enChamps(ligne), v = (nom) => (champs[col.indexOf(nom)] || '').replace(/\s+/g, ' ');
        const langues = v('Language').split(';').map((x) => x.trim()).filter(Boolean);
        if (v('Type') !== 'Text' || (langue && !langues.includes(langue))) return;
        const ou = sansSignes(by === 'subject' ? v('Subjects') + ' ' + v('Bookshelves') : v('Title') + ' ' + v('Authors'));
        if (!mots.every((m) => ou.includes(m))) return;
        const titre = enMots(v('Title')).join(' '), id = v('Text#');
        trouves.push({ rang: titre === phrase ? 0 : titre.startsWith(phrase) ? 1 : 2, id: +id, livre: {
            id, title: v('Title'), languages: langues,
            // « Hugo, Victor, 1802-1885; Autre, Nom [Translator] » : ni dates, ni rôles.
            authors: v('Authors').split(';').map((a) => ({ name: a.replace(/\[[^\]]*\]/g, '').trim().replace(/,\s*[\d?]*( BCE)?\s*-\s*[\d?]*( BCE)?$/, '') })).filter((a) => a.name).slice(0, 4),
            subjects: v('Subjects').split(';').map((x) => x.trim()).filter(Boolean),
            formats: { 'image/jpeg': `https://www.gutenberg.org/cache/epub/${id}/pg${id}.cover.medium.jpg` },
        } });
    });
    if (!lus || !col.includes('Text#')) throw new Error('réponse vide');
    // Le titre exact, ce qui commence pareil, puis le reste ; le plus petit
    // numéro d'abord, souvent l'édition la plus connue.
    trouves.sort((a, b) => a.rang - b.rang || a.id - b.id);
    const de = Math.max(0, +offset || 0);
    return { total: trouves.length, results: trouves.slice(de, de + Math.max(1, +limit || PER)).map((t) => mapBook(t.livre)) };
}

async function chercher(q, langue, opts, by) {
    let refus = null;
    if (!estMuet()) {
        // Un filtre, pas un tri : il ne s'abandonne jamais. Passé comme un tri, le
        // mot cherché disparaissait dès qu'un tri avait échoué une fois.
        try { return await browse(opts, '', `&${by === 'subject' ? 'topic' : 'search'}=${encodeURIComponent(q)}`, RECHERCHE_MS); }
        catch (e) { refus = e; noterMuet(Date.now() + REPIT_MS); }
    }
    try { return await chercherAuCatalogue(q, langue, opts, by); }
    catch (e) { noterMuet(0); throw refus || e; }
}

/** Le titre écrit en tête du fichier : « Title: … », parfois sur deux lignes. */
function titreDuFichier(texte) {
    const m = /^Title:[ \t]*(.+(?:\r?\n[ \t]+\S.*)*)/m.exec(texte.slice(0, 5000));
    return m ? m[1].replace(/\s+/g, ' ').trim() : null;
}

async function chercherTexte(id) {
    const lire = async (url) => {
        try {
            const r = await curlGet(url, 48 * 1024 * 1024, true);   // Buffer brut
            return r && r.length > 500 ? decodeBook(r) : null;
        } catch (e) { return null; }
    };
    // Le texte vient du site lui-même : il s'ouvre donc sans Gutendex (C51).
    for (const fin of ['.txt', '.txt.utf8']) {
        const brut = await lire(`https://www.gutenberg.org/cache/epub/${id}/pg${id}${fin}`);
        if (brut) return brut;
    }
    // Quelques livres rangent leur texte ailleurs : Gutendex sait où.
    const f = (await getJson(`${API}/books/${encodeURIComponent(id)}/`)).formats || {};
    for (const url of [f['text/plain; charset=utf-8'], f['text/plain; charset=us-ascii'], f['text/plain']]) {
        const brut = url && await lire(url);
        if (brut) return brut;
    }
    throw new Error('Texte du livre indisponible');
}

// Le sommaire et chaque chapitre viennent du même fichier : on garde les
// derniers livres ouverts, sans quoi tourner un chapitre le retéléchargerait.
const ouverts = new Map(), LIVRES_GARDES = 3;
function livre(id) {
    if (ouverts.has(id)) return ouverts.get(id);
    const p = chercherTexte(id).then((brut) => {
        const texte = corpsDuLivre(brut);
        return { titre: titreDuFichier(brut), texte, chapitres: decouper(texte) };
    });
    ouverts.set(id, p);
    if (ouverts.size > LIVRES_GARDES) ouverts.delete(ouverts.keys().next().value);
    p.catch(() => { if (ouverts.get(id) === p) ouverts.delete(id); });
    return p;
}

module.exports = {
    id:           'gutenberg-fr',
    name:         'Livres en français',
    lang:         'fr',
    baseUrl:      API,
    nsfw:         false,
    version:      '1.2.0',
    unit:         'chapter',
    type:         'book',
    description:  'Livres du domaine public en français — ~4 000 classiques (Hugo, Zola, Balzac, Dumas, Verne, Flaubert, Maupassant…) via Project Gutenberg. Lecture en texte intégral, 100 % légal et gratuit.',
    capabilities: ['popular', 'latest', 'search', 'manga', 'chapters', 'text', 'files'],
    // Les catégories de Gutenberg sont en anglais ; Inko traduit les plus courantes.
    searchBy:     ['subject'],
    subjectLang:  'en',
    // Audit AMEL-64 : ces livres sont du domaine public — leur fiche et leur
    // sommaire ne changeront JAMAIS. Le defaut global (15 min / 5 min) fait
    // re-interroger l'API pour rien. 24 h, le plafond autorise.
    cacheTtl:     86400,

    async popular(opts = {}) { return browse(opts); },
    async latest(opts = {})  { return browse(opts, '&sort=descending'); },

    async search(/** @type {any} */ { q, by, limit = PER, offset = 0 } = {}) {
        if (!q) return this.popular({ limit, offset });
        return chercher(q, LANG, { limit, offset }, by);
    },

    // Le slash final, ici aussi : `/books/78027` PEND (22 s), `/books/78027/`
    // repond en 0,08 s. Mesure du 9 novembre. Meme cause que pour les
    // listes — la redirection de Gutendex est devenue un piege.
    async getManga(id) {
        const url = `${API}/books/${encodeURIComponent(id)}/`;
        const hit = cache.get(url);
        if (hit && hit.exp > Date.now()) return mapBook(hit.val);
        try {
            const val = await insister(url, FICHE_MS);
            cache.set(url, { val, exp: Date.now() + 300_000 });
            return mapBook(val);
        } catch (e) {
            // Ni l'un ni l'autre : la première erreur est la plus parlante.
            return ficheDuSite(String(id)).catch(() => { throw e; });
        }
    },

    async getFiles(id) {
        if (!/^\d{1,7}$/.test(String(id))) throw new Error('Livre introuvable sur Project Gutenberg');
        const url = `${API}/books/${id}/`, hit = cache.get(url);
        let b = hit && hit.exp > Date.now() ? hit.val : null;
        if (!b) {
            try { b = await insister(url, FICHE_MS); cache.set(url, { val: b, exp: Date.now() + 300_000 }); }
            catch (e) { return fichiersDuSite(id); }
        }
        // `copyright` à true : l'auteur a autorisé Gutenberg à diffuser. Absent : on ne sait pas.
        return fichiers(Object.entries(b.formats || {}), b.copyright === false ? 'domaine-public' : b.copyright === true ? 'libre' : null);
    },

    async getChapters(id) {
        const { chapitres } = await livre(String(id));
        return { total: chapitres.length, results: chapitres.map((c, i) => ({
            id: `${id}:${i + 1}`, chapter: i + 1, volume: null,
            title: c.titre, lang: 'fr', pages: 0, publishedAt: null,
        })) };
    },

    async getPages() {
        throw new Error('« Livres en français » est une source de livres : utiliser getText()');
    },

    async getText(chapterId) {
        const [id, rang = 'full'] = String(chapterId).split(':');
        const l = await livre(id);
        // « :full » : le livre entier, l'identifiant d'avant le découpage. Les
        // lectures commencées et les liens gardés s'ouvrent toujours.
        if (rang === 'full') return { title: l.titre, content: textToHtml(l.texte) };
        const c = /^\d+$/.test(rang) && l.chapitres[Number(rang) - 1];
        if (!c) throw new Error('Chapitre introuvable dans ce livre');
        return { title: c.titre, content: textToHtml(c.texte) };
    },
};
