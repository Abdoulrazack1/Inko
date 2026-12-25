#!/usr/bin/env node
// ============================================================
// essai-mihon-app.js — les extensions Mihon dans l'app, sans PC (SRC-13)
// ------------------------------------------------------------
//   DEPOT_MIHON=… EXTENSION_MIHON=… RECHERCHE=… node scripts/mobile/essai-mihon-app.js [dossier]
//   (émulateur démarré, APK de debug) ; [dossier] : où vont les captures.
//
// Le même parcours qu'une personne, par la page Sources : ajouter un dépôt,
// installer une extension, l'ouvrir dans le catalogue, chercher, lire. Puis
// l'app est tuée et rouverte : le chapitre doit se rouvrir, et se télécharger.
// ============================================================
'use strict';

const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { PAQUET, adb, essayer, dormir, jusqua, ouvrir, capturerDans } = require('./emulateur-gestes');

const { DEPOT_MIHON: DEPOT, EXTENSION_MIHON: EXTENSION, RECHERCHE } = process.env;
// L'app d'avant la mise à jour : on l'ouvre, son service worker s'installe, et c'est tout.
const ANCIENNE = process.argv[2] === '--ancienne';
const DOSSIER = (!ANCIENNE && process.argv[2]) || fs.mkdtempSync(path.join(os.tmpdir(), 'inko-mihon-'));
const capturer = capturerDans(DOSSIER);

// ── Dans la page. Syntaxe de 2017. ──────────────────────────
function pret() { return !!(window.API && window.API.sources && window.INKO_MIHON); }
function preparer() {
    ['inko_autonome_vu', 'mh_eula_v2', 'inko_tour_done', 'inko_consent'].forEach((k) => localStorage.setItem(k, '1'));
    return true;
}
function toucher(selecteur) {
    const b = Array.from(document.querySelectorAll(selecteur)).find((e) => !e.disabled && e.getBoundingClientRect().height > 0);
    if (!b) return false;
    b.scrollIntoView({ block: 'center' }); b.click();
    return true;
}
function texteDe(s) { const e = document.querySelector(s); return e ? e.innerText.replace(/\s+/g, ' ').trim() : null; }
function ajouterDepot(url) {
    const f = document.querySelector('.mihon-depots form');
    if (!f) return false;
    f.querySelector('input').value = url;
    f.querySelector('button').click();
    return true;
}
function existe(s) { return !!document.querySelector(s); }
function filtrer(nom) {
    const i = document.querySelector('.mihon-filtres input');
    i.value = nom; i.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
}
/** Parmi les séries trouvées, la première dont un chapitre a des pages. */
function trouverChapitre(recherche) {
    window.__m = null;
    (async () => {
        const s = (await window.API.sources.list()).filter((x) => x.id.indexOf('tel-') === 0);
        const src = s.find((x) => x.lang === 'en') || s[0];
        window.API.sources.current = src.id;
        const r = await window.API.mangas.search({ q: recherche, limit: 12 });
        for (const serie of r.results.slice(0, 10)) {
            const ch = (await window.API.mangas.chapters(serie.id)).results;
            for (const c of ch.slice().reverse().slice(0, 4)) {
                const p = await window.API.mangas.pages(c.id).catch(() => null);
                if (p && p.pages.length) return { source: src.id, sources: s.length, serie: serie.id, titre: serie.title, chapitre: c.id, chapitres: ch.length, pages: p.pages.length };
            }
        }
        throw new Error('aucun chapitre lisible');
    })().then((x) => { window.__m = x; }, (e) => { window.__m = { erreur: e.message }; });
    return true;
}
function imagesVues(partie) {
    return Array.from(document.images).filter((i) => i.currentSrc.indexOf('/_inko_mihon_/' + partie) > 0 && i.complete && i.naturalWidth > 100).length;
}
function telecharger(m) {
    return window.DlFile.ajouter([{ chapterId: m.chapitre, mangaId: m.serie, chapterNum: 1, mangaTitle: m.titre, source: m.source }]);
}
function telecharges(id) {
    window.Downloads.list().then((l) => { const c = l.find((x) => x.chapterId === id); window.__t = c ? { pages: c.count, absentes: c.failed } : null; });
    return window.__t || null;
}

