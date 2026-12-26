// ============================================================
// image.controller.js — Proxy de couvertures (et vignettes)
// ============================================================
// Récupère une image distante côté serveur et la renvoie avec un
// cache agressif. Bénéfices :
//   - vitesse : cache mémoire → les couvertures déjà vues sont instantanées
//   - fiabilité : envoie le bon Referer (contourne l'anti-hotlink)
//   - compatibilité : passe par curl (empreinte TLS navigateur), donc
//     fonctionne même sur les hôtes protégés par Cloudflare (NovelFull…)
// Sécurité : n'accède qu'à des URLs http(s) absolues (pas de SSRF interne).
// ============================================================
const { execFile } = require('child_process');
const net = require('net');
const dns = require('dns').promises;

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
// COV-06 : MangaDex renvoie un UA de navigateur vers son défi anti-robot
// (« if this isn't a browser, don't send a browser UA ») — toutes les
// couvertures MangaDex rendaient 302 puis 502, mesuré 0/8 le 4 décembre. Sa
// règle officielle demande un UA qui IDENTIFIE le client, comme l'extension
// le fait déjà pour l'API : on s'y conforme pour ses hôtes d'images.
const UA_CLIENT = `Inko/${process.env.APP_VERSION || require('../package.json').version} (+https://github.com/Abdoulrazack1/Inko)`;
// Wikimedia a la même règle : 429 pour un faux navigateur, 200 pour un client
// qui se nomme (mesuré le 14 décembre sur les couvertures de Wikisource).
const HOTES_UA_CLIENT = ['mangadex.org', 'mangadex.network', 'wikimedia.org', 'bnf.fr', 'archive.org'];
function uaPour(host) {
    const h = String(host || '').toLowerCase();
    return HOTES_UA_CLIENT.some(d => h === d || h.endsWith('.' + d)) ? UA_CLIENT : UA;
}

const TTL    = 7 * 24 * 3600 * 1000;   // 7 jours
const MAX    = 500;                     // nb max d'entrées en cache
// Audit S6 : borne aussi le POIDS total du cache (le pire cas 500 × 25 Mo
// = ~12 Go de RAM pouvait coucher un Raspberry Pi/NAS en mode hub).
const MAX_BYTES = parseInt(process.env.IMG_CACHE_MB || '150', 10) * 1024 * 1024;
let cacheBytes = 0;
const cache  = new Map();               // url -> { buf, type, expires }
const inflight = new Map();             // url -> Promise

// ══════════════════════ Cache disque (2e niveau) ══════════════════════
//
// Le cache ci-dessus est un `Map` : il MEURT avec le processus.
//
// L'app de bureau relance son serveur à chaque ouverture. Chaque session
// repartait donc à froid, et chaque planche déjà lue hier se retéléchargeait
// aujourd'hui. Le TTL de sept jours ne servait à rien : le cache n'a jamais
// vécu jusque-là.
//
// Ce que la mesure justifie, et elle seule :
//
//     page en cache   :      5 – 25 ms
//     page à froid    :  3 700 – 9 000 ms
//
// Un facteur cent à mille. C'est le seul écart de cette page qui dépasse
// franchement la variance de la source — mesurée à 3× d'un moment à l'autre.
// J'ai renoncé à toucher la concurrence du lecteur pour cette raison : les
// relevés se contredisaient, et changer une constante sur du bruit aurait été
// pire que ne rien faire.
//
// Pas d'index : le nom du fichier porte l'empreinte de l'URL, son extension
// porte le type, et sa date de modification porte l'âge. Un index séparé
// serait un second état à tenir cohérent, et une corruption possible.
const fs   = require('fs');
const fsp  = fs.promises;
const path = require('path');
const os   = require('os');
const crypto = require('crypto');

// ── Combien de telechargements simultanes vers la source ──
//
// La protection n'existait que cote client, sous forme de constantes qui
// supposent chacune etre seule : le lecteur s'autorise trois pages en
// parallele, la file de telechargement une de plus, un second onglet
// recommence le compte a zero. Le hub est le point par lequel tout passe —
// la seule place ou une borne veut dire quelque chose.
//
// Quatre plutot que trois : un lecteur seul (trois pages en vol) ne doit
// jamais attendre a cause de cette borne. Elle ne sert qu'a empecher le
// cumul — plusieurs onglets, ou une file de telechargement qui tourne pendant
// qu'on lit.
//
// Le cache ne passe PAS par ici : une page deja lue ne touche pas la source,
// et la faire attendre un jeton serait punir le cas rapide.
const { creerJetons } = require('../lib/jetons');
const { typeImage, apercu } = require('../lib/type-image');
const serveurs = require('../lib/mes-serveurs');
const AMONT = creerJetons(process.env.IMG_UPSTREAM_MAX || 4);

