#!/usr/bin/env node
/* global WebSocket */
// ============================================================
// mesure-webview.js — la fluidité sur le WebView d'Android 8 (PER-12, MOB-06)
// ------------------------------------------------------------
//   node scripts/mobile/mesure-webview.js --port 9333 [--budget] [--passages 5]
//
// L'app déclare Android 8, dont le WebView d'origine date de 2017. Ni
// Lighthouse ni Playwright ne savent lui parler, et il ignore l'entrée
// « largest-contentful-paint ». On pilote donc son protocole de débogage à la
// main, et l'on relève deux grandeurs que tous les WebView savent donner :
//
//   contenu  ms entre la navigation et l'affichage du contenu attendu ;
//   blocage  somme, au-delà de 50 ms, des intervalles pendant lesquels le fil
//            principal n'a rien pu faire d'autre (l'équivalent du TBT).
//
// La bibliothèque est mesurée avec 400 séries. Le lecteur l'est SANS chapitre :
// en autonome, les planches viennent d'un site tiers, dont le débit n'a rien
// à voir avec l'application.
//
// Un émulateur en rendu logiciel sur une machine partagée varie d'un facteur 4
// d'un lancement à l'autre, sans que rien n'ait changé. On retient donc le
// MEILLEUR de cinq passages : le bruit ralentit, il n'accélère jamais. Les
// budgets arrêtent une régression franche ; ils ne disent pas ce que ressent un
// lecteur. Repère : 1 932 ms de blocage en bibliothèque avant que motion.js
// cesse de relire le style de chaque carte, 574 et 701 ms après.
// ============================================================
'use strict';

const PAGES = [
    { page: 'bibliotheque.html', attendu: '.lib2-card[data-manga-id]', budget: { contenu: 4000, blocage: 1200 } },
    { page: 'chapitre.html', attendu: '#readerPagesArea > *', budget: { contenu: 4000, blocage: 600 } },
];
const SERIES = 400;
const OBSERVER_MS = 6000;

/** S'exécute dans la page, avant tout autre script. Syntaxe de 2017 : ce WebView ne lit pas `?.`. */
function sonde(attendu) {
    const m = window.__mesure = { contenu: null, blocage: 0, pire: 0 };
    let dernier = performance.now();
    (function battre() {
        const t = performance.now(), trou = t - dernier;
        if (trou > 50) { m.blocage += trou - 50; if (trou > m.pire) m.pire = trou; }
        dernier = t;
        setTimeout(battre, 0);
    })();
    (function guetter() {
        const el = document.querySelector(attendu);
        if (el && el.getBoundingClientRect().height > 0) { m.contenu = performance.now(); return; }
        requestAnimationFrame(guetter);
    })();
}

/** Une bibliothèque de téléphone autonome, comme `moi-local.js` l'enregistre. */
function semer(n) {
    const favorites = [];
    for (let i = 0; i < n; i++) favorites.push({ mangaId: 'mesure-' + i, title: 'Série ' + i, cover: location.origin + '/assets/img/icon-192.png', source: 'mangadex', category: 'reading', addedAt: new Date(1.7e12 + i * 1e6).toISOString() });
    localStorage.setItem('inko_moi_local', JSON.stringify({ version: 1, favorites }));
    localStorage.setItem('inko_autonome_vu', '1');
    return favorites.length;
}

/** Les dépassements, en clair ; vide si tout tient. */
function depassements(releves) {
    const out = [];
    for (const { page, budget } of PAGES) {
        const r = releves[page];
        if (!r || r.contenu === null) { out.push(`${page} : le contenu attendu n'est jamais apparu`); continue; }
        for (const k of ['contenu', 'blocage']) if (r[k] > budget[k]) out.push(`${page} : ${k} ${Math.round(r[k])} ms (budget ${budget[k]})`);
    }
    return out;
}

/**
 * Un essai se termine par `process.exit`. Si Node s'arrête faute d'avoir encore
 * quelque chose à attendre, c'est qu'une réponse n'est jamais venue : sans ceci,
 * l'essai finissait au milieu, sans un mot, avec le code 0.
 */
function refuserLArretMuet() {
    process.once('beforeExit', () => {
        console.error('::error::l’essai s’est arrêté avant la fin : une réponse de l’émulateur n’est jamais venue');
        process.exit(1);
    });
}

/**
 * Chaque attente a un délai qui RETIENT Node. Un émulateur figé ne ferme pas ses
 * connexions : sans délai, ou avec un délai que Node peut oublier (`unref`),
 * l'essai finissait au milieu au lieu de dire quoi n'a pas répondu et de réessayer.
 */