/** Des images lentes, puis un fichier de l'app : le délai de ce fichier. */
function sousImagesLentes(source, base, combien) {
    window.__v = null;
    const cles = Array.from({ length: combien }, (_, i) => btoa(`${base}/${combien}-${i}.png`).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''));
    const images = cles.map((k) => Object.assign(new Image(), { src: `/_inko_mihon_/couverture/${source}/${k}` }));
    setTimeout(() => {
        const debut = performance.now();
        fetch('/assets/js/aide.js?essai=' + Date.now()).then((r) => r.text()).then(() => { window.__v = { fichier: Math.round(performance.now() - debut) }; });
    }, 500);
    window.__lentes = images;
    return true;
}
function lentesArrivees() { return window.__v && window.__lentes.every((i) => i.complete && i.naturalWidth === 1) ? window.__v : null; }

/** Le worker qui tient la page est-il celui d'avant (`ancien`), ou le nouveau, seul ? */
function workerEnPlace(ancien) {
    const sw = navigator.serviceWorker;
    Promise.all([sw.getRegistration(), caches.keys()]).then(([r, k]) => {
        const avant = k.some((n) => n.indexOf('-ancien-') > 0);
        window.__p = !!(sw.controller && r && r.active && r.active.state === 'activated' && !r.installing && avant === ancien);
    });
    return !!window.__p;
}

/** Les couvertures du catalogue, et si le service worker est là pour les garder. */
function couvertures() {
    const visibles = Array.from(document.images).filter((i) => i.currentSrc.indexOf('/_inko_mihon_/couverture') > 0 && i.getBoundingClientRect().top < innerHeight && i.getBoundingClientRect().height > 0);
    if (!window.__w) {
        window.__w = {};
        const sw = navigator.serviceWorker;
        if (sw) sw.getRegistration().then((r) => { window.__w = { pilote: !!sw.controller, installe: !!(r && r.installing), actif: r && r.active ? r.active.state : null }; });
        caches.keys().then((k) => Promise.all(k.map((n) => caches.open(n).then((c) => c.keys()).then((l) => n.split('-').pop() + ':' + l.length)))).then((l) => { window.__k = l.join(' '); });
    }
    return { depuis: Math.round(performance.now()), attendues: visibles.length, vues: visibles.filter((i) => i.complete && i.naturalWidth > 100).length, worker: window.__w, caches: window.__k };
}

/** Ce que la page montrait quand l'essai s'est arrêté. */
function etat() {
    return {
        page: location.pathname, navigateur: navigator.userAgent.replace(/.*(Chrome\/\d+).*/, '$1'), erreurs: window.__e || [], worker: !!(navigator.serviceWorker && navigator.serviceWorker.controller),
        texte: (document.querySelector('main') || document.body).innerText.replace(/\s+/g, ' ').slice(0, 300),
        images: Array.from(document.images).filter((i) => /_inko_mihon_/.test(i.src + i.currentSrc)).slice(0, 6).map((i) => [i.currentSrc.slice(-24), i.complete, i.naturalWidth, Math.round(i.getBoundingClientRect().height)]),
        attente: performance.getEntriesByType('resource').filter((r) => /_inko_mihon_/.test(r.name)).slice(-6).map((r) => [r.name.slice(-24), Math.round(r.startTime), Math.round(r.duration)]),
    };
}