const DISQUE_MAX_MO = parseInt(process.env.IMG_DISK_CACHE_MB || '512', 10);
const DISQUE_ACTIF  = DISQUE_MAX_MO > 0 && process.env.IMG_DISK_CACHE !== '0';

function dossierCache() {
    const base = process.env.APPDATA || path.join(os.homedir(), '.config');
    return path.join(base, 'Inko', 'cache-img');
}

const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
    'image/gif': 'gif', 'image/avif': 'avif' };
const TYPE = Object.fromEntries(Object.entries(EXT).map(([t, e]) => [e, t]));

const empreinte = (url) => crypto.createHash('sha256').update(url).digest('hex');

/** Le chemin d'une URL en cache, s'il existe — sinon `null`. */
async function surDisque(url) {
    if (!DISQUE_ACTIF) return null;
    const h = empreinte(url);
    for (const ext of Object.keys(TYPE)) {
        const p = path.join(dossierCache(), h + '.' + ext);
        try {
            const st = await fsp.stat(p);
            // Périmé : on le laisse à l'éviction plutôt que de le servir.
            if (Date.now() - st.mtimeMs > TTL) return null;
            return { chemin: p, type: TYPE[ext] };
        } catch (e) { /* absent : on essaie l'extension suivante */ }
    }
    return null;
}

/**
 * Écrit l'image sur disque. Le fichier temporaire puis le renommage sont
 * délibérés : sans eux, une écriture interrompue laisserait une image
 * TRONQUÉE que la lecture suivante servirait comme valide — un défaut
 * silencieux, et le pire genre.
 */
async function poserSurDisque(url, buf, type) {
    if (!DISQUE_ACTIF) return;
    const ext = EXT[type];
    if (!ext) return;                       // type inconnu : on ne devine pas
    const dir = dossierCache();
    const dst = path.join(dir, empreinte(url) + '.' + ext);
    const tmp = dst + '.' + process.pid + '.tmp';
    try {
        await fsp.mkdir(dir, { recursive: true });
        await fsp.writeFile(tmp, buf);
        await fsp.rename(tmp, dst);
    } catch (e) {
        // Disque plein, dossier en lecture seule, hub sur un NAS : le cache
        // disque est un CONFORT. Son échec ne doit jamais empêcher de lire.
        try { await fsp.unlink(tmp); } catch (_) { /* déjà parti */ }
    }
}

/**
 * Ramène le dossier sous son quota, en supprimant les plus anciens d'abord.
 *
 * Lancé au plus une fois par minute, et JAMAIS sur le chemin d'une requête :
 * un balayage de plusieurs milliers de fichiers ne doit pas s'ajouter à
 * l'attente d'une page.
 */
let derniereEviction = 0;
async function evincer() {
    if (!DISQUE_ACTIF) return;
    if (Date.now() - derniereEviction < 60_000) return;
    derniereEviction = Date.now();
    const dir = dossierCache();
    try {
        const noms = await fsp.readdir(dir);
        const fichiers = [];
        let total = 0;
        for (const n of noms) {
            if (n.endsWith('.tmp')) continue;
            try {
                const st = await fsp.stat(path.join(dir, n));
                fichiers.push({ n, taille: st.size, age: st.mtimeMs });
                total += st.size;
            } catch (e) { /* disparu entre-temps */ }
        }
        const quota = DISQUE_MAX_MO * 1024 * 1024;
        if (total <= quota) return;
        fichiers.sort((a, b) => a.age - b.age);          // les plus vieux d'abord
        for (const f of fichiers) {
            if (total <= quota) break;
            try { await fsp.unlink(path.join(dir, f.n)); total -= f.taille; }
            catch (e) { /* déjà supprimé */ }
        }
    } catch (e) { /* dossier absent : rien à évincer */ }
}

