// ============================================================
// scripts-ci/extensions/contrats/harnais.js — rejouer une source hors ligne (EXT-10)
// ------------------------------------------------------------
// `sources-health.yml` interroge les sites EN DIRECT : une panne n'y apparaît
// qu'une fois le site changé, et un site en maintenance déclenche une alerte
// alors que le code n'a rien. Ce harnais sépare les deux :
//
//   · `enregistrer.js <id>` joue un scénario fixe contre le vrai site
//     (populaires → fiche → chapitres → pages ou texte → recherche) et fige
//     chaque réponse dans test/fixtures/extensions/<id>.json.gz ;
//   · le test de contrat rejoue le même scénario SUR CES RÉPONSES, sans réseau.
//
// Fixture verte et CI en direct rouge : la panne est côté SITE. Fixture rouge :
// c'est le CODE qui ne lit plus ce qu'il lisait.
//
// Les extensions parlent au réseau de deux façons, interceptées toutes deux
// AVANT qu'elles soient chargées : l'adaptateur par défaut d'axios (que
// `axios.create` recopie), et `child_process.execFile('curl', …)`.
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const RACINE = path.join(__dirname, '..', '..', '..');
const DOSSIER_FIXTURES = path.join(RACINE, 'test', 'fixtures', 'extensions');
const DOSSIER_EXT = path.join(RACINE, 'extensions-community');

// Les extensions font require('axios') / require('cheerio') : ces modules
// vivent dans server/node_modules. Même astuce que check-sources.js — et c'est
// ce qui garantit qu'on intercepte LE MÊME axios que l'extension.
const MODULES = path.join(RACINE, 'server', 'node_modules');
if (!String(process.env.NODE_PATH || '').split(path.delimiter).includes(MODULES)) {
    process.env.NODE_PATH = (process.env.NODE_PATH ? process.env.NODE_PATH + path.delimiter : '') + MODULES;
    require('module').Module._initPaths();
}

const cheminFixture = (id) => path.join(DOSSIER_FIXTURES, id + '.json.gz');
const lireFixture = (id) => JSON.parse(zlib.gunzipSync(fs.readFileSync(cheminFixture(id))).toString('utf8'));
function ecrireFixture(id, contenu) {
    fs.mkdirSync(DOSSIER_FIXTURES, { recursive: true });
    fs.writeFileSync(cheminFixture(id), zlib.gzipSync(Buffer.from(JSON.stringify(contenu)), { level: 9 }));
}

const cle = (methode, url, corps) => `${String(methode || 'GET').toUpperCase()} ${url}${corps ? ' ' + (typeof corps === 'string' ? corps : JSON.stringify(corps)) : ''}`;

/**
 * Installe l'interception. `mode` : 'enregistrer' (vrai réseau, réponses
 * gardées dans `requetes`) ou 'rejouer' (réponses servies depuis `requetes` ;
 * une requête absente est une ERREUR, nommée).
 * `fichiersTemp` : fichiers de cache qu'une extension avait écrits dans son
 * dossier temporaire à l'enregistrement, reposés avant le rejeu (un cache à
 * échéance est reposé frais).
 * @returns {{ requetes: Object, manquantes: string[], consommees: Set<string>, lireFichiersTemp: Function, desinstaller: Function }}
 */