async function connecter(port, { connexion = 10000, reponse = 30000 } = {}) {
    const cibles = await (await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(connexion) })).json();
    const cible = cibles.find(c => c.type === 'page' && /^https?:/.test(c.url)) || cibles.find(c => c.type === 'page');
    if (!cible) throw new Error('aucune page à déboguer : ' + JSON.stringify(cibles));
    const ws = new WebSocket(cible.webSocketDebuggerUrl);
    // Fermée avant d'être ouverte, une connexion ne dit pas toujours d'erreur.
    await new Promise((ok, ko) => {
        const delai = setTimeout(() => { ko(new Error('connexion refusée par le WebView : sans réponse')); ws.close(); }, connexion);
        ws.onopen = () => { clearTimeout(delai); ok(null); };
        ws.onerror = ws.onclose = () => { clearTimeout(delai); ko(new Error('connexion refusée par le WebView')); };
    });
    let n = 0; const attente = new Map();
    ws.onmessage = (e) => { const m = JSON.parse(e.data); const a = attente.get(m.id); if (a) { attente.delete(m.id); clearTimeout(a.delai); if (m.error) a.ko(new Error(m.error.message)); else a.ok(m.result); } };
    // L'émulateur décroche parfois. Sans ça, plus rien ne retenait Node : l'essai
    // s'arrêtait au milieu, sans un mot, et passait pour réussi.
    ws.onclose = () => { for (const a of attente.values()) { clearTimeout(a.delai); a.ko(new Error('le WebView a coupé la connexion')); } attente.clear(); };
    const appeler = (method, params = {}) => new Promise((ok, ko) => {
        if (ws.readyState !== WebSocket.OPEN) { ko(new Error('le WebView a coupé la connexion')); return; }
        const id = ++n;
        const delai = setTimeout(() => { if (attente.delete(id)) ko(new Error(method + ' : sans réponse')); }, reponse);
        attente.set(id, { ok, ko, delai });
        ws.send(JSON.stringify({ id, method, params }));
    });
    const evaluer = async (f, ...args) => {
        const r = await appeler('Runtime.evaluate', { expression: `(${f})(${args.map(a => JSON.stringify(a)).join(',')})`, returnByValue: true });
        if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300));
        return r.result.value;
    };
    return { appeler, evaluer, url: cible.url, fermer: () => ws.close() };
}

/** 75 : le lien avec l'émulateur est tombé, l'application n'y est peut-être pour rien (emulateur-demarrage.sh renoue). */
const codeDEchec = (e) => (/coupé la connexion|fetch failed|connexion refusée|Command failed: adb/.test(e.message) ? 75 : 1);

/** Le nom de cette commande a changé après Chrome 60. */
async function avantChaquePage(c, source) {
    try { const r = await c.appeler('Page.addScriptToEvaluateOnNewDocument', { source }); return () => c.appeler('Page.removeScriptToEvaluateOnNewDocument', r); }
    catch (e) { const r = await c.appeler('Page.addScriptToEvaluateOnLoad', { scriptSource: source }); return () => c.appeler('Page.removeScriptToEvaluateOnLoad', r); }
}

async function mesurer(port, passages) {
    const c = await connecter(port);
    const releves = {};
    try {
        await c.appeler('Page.enable');
        const origine = new URL(c.url).origin;
        console.log('WebView :', await c.evaluer(() => navigator.userAgent));
        console.log('séries semées :', await c.evaluer(semer, SERIES));
        for (const { page, attendu } of PAGES) {
            const oter = await avantChaquePage(c, `(${sonde})(${JSON.stringify(attendu)})`);
            const tours = [];
            for (let i = 0; i < passages; i++) {
                await c.appeler('Page.navigate', { url: `${origine}/${page}` });
                await new Promise(r => setTimeout(r, OBSERVER_MS));
                const m = await c.evaluer(() => window.__mesure && Object.assign({ page: location.pathname }, window.__mesure));
                if (!m) throw new Error(`${page} : la sonde n'a pas été injectée`);
                tours.push(m);
                console.log(`  ${page} #${i + 1} : contenu ${m.contenu === null ? '—' : Math.round(m.contenu)} ms, blocage ${Math.round(m.blocage)} ms, pire trou ${Math.round(m.pire)} ms${m.page === '/' + page ? '' : ' (arrivé sur ' + m.page + ')'}`);
            }
            await oter();
            const vus = tours.map(t => t.contenu).filter(x => x !== null);
            releves[page] = { contenu: vus.length === tours.length ? Math.min(...vus) : null, blocage: Math.min(...tours.map(t => t.blocage)) };
        }
    } finally { c.fermer(); }
    return releves;
}

if (require.main === module) {
    refuserLArretMuet();
    const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? Number(process.argv[i + 1]) : d; };
    mesurer(arg('port', 9333), arg('passages', 5)).then((releves) => {
        const d = depassements(releves);
        console.log(JSON.stringify(releves));
        for (const l of d) console.log(`::${process.argv.includes('--budget') ? 'error' : 'warning'}::${l}`);
        if (!d.length) console.log('✔ budgets tenus');
        process.exit(d.length && process.argv.includes('--budget') ? 1 : 0);
    }).catch((e) => { console.error((codeDEchec(e) === 75 ? '' : '::error::') + 'Mesure impossible : ' + e.message); process.exit(codeDEchec(e)); });
}

module.exports = { mesurer, depassements, connecter, refuserLArretMuet, codeDEchec, PAGES };