// ── Audit S6 : liste blanche de domaines ─────────────────────
// Le proxy n'était restreint par rien : n'importe qui pouvait relayer
// n'importe quelle image publique via l'IP du hub (vol de bande passante,
// relais anonymisant). Domaines autorisés = ceux des extensions installées
// (baseUrl) + les CDN d'images connus des sources + IMG_PROXY_ALLOW (env,
// séparés par des virgules). IMG_PROXY_OPEN=1 désactive la restriction.
const EXTRA_ALLOWED = [
    'mangadex.org', 'mangadex.network',      // couvertures + serveurs MD@Home
    'anilist.co',                            // artwork hero (artwork.controller)
    'royalroadcdn.com',                      // couvertures RoyalRoad
    'gutenberg.org',                         // couvertures Gutenberg
    'wikimedia.org',                         // couvertures et illustrations de Wikisource
    'mangaupdates.com',                      // fiches proposées (FMT-09)
    'openlibrary.org', 'archive.org',        // idem ; Open Library range ses couvertures chez Internet Archive
    'compsci88.com', 'lowee.us',             // CDN WeebCentral
    'wp.com', 'gravatar.com',                // médias WordPress (Chireads & co)
];
function registrableDomain(host) {
    const parts = String(host || '').toLowerCase().split('.').filter(Boolean);
    return parts.length <= 2 ? parts.join('.') : parts.slice(-2).join('.');
}
function allowedDomains() {
    const set = new Set(EXTRA_ALLOWED);
    // SRC-05 : le nouveau domaine d'une source qui a déménagé sert ses images.
    try { for (const h of require('../lib/reseau-sortant').hotesDemenages()) set.add(registrableDomain(h)); } catch (e) { /* sans réglage */ }
    try {
        for (const s of require('../extensions/loader').getAll()) {
            try { set.add(registrableDomain(new URL(s.baseUrl).hostname)); } catch (e) { /* baseUrl absent */ }
            // Audit PERF-08 : le domaine du SITE ne suffit pas. Les pages de
            // scans sont servies par des CDN distincts (sushiscan.fr sert ses
            // planches depuis anime-sama.me), si bien que le lecteur se voyait
            // refuser le proxy — et chargeait donc en direct, exposant l'IP de
            // l'utilisateur au site source à chaque page tournée.
            //
            // Élargir la liste statique à chaque CDN découvert la ferait courir
            // derrière les sources indéfiniment. Une extension DÉCLARE donc les
            // hôtes d'images qu'elle utilise, comme elle déclare déjà ses tris
            // (`sorts`). La restriction reste fermée par défaut : ajouter une
            // source n'ouvre que ce que cette source annonce.
            for (const h of (s.imageHosts || [])) {
                const t = String(h || '').trim().toLowerCase();
                if (t) set.add(t);
            }
        }
    } catch (e) { /* loader pas encore prêt : liste statique seule */ }
    for (const d of (process.env.IMG_PROXY_ALLOW || '').split(',')) {
        const t = d.trim().toLowerCase();
        if (t) set.add(t);
    }
    return set;
}
function hostAllowed(host) {
    if (process.env.IMG_PROXY_OPEN === '1') return true;
    const h = String(host || '').toLowerCase();
    for (const d of allowedDomains()) {
        if (h === d || h.endsWith('.' + d)) return true;
    }
    return false;
}

// L'extension de l'URL ne sert plus qu'a DOCUMENTER ce qu'on attendait :
// le type servi vient des octets (`lib/type-image.js`). Mesure qui l'a
// impose : une URL de couverture invalide rendait 200 + `image/jpeg` pour
// un corps commencant par `<!doctype html>`, et cette page d'erreur
// partait dans le cache disque pour tout le TTL.
function extensionAnnoncee(url) {
    return (url.split('?')[0].match(/\.(\w{3,4})$/) || [])[1]?.toLowerCase() || 'aucune';
}