function installer(mode, requetes = {}, { fichiersTemp = {} } = {}) {
    const axios = require('axios');
    const cp = require('child_process');
    const manquantes = [];
    const adaptateurReel = axios.getAdapter(axios.defaults.adapter);
    const execFileReel = cp.execFile;
    const adaptateurAvant = axios.defaults.adapter;
    // Un dossier temporaire NEUF : SushiScan y garde son index des titres
    // adultes, et un index laissé par une session précédente changerait les
    // requêtes faites (constaté : rejeu vert ici, rouge sur une CI vierge).
    const tmpAvant = { TMPDIR: process.env.TMPDIR, TEMP: process.env.TEMP, TMP: process.env.TMP };
    const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'inko-contrat-'));
    process.env.TMPDIR = process.env.TEMP = process.env.TMP = tmp;
    if (mode === 'rejouer') {
        for (const [nom, contenu] of Object.entries(fichiersTemp)) {
            let c = contenu;
            try { const j = JSON.parse(c); if (typeof j.expires === 'number') { j.expires = Date.now() + 3600 * 1000; c = JSON.stringify(j); } } catch (e) { /* pas du JSON */ }
            fs.writeFileSync(path.join(tmp, path.basename(nom)), c);
        }
    }
    const consommees = new Set();

    axios.defaults.adapter = async (config) => {
        const url = axios.getUri(config);
        const k = cle(config.method, url, config.data);
        if (mode === 'enregistrer') {
            const r = await adaptateurReel(config);
            if (typeof r.data === 'string') {
                requetes[k] = { statut: r.status, type: String((r.headers && r.headers['content-type']) || ''), corps: r.data };
            }
            return r;
        }
        const e = requetes[k];
        if (!e) {
            manquantes.push(k);
            const err = new Error('requête non enregistrée : ' + k);
            err.code = 'ECONNREFUSED';
            throw err;
        }
        consommees.add(k);
        return { data: e.corps, status: e.statut, statusText: 'OK', headers: { 'content-type': e.type }, config, request: {} };
    };

    cp.execFile = function (cmd, args, opts, cb) {
        if (typeof opts === 'function') { cb = opts; opts = {}; }
        if (cmd !== 'curl') return execFileReel.call(cp, cmd, args, opts, cb);
        const url = [...(args || [])].reverse().find(a => /^https?:\/\//.test(String(a)));
        const k = cle('CURL', url);
        const enTampon = opts && opts.encoding === 'buffer';
        if (mode === 'enregistrer') {
            return execFileReel.call(cp, cmd, args, { ...opts, encoding: 'buffer' }, (err, stdout, stderr) => {
                if (!err && stdout) requetes[k] = { statut: 200, type: 'curl', corps: stdout.toString('utf8') };
                cb(err, enTampon ? stdout : (stdout ? stdout.toString('utf8') : stdout), stderr);
            });
        }
        const e = requetes[k];
        setImmediate(() => {
            if (!e) { manquantes.push(k); return cb(new Error('requête non enregistrée : ' + k), '', ''); }
            consommees.add(k);
            cb(null, enTampon ? Buffer.from(e.corps, 'utf8') : e.corps, '');
        });
        return { kill() {}, on() { return this; } };
    };

    return {
        requetes, manquantes, consommees,
        lireFichiersTemp() {
            const out = {};
            for (const n of fs.readdirSync(tmp)) {
                const f = path.join(tmp, n);
                let contenu;
                try { contenu = fs.readFileSync(f, 'utf8'); } catch (e) { continue; }   // un dossier, ou effacé entre-temps
                if (contenu.length < 2 * 1024 * 1024) out[n] = contenu;
            }
            return out;
        },
        desinstaller() {
            axios.defaults.adapter = adaptateurAvant; cp.execFile = execFileReel;
            for (const [k, v] of Object.entries(tmpAvant)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
            try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* fichier encore tenu : sans importance */ }
        },
    };
}

/** Charge une extension APRÈS l'interception (elles capturent execFile au chargement). */
function charger(id) {
    const f = path.join(DOSSIER_EXT, id, 'index.js');
    delete require.cache[require.resolve(f)];
    return require(f);
}

const liste = (r) => (Array.isArray(r) ? r : (r && (r.results || r.chapters || r.pages)) || []);

/**
 * Le scénario, identique à l'enregistrement et au rejeu. Il rend un RÉSUMÉ
 * comparable : comptes et premiers identifiants, pas les objets entiers.
 */
async function scenario(src) {
    const caps = src.capabilities || [];
    const resume = {};
    const pop = await src.popular({ limit: 5 });
    const oeuvres = liste(pop);
    resume.populaires = { n: oeuvres.length, premiers: oeuvres.slice(0, 3).map(o => [o.id, o.title]) };
    if (!oeuvres.length) return resume;

    // La première œuvre qui A des chapitres (3 essais) : une œuvre licenciée
    // n'en a aucun sur MangaDex, et le contrat des pages resterait non vérifié.
    let oeuvre, chapitres = [];
    for (const o of oeuvres.slice(0, 3)) {
        oeuvre = o;
        chapitres = liste(await src.getChapters(o.id));
        if (chapitres.length) break;
    }
    const fiche = await src.getManga(oeuvre.id);
    resume.fiche = { id: oeuvre.id, titre: fiche && fiche.title, aCouverture: !!(fiche && fiche.cover), aDescription: !!(fiche && fiche.description) };

    resume.chapitres = { n: chapitres.length, premiers: chapitres.slice(0, 3).map(c => [c.id, c.chapter ?? c.number ?? null]) };
    const chapitre = chapitres[0];
    if (chapitre && caps.includes('pages')) {
        const pages = liste(await src.getPages(chapitre.id));
        resume.pages = { n: pages.length, premiere: typeof pages[0] === 'string' ? pages[0] : (pages[0] && (pages[0].url || pages[0].src)) || null };
    }
    if (chapitre && caps.includes('text')) {
        const t = await src.getText(chapitre.id);
        const texte = String((t && (t.content || t.html || t.text)) || '');
        resume.texte = { titre: t && t.title, longueur: texte.length };
    }
    if (caps.includes('search')) {
        const mots = String(oeuvre.title || '').split(/\s+/).filter(Boolean).slice(0, 2).join(' ');
        const r = liste(await src.search({ q: mots, limit: 5 }));
        resume.recherche = { q: mots, n: r.length, trouveLaPremiere: r.some(o => o.id === oeuvre.id) };
    }
    return resume;
}

module.exports = { installer, charger, scenario, lireFixture, ecrireFixture, cheminFixture, DOSSIER_EXT };