let c = null;
async function essai() {
    c = await ouvrir('/sources.html', pret);
    await c.evaluer(preparer);
    // Tant que le worker n'est pas là, rien n'espace les images et rien ne les garde.
    await jusqua(() => c.evaluer(workerEnPlace, ANCIENNE), `le service worker ${ANCIENNE ? 'd’avant' : 'de cette version'}`, 90000);
    console.log(`service worker prêt ${await c.evaluer(() => Math.round(performance.now()))} ms après l'ouverture de la page`);
    c.fermer();
    if (ANCIENNE) { adb('shell', 'am', 'force-stop', PAQUET); return; }
    c = await ouvrir('/sources.html', pret);
    await jusqua(() => c.evaluer(toucher, '#mihonActions .btn-primary'), 'le bouton « Parcourir les extensions »', 30000);
    await jusqua(() => c.evaluer(ajouterDepot, DEPOT), 'la feuille des extensions', 30000);
    await jusqua(async () => /\d+ extensions/.test(await c.evaluer(texteDe, '.mihon-etat') || ''), 'les extensions du dépôt', 90000);
    console.log('✔ dépôt ajouté : ' + await c.evaluer(texteDe, '.mihon-etat'));
    await dormir(3000);
    capturer('mihon-extensions');
    await c.evaluer(filtrer, EXTENSION.split('.').pop());
    await jusqua(() => c.evaluer(existe, `.mihon-liste [data-id="${EXTENSION}"]`), 'l’extension cherchée', 10000);
    await c.evaluer(toucher, `.mihon-liste [data-id="${EXTENSION}"][data-agir="installer"]`);
    await jusqua(() => c.evaluer(existe, `.mihon-liste [data-id="${EXTENSION}"][data-agir="retirer"]`), 'l’extension installée', 90000);
    console.log('✔ extension installée depuis la page Sources');
    capturer('mihon-installee');
    c.fermer();

    c = await ouvrir('/catalogue.html', pret);
    await c.evaluer(trouverChapitre, RECHERCHE);
    const m = await jusqua(() => c.evaluer(() => window.__m), 'un chapitre à lire', 120000);
    if (m.erreur) throw new Error(m.erreur);
    console.log(`✔ ${m.sources} source(s), « ${m.titre} » : ${m.chapitres} chapitre(s), ${m.pages} page(s)`);
    c.fermer();

    const lien = (page, x) => `/${page}?${new URLSearchParams(x)}`;
    c = await ouvrir('/catalogue.html', pret);
    await jusqua(() => c.evaluer(imagesVues, 'couverture'), 'les couvertures du catalogue', 90000);
    await dormir(3000);
    capturer('mihon-catalogue');
    c.fermer();
    c = await ouvrir(lien('serie.html', { id: m.serie, source: m.source }), pret);
    await jusqua(() => c.evaluer(imagesVues, 'couverture'), 'la couverture de la fiche', 60000);
    await dormir(2000);
    capturer('mihon-serie');
    c.fermer();
    console.log('✔ couvertures du catalogue et de la fiche');

    // Rouvrir le catalogue : les couvertures déjà vues reviennent sans le site.
    for (const fois of [2, 3]) {
        c = await ouvrir('/catalogue.html', pret);
        const etat = await jusqua(async () => { const e = await c.evaluer(couvertures); return e.attendues && e.vues === e.attendues && e.caches ? e : null; }, `les couvertures, ouverture ${fois}`, 60000);
        console.log(`ouverture ${fois} du catalogue : ${JSON.stringify(etat)}`);
        c.fermer();
    }

    // Tuée : le moteur, ses listes et ses pages en mémoire disparaissent.
    adb('shell', 'am', 'force-stop', PAQUET);
    await dormir(1500);
    c = await ouvrir(lien('chapitre.html', { manga: m.serie, chapter: m.chapitre, source: m.source }), pret);
    await jusqua(() => c.evaluer(imagesVues, 'page'), 'une page du chapitre, après un redémarrage', 90000);
    await dormir(2000);
    capturer('mihon-lecture');
    console.log('✔ chapitre rouvert après l’arrêt de l’app, page affichée');

    // Un site d'images lent ne doit pas retenir les fichiers de l'app.
    const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    const lent = http.createServer((q, r) => setTimeout(() => { r.writeHead(200, { 'Content-Type': 'image/png' }); r.end(PIXEL); }, 6000));
    await new Promise((f) => { lent.listen(0, '0.0.0.0', () => f()); });
    const hote = `http://10.0.2.2:${/** @type {any} */ (lent.address()).port}`, delais = {};
    for (const combien of [2, 8]) {
        await c.evaluer(sousImagesLentes, m.source.replace(/^tel-/, ''), hote, combien);
        delais[combien] = (await jusqua(() => c.evaluer(lentesArrivees), 'les images lentes', 90000)).fichier;
    }
    lent.close();
    console.log(`fichier de l'app derrière des images à 6 s : ${delais[2]} ms (deux images), ${delais[8]} ms (huit)`);
    if (Math.max(delais[2], delais[8]) > 3000) throw new Error('des images lentes retiennent les fichiers de l’app');
    console.log('✔ des images lentes ne figent pas l’app');

    essayer('shell', 'pm', 'grant', PAQUET, 'android.permission.POST_NOTIFICATIONS');
    await c.evaluer(telecharger, m);
    const t = await jusqua(() => c.evaluer(telecharges, m.chapitre), 'le chapitre téléchargé', 240000);
    if (t.pages !== m.pages || t.absentes) throw new Error('téléchargement incomplet : ' + JSON.stringify(t));
    console.log(`✔ chapitre téléchargé : ${t.pages} pages`);
    c.fermer();
}

essai().then(() => process.exit(0)).catch(async (e) => {
    console.error('::error::' + e.message);
    try { capturer('mihon-echec'); } catch (x) { console.error('capture impossible : ' + x.message); }
    console.error(JSON.stringify(c && await c.evaluer(etat).catch((x) => x.message), null, 1));
    console.error(essayer('logcat', '-d', '-s', 'Inko:V', 'Capacitor/Console:V', 'chromium:V', 'AndroidRuntime:E', 'libc:F').split('\n').slice(-60).join('\n')); process.exit(1);
});