// Vrai/Faux : cette IP (v4 ou v6) appartient-elle à une plage interne/réservée ?
function ipIsPrivate(ip) {
    if (net.isIPv4(ip)) {
        const [a, b] = ip.split('.').map(Number);
        return a === 0 || a === 10 || a === 127                  // this-host, privé, loopback
            || (a === 169 && b === 254)                          // link-local
            || (a === 172 && b >= 16 && b <= 31)                 // privé
            || (a === 192 && b === 168)                          // privé
            || (a === 100 && b >= 64 && b <= 127)                // CGNAT (RFC 6598)
            || a >= 224;                                         // multicast / réservé
    }
    if (net.isIPv6(ip)) {
        const v = ip.toLowerCase();
        if (v === '::1' || v === '::') return true;              // loopback / non spécifié
        if (v.startsWith('fe80') || v.startsWith('fc') || v.startsWith('fd')) return true; // link-local / ULA

        // IPv4 mappée. Deux écritures désignent la même adresse :
        //
        //     ::ffff:127.0.0.1   la forme pointée, celle qu'on tape
        //     ::ffff:7f00:1      la forme hexadécimale, celle que `new URL`
        //                        écrit APRÈS normalisation
        //
        // Seule la première était reconnue. Or le contrôleur ne voit jamais
        // que la seconde : `new URL('http://[::ffff:127.0.0.1]/')` rend
        // `[::ffff:7f00:1]`. Résultat, `::ffff:a9fe:a9fe` — soit
        // 169.254.169.254, les métadonnées cloud — passait pour une adresse
        // publique. Contournement signalé par zaderlyl avec le test qui le
        // démontre (PR #134).
        //
        // On reconstruit donc l'IPv4 à partir des deux derniers groupes
        // hexadécimaux, et on la soumet au même examen que n'importe quelle
        // IPv4.
        const pointee = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
        if (pointee) return ipIsPrivate(pointee[1]);
        const hexa = v.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
        if (hexa) {
            const haut = parseInt(hexa[1], 16), bas = parseInt(hexa[2], 16);
            return ipIsPrivate([haut >> 8, haut & 255, bas >> 8, bas & 255].join('.'));
        }
        // Tout autre IPv6 qui EMBARQUE de l'IPv4 (NAT64 `64:ff9b::`, formes
        // compressées exotiques) n'est pas déchiffrable ici sans se tromper :
        // on refuse, comme pour un format inconnu. Un proxy d'images n'a
        // aucune raison d'aller chercher une planche derrière un NAT64.
        if (/^(::|64:ff9b::)/.test(v)) return true;
        return false;
    }
    return true; // format inconnu → on refuse par prudence
}

// Anti-SSRF robuste : résout le DNS UNE SEULE FOIS et vérifie TOUTES les IP.
// Renvoie l'IP publique retenue pour la réutiliser côté curl — c'est ce qui
// ferme la fenêtre de DNS rebinding (audit S-3) : sans ça, curl refaisait sa
// propre résolution après notre check, laissant un domaine à TTL court basculer
// vers 169.254.169.254 (métadonnées cloud) entre la vérification et le fetch.
// Retour : { ok, ip } — ip=null pour une IP littérale (curl tape déjà la bonne).
async function resolveSafeHost(host) {
    const bare = host.replace(/^\[|\]$/g, '');                  // retire les crochets IPv6
    if (net.isIP(bare)) return { ok: !ipIsPrivate(bare), ip: null };   // IP littérale : rien à réépingler
    if (/^localhost$/i.test(bare) || bare.endsWith('.localhost')) return { ok: false, ip: null };
    try {
        const addrs = await dns.lookup(bare, { all: true });
        if (!addrs.length || addrs.some(a => ipIsPrivate(a.address))) return { ok: false, ip: null };
        return { ok: true, ip: addrs[0].address };              // 1re IP publique retenue
    } catch {
        return { ok: false, ip: null };                          // résolution impossible → on refuse
    }
}

// SEC-18 — `curl -L` suivait les redirections lui-même : seul le PREMIER hôte
// passait par la liste blanche et la vérification d'adresse (`--resolve` ne
// vaut que pour lui). Un domaine autorisé qui redirige vers 169.254.169.254 ou
// le réseau interne emmenait le proxy où il voulait. Les sauts sont désormais
// suivis ICI, chacun revérifié comme une demande neuve.
const MARQUE = Buffer.from('\n@@INKO-PROXY@@');
const MAX_SAUTS = 4;

// Dernier contrôle, au plus près de l'appel réseau : quel que soit le chemin
// qui a mené ici, curl ne reçoit qu'une adresse RECOMPOSÉE à partir d'un hôte
// autorisé. Identifiants (`user:pass@`) et fragment n'y survivent pas.
function adresseVerifiee(url) {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) throw new Error('adresse refusée : ' + u.protocol);
    const host = u.hostname;
    if (!hostAllowed(host)) throw new Error('adresse refusée : ' + host);
    const tls = u.protocol === 'https:';
    const origin = (tls ? 'https://' : 'http://') + host + (u.port ? ':' + Number(u.port) : '') + '/';
    return { host, port: u.port || (tls ? '443' : '80'), origin, adresse: origin + u.pathname.slice(1) + u.search };
}

async function curlUneFois(url, pinnedIp) {
    const { host, port, origin, adresse } = adresseVerifiee(url);
    // --resolve host:port:ip force curl à taper l'IP vérifiée par Node, tout en
    // gardant le SNI/Host d'origine (donc le certificat TLS reste validé).
    // Deux délais, pas un seul — et c'est la correction.
    //
    // `-m 20` plafonnait le transfert ENTIER à vingt secondes. Mesuré sur la
    // source d'un lecteur réel (scans-hot), une planche de 225 Ko met :
    //
    //     3 700 – 9 000 ms   une par une, selon le moment
    //    17 000 – 25 000 ms  quand plusieurs partent ensemble
    //
    // Le plafond tombait donc EN PLEIN TÉLÉCHARGEMENT d'une image parfaitement
    // valide. Le proxy rendait un échec, le lecteur affichait une page vide, et
    // rien ne disait que c'était un abandon plutôt qu'une image manquante.
    //
    // Un seul délai ne peut pas distinguer « hôte mort » de « hôte lent ». On
    // les sépare : dix secondes pour ÉTABLIR la connexion — au-delà, l'hôte ne
    // répond pas et insister ne sert à rien — puis soixante pour transférer,
    // parce qu'une source lente finit par livrer.
    //
    // La variance mesurée du CDN atteint 3× d'un moment à l'autre : un plafond
    // calé au plus juste redeviendrait trop court à la première mauvaise heure.
    const MAX_TRANSFERT = process.env.IMG_TIMEOUT_S || '60';
    // `--globoff` : sans lui, curl développe « [1-100] » et « {a,b} » dans
    // l'adresse — une seule demande en lançait des centaines.
    const args = ['-s', '--globoff', '--proto', '=http,https', '--compressed',
        '--connect-timeout', '10', '-m', MAX_TRANSFERT, '-A', UA, '-e', origin,
        '-H', 'Accept: image/avif,image/webp,image/*,*/*;q=0.8',
        '-w', MARQUE.toString() + '%{http_code} %{redirect_url}'];
    args[args.indexOf('-A') + 1] = uaPour(host);   // COV-06 : MangaDex veut un UA qui identifie le client
    if (pinnedIp) args.push('--resolve', `${host}:${port}:${pinnedIp}`);
    args.push(adresse);
    return new Promise((resolve, reject) => {
        execFile('curl', args, { encoding: 'buffer', maxBuffer: 10 * 1024 * 1024 + 4096, windowsHide: true }, (err, stdout) => {
            if (err) return reject(err);
            const i = stdout ? stdout.lastIndexOf(MARQUE) : -1;
            if (i < 0) return resolve({ corps: stdout, code: 200, vers: '' });
            const [code, ...reste] = stdout.slice(i + MARQUE.length).toString('utf8').trim().split(' ');
            resolve({ corps: stdout.slice(0, i), code: parseInt(code, 10) || 0, vers: reste.join(' ').trim() });
        });
    });
}

async function telecharger(url, pinnedIp) {
    let courant = url, ip = pinnedIp;
    for (let saut = 0; ; saut++) {
        const r = await curlUneFois(courant, ip);
        if (r.code >= 300 && r.code < 400 && r.vers) {
            if (saut >= MAX_SAUTS) throw new Error('trop de redirections');
            let suivant;
            try { suivant = new URL(r.vers, courant); } catch (e) { throw new Error('redirection illisible'); }
            if (!/^https?:$/.test(suivant.protocol)) throw new Error('redirection refusée : ' + suivant.protocol);
            if (!hostAllowed(suivant.hostname)) throw new Error('redirection refusée : ' + suivant.hostname);
            const sur = await resolveSafeHost(suivant.hostname);
            if (!sur.ok) throw new Error('redirection refusée : adresse interne');
            courant = suivant.href; ip = sur.ip;
            continue;
        }
        return r.corps;
    }
}


function fetchImage(url, prendre) {
    if (inflight.has(url)) return inflight.get(url);
    // Le jeton est pris AVANT de lancer curl, et rendu quoi qu'il arrive.
    // `inflight` dedoublonne deja les URL identiques en amont : ce qui attend
    // ici, ce sont des images reellement differentes.
    let rendreJeton = null;
    const p = AMONT.prendre().then(async (rendre) => {
        rendreJeton = rendre;
        const stdout = await prendre();
        if (!stdout || stdout.length < 64) throw new Error('image vide');
        // `curl -s` sans `-f` rend 0 sur un 404 : c'est le CORPS qui dit si
        // la source a livre une image ou une excuse.
        const type = typeImage(stdout);
        if (!type) {
            throw new Error('reponse non-image (.' + extensionAnnoncee(url)
                + ' annoncee) : ' + apercu(stdout));
        }
        return { buf: stdout, type, expires: Date.now() + TTL };
    }).finally(() => { if (rendreJeton) rendreJeton(); inflight.delete(url); });
    inflight.set(url, p);
    return p;
}

// ── PER-05 : ETag ────────────────────────────────────────────
// `Cache-Control: immutable` suffit tant que le navigateur garde son cache.
// Quand il l'a vidé (quota, nettoyage, nouvel onglet privé), chaque carte de
// la bibliothèque redemandait sa couverture EN ENTIER. Avec une empreinte du
// contenu, la revalidation répond 304, sans corps.
function etiquette(buf) {
    return '"' + crypto.createHash('sha1').update(buf).digest('base64url').slice(0, 27) + '"';
}

/** Envoie une image (ou 304 si le navigateur a déjà ce contenu). */
function envoyerImage(res, buf, type, etat, etag) {
    const e = etag || etiquette(buf);
    res.set('Content-Type', type);
    res.set('Cache-Control', 'public, max-age=604800, immutable');
    res.set('X-Inko-Cache', etat);
    res.set('ETag', e);
    const demande = res.req && res.req.headers && res.req.headers['if-none-match'];
    // Comparaison faible (RFC 9110 § 13.1.2) : un relais peut avoir ajouté `W/`.
    if (demande && (demande.trim() === '*' || demande.split(',').map(x => x.trim().replace(/^W\//, '')).includes(e))) {
        return res.status(304).end();
    }
    res.end(buf);
}

/** Sert l'image depuis la mémoire puis le disque. Rend `true` si servie. */
async function servirDepuisCache(url, res) {
    const hit = cache.get(url);
    if (hit && hit.expires > Date.now()) {
        hit.etag = hit.etag || etiquette(hit.buf);
        envoyerImage(res, hit.buf, hit.type, 'HIT', hit.etag);
        return true;
    }

    // Deuxième niveau : le disque. Il survit au redémarrage, là où le `Map`
    // ci-dessus repart vide à chaque ouverture de l'app.
    const surD = await surDisque(url);
    if (surD) {
        try {
            const buf = await fsp.readFile(surD.chemin);
            // Le cache d'avant ce correctif peut contenir des pages
            // d'erreur ecrites sous une extension d'image. On les refuse
            // ici plutot que d'attendre l'expiration : sinon la couverture
            // reste cassee une semaine apres le retour de la source.
            const reel = typeImage(buf);
            if (!reel) {
                fsp.unlink(surD.chemin).catch(() => {});
                return false;
            }
            // Remonte en mémoire : relire le fichier à chaque page de la même
            // planche serait payer un accès disque pour rien.
            if (buf.length < MAX_BYTES) {
                cache.set(url, { buf, type: reel, expires: Date.now() + TTL });
                cacheBytes += buf.length;
            }
            envoyerImage(res, buf, reel, 'DISK');
            return true;
        } catch (e) { /* fichier disparu ou illisible : on retéléchargera */ }
    }
    return false;
}

// ── Un hote qui refuse tout : on arrete de frapper ──────────
//
// Mesure du 9 novembre, une page de bibliotheque : 48 requetes de
// couverture vers uploads.mangadex.org, 48 echecs. MangaDex a place son
// CDN de couvertures derriere un defi anti-bot — toute requete est
// redirigee vers une page HTML `edge/challenge`, que le controle des
// octets refuse (a juste titre : ce n'est pas une image).
//
// Ce n'est pas reparable de notre cote, et ca ne doit pas l'etre : un
// defi anti-automatisation est une decision du site. Ce qui EST de
// notre ressort, c'est de ne pas le frapper quarante-huit fois pour
// apprendre quarante-huit fois la meme chose. Chaque tentative coute
// 191 ms, un processus curl et un jeton de concurrence — pris a des
// images qui, elles, pourraient arriver.
//
// Donc : apres SEUIL echecs consecutifs sur un hote, on rend l'echec
// sans ouvrir de connexion, pendant REPOS. Le premier succes remet le
// compteur a zero — un hote qui revient est aussitot reessaye.
//
// Le compteur est en memoire et par hote : il disparait au
// redemarrage, et c'est voulu. Ce n'est pas une liste noire, c'est une
// pause.
const ECHECS_SEUIL = parseInt(process.env.IMG_HOTE_SEUIL || '6', 10);
const ECHECS_REPOS = parseInt(process.env.IMG_HOTE_REPOS_MS || '120000', 10);
const hotesEnPanne = new Map();   // hote -> { echecs, jusqua }

function hoteEnPause(host) {
    const e = hotesEnPanne.get(host);
    if (!e || !e.jusqua) return false;
    if (Date.now() >= e.jusqua) { hotesEnPanne.delete(host); return false; }
    return true;
}
function noterEchecHote(host) {
    const e = hotesEnPanne.get(host) || { echecs: 0, jusqua: 0 };
    e.echecs++;
    if (e.echecs >= ECHECS_SEUIL && !e.jusqua) {
        e.jusqua = Date.now() + ECHECS_REPOS;
        console.warn(`[img] ${host} : ${e.echecs} echecs d'affilee — pause de `
            + `${Math.round(ECHECS_REPOS / 1000)} s, les images de cet hote rendront 502 sans appel.`);
    }
    hotesEnPanne.set(host, e);
}
function noterSuccesHote(host) {
    if (hotesEnPanne.has(host)) hotesEnPanne.delete(host);
}

async function proxy(req, res) {
    const url = req.query.u || req.query.url;
    if (!url || !/^https?:\/\//i.test(url)) return res.status(400).end();
    let host;
    try { host = new URL(url).hostname; } catch (e) { return res.status(400).end(); }
    // Audit S6 : domaine hors des sources connues → refus (log une fois par
    // hôte pour permettre d'étendre IMG_PROXY_ALLOW si un CDN légitime manque).
    // SRC-12 : une image d'un serveur de la maison (Komga…). La signature
    // remplace la liste blanche : seul le hub a pu écrire cette adresse.
    const duServeur = serveurs.estImage(url);
    if (duServeur && !serveurs.lireImage(url)) return res.status(403).set('X-Inko-Proxy', 'signature').end();
    if (!duServeur && !hostAllowed(host)) {
        if (!proxy._warned) proxy._warned = new Set();
        if (!proxy._warned.has(host)) {
            proxy._warned.add(host);
            console.warn(`[img] domaine refusé : ${host} — ajouter à IMG_PROXY_ALLOW si légitime`);
        }
        return res.status(403).set('X-Inko-Proxy', 'domain-blocked').end();
    }

    // `cache=seul` : servir depuis le cache, ou dire qu'on ne l'a pas — sans
    // jamais interroger la source. Les téléchargements hors ligne passent en
    // direct par choix (le volume ne transite pas par le hub) ; ils
    // demandent d'abord ici si la planche, déjà lue, est en cache — 46 ms au
    // lieu de 4 à 20 s, et sans exposer l'adresse à la source. Servir un
    // octet déjà en cache n'ouvre aucune connexion : la résolution DNS
    // anti-SSRF ci-dessous n'a pas lieu d'être.
    const seulCache = req.query.cache === 'seul';
    if (seulCache) {
        if (await servirDepuisCache(url, res)) return;
        return res.status(404).set('Cache-Control', 'no-store').set('X-Inko-Cache', 'ABSENT').end();
    }

    // Le cache d'abord : une image deja sur disque n'a pas a souffrir de
    // la pause d'un hote. La pause ne concerne que ce qui demanderait
    // une connexion.
    if (await servirDepuisCache(url, res)) return;

    if (hoteEnPause(host)) {
        return res.status(502)
            .set('Cache-Control', 'no-store')
            .set('X-Inko-Proxy', 'host-paused')
            .end();
    }

    let prendre;
    if (duServeur) {
        // Attendre ici, et non une place prise dans la file commune : les images des autres sources passent.
        if (serveurs.lireImage(url).s.interne) await require('../lib/moteur-mihon').pretBientot();
        prendre = () => serveurs.telechargerImage(url);
    } else {
        const safe = await resolveSafeHost(host);
        if (!safe.ok) return res.status(403).end();
        prendre = () => telecharger(url, safe.ip);
    }

    try {
        const img = await fetchImage(url, prendre);
        // Le disque d'abord : si l'insertion mémoire évince cette image
        // aussitôt (grosse planche, cache plein), elle reste au moins ici.
        poserSurDisque(url, img.buf, img.type).then(evincer).catch(() => {});
        // Insère dans le cache (éviction FIFO, bornée en nombre ET en octets — audit S6)
        while (cache.size && (cache.size >= MAX || cacheBytes + img.buf.length > MAX_BYTES)) {
            const oldest = cache.keys().next().value;
            cacheBytes -= cache.get(oldest).buf.length;
            cache.delete(oldest);
        }
        cache.set(url, img);
        cacheBytes += img.buf.length;
        noterSuccesHote(host);
        mortes.delete(url);
        envoyerImage(res, img.buf, img.type, 'MISS');
    } catch (e) {
        // Une source qui repond par une page d'erreur et une source qui ne
        // repond pas donnent le meme 502 au navigateur, et c'est voulu : le
        // lecteur n'a qu'une chose a savoir. Mais c'est deux pannes
        // differentes a reparer, alors on le dit ici — une fois par hote,
        // comme pour un domaine refuse, pour ne pas noyer le journal.
        if (/non-image/.test(e && e.message)) {
            if (!proxy._nonImage) proxy._nonImage = new Set();
            if (!proxy._nonImage.has(host)) {
                proxy._nonImage.add(host);
                const ligne = `[img] ${host} a repondu autre chose qu'une image : ${e.message}`;
                console.warn(ligne.replace(/\n|\r/g, ''));
            }
        }
        // Audit B-8 : on renvoyait un GIF 1×1 « valide » → le onerror des <img>
        // ne se déclenchait jamais, donc pas de placeholder thématique côté
        // front, juste une case vide indistincte d'une vraie image manquante.
        // On renvoie désormais un vrai échec sans corps image : le onerror des
        // cartes (this.src = placeholderCover) prend le relais proprement.
        // SRC-13 : un moteur qui démarre n'est pas un hôte en panne.
        if (e.status !== 503) { noterEchecHote(host); noterMorte(url); }
        res.status(502)
           .set('Cache-Control', 'no-store')
           .set('X-Inko-Proxy', 'source-error')
           .end();
    }
}

// COV-03 : les adresses de couverture qui viennent d'échouer, pour que la
// passe de fond (lib/reparation-couvertures.js) aille d'abord à elles. Bornée :
// 2 000 adresses, oubliées après 24 h ou dès qu'elles répondent de nouveau.
const MORTES_MAX = 2000, MORTES_TTL = 24 * 3600 * 1000;
const mortes = new Map();   // url -> horodatage
function noterMorte(url) {
    mortes.delete(url);
    mortes.set(url, Date.now());
    if (mortes.size > MORTES_MAX) mortes.delete(mortes.keys().next().value);
}
function adressesMortes() {
    const limite = Date.now() - MORTES_TTL;
    for (const [u, t] of mortes) if (t < limite) mortes.delete(u);
    return [...mortes.keys()];
}

/**
 * Cette adresse donne-t-elle VRAIMENT une image ? Mêmes gardes que le proxy
 * (hôtes autorisés, anti-SSRF, disjoncteur, contrôle des octets), et ce qui est
 * téléchargé rejoint le cache : la vérification ne coûte pas un second appel.
 * Sert à la réparation des couvertures (`lib/reparation-couvertures.js`).
 */
async function verifierImage(url) {
    if (!url || !/^https?:\/\//i.test(url)) return false;
    let host;
    try { host = new URL(url).hostname; } catch (e) { return false; }
    const duServeur = serveurs.estImage(url);
    if (duServeur ? !serveurs.lireImage(url) : !hostAllowed(host)) return false;
    if (await surDisque(url)) return true;
    if (cache.has(url)) return true;
    if (hoteEnPause(host)) return false;
    let prendre = () => serveurs.telechargerImage(url);
    if (!duServeur) {
        const safe = await resolveSafeHost(host);
        if (!safe.ok) return false;
        prendre = () => telecharger(url, safe.ip);
    }
    try {
        const img = await fetchImage(url, prendre);
        poserSurDisque(url, img.buf, img.type).then(evincer).catch(() => {});
        noterSuccesHote(host);
        mortes.delete(url);
        return true;
    } catch (e) {
        if (e.status !== 503) noterEchecHote(host);
        return false;
    }
}

/**
 * Les octets d'une image, pour ce que le hub fabrique lui-même : le CBZ et
 * l'EPUB envoyés à une liseuse (INT-01). L'image passe par la même porte que
 * pour le lecteur (hôtes permis, cache, pause, contrôle des octets).
 * @returns {Promise<{ buf: Buffer, type: string } | null>}
 */
async function obtenir(url) {
    let statut = 200, type = null, buf = null;
    const recu = {
        req: { headers: {} },
        status(n) { statut = n; return this; },
        set(nom, valeur) { if (nom === 'Content-Type') type = valeur; return this; },
        end(octets) { buf = octets || null; return this; },
    };
    await proxy({ query: { u: url } }, recu);
    return statut === 200 && buf ? { buf, type } : null;
}

module.exports = { proxy, obtenir, verifierImage, adressesMortes, _uaPour: uaPour, _internes: { ipIsPrivate, envoyerImage, etiquette, hostAllowed } };
