#!/usr/bin/env node
// ============================================================
// essai-romans-app.js — les extensions de romans dans l'app, sans PC (M46)
// ------------------------------------------------------------
//   node scripts/mobile/essai-romans-app.js [dossier]
//   (émulateur démarré, APK de debug) ; [dossier] : où vont les captures.
//
// Par la page Sources : ajouter le catalogue de LNReader, installer une
// extension, qui se charge dans sa pièce fermée. Puis elle lit le site : une
// liste, une fiche, un chapitre. Un site qui refuse la machine de la CI ne dit
// rien du téléphone : c'est noté, pas compté comme un échec.
// ============================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { jusqua, ouvrir, dormir, essayer, capturerDans } = require('./emulateur-gestes');

const EXTENSION = process.env.EXTENSION_ROMANS || 'lnr-royalroad';
const capturer = capturerDans(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'inko-romans-')));

// ── Dans la page. Syntaxe de 2017. ──────────────────────────
function pret() { return !!(window.API && window.API.sources && window.INKO_ROMANS); }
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
function existe(s) { return !!document.querySelector(s); }
function filtrer(nom) {
    const i = document.querySelector('.mihon-filtres input');
    i.value = nom; i.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
}
function lire(id) {
    window.__m = null;
    (async () => {
        window.API.sources.current = id;
        const serie = (await window.API.mangas.popular({ limit: 5 })).results[0];
        const ch = (await window.API.mangas.chapters(serie.id)).results, c = ch[ch.length - 1];
        const t = await window.API.mangas.text(c.id);
        return { serie: serie.id, titre: serie.title, chapitres: ch.length, chapitre: c.id, signes: t.content.length };
    })().then((x) => { window.__m = x; }, (e) => { window.__m = { erreur: e.message, detail: String(e.cause && e.cause.message) }; });
    return true;
}
function etat() { return { page: location.pathname, navigateur: navigator.userAgent.replace(/.*(Chrome\/\d+).*/, '$1'), texte: (document.querySelector('.mihon-feuille') || document.body).innerText.replace(/\s+/g, ' ').slice(0, 400) }; }

let c = null;
async function essai() {
    c = await ouvrir('/sources.html', pret);
    await c.evaluer(preparer);
    c.fermer();
    c = await ouvrir('/sources.html', pret);
    await jusqua(() => c.evaluer(toucher, '#romansActions .btn-primary'), 'le bouton « Parcourir les extensions de romans »', 30000);
    await jusqua(() => c.evaluer(toucher, '.romans-ajout button'), 'le bouton « Ajouter le catalogue »', 30000);
    await jusqua(() => c.evaluer(existe, '.mihon-liste [data-agir="installer"]'), 'le catalogue de romans', 60000);
    await c.evaluer(filtrer, EXTENSION.replace(/^lnr-/, ''));
    await jusqua(() => c.evaluer(toucher, `.mihon-liste [data-id="${EXTENSION}"][data-agir="installer"]`), 'l’extension cherchée', 10000);
    await jusqua(() => c.evaluer(existe, `.mihon-liste [data-id="${EXTENSION}"][data-agir="retirer"]`), 'l’extension installée', 60000);
    await dormir(1000);
    capturer('mihon-romans-installee');
    console.log(`✔ « ${EXTENSION} » se charge sur ${(await c.evaluer(etat)).navigateur}, depuis la page Sources`);

    await c.evaluer(lire, EXTENSION);
    const m = await jusqua(() => c.evaluer(() => window.__m), 'une réponse de l’extension', 120000);
    c.fermer();
    if (m.erreur) { console.log(`::notice::le site n'a pas pu être lu depuis la CI : ${m.erreur} (${m.detail})`); return; }
    console.log(`✔ « ${m.titre} » : ${m.chapitres} chapitre(s), ${m.signes} signes dans le premier`);
    c = await ouvrir('/lecture.html?' + new URLSearchParams({ manga: m.serie, chapter: m.chapitre, source: EXTENSION }), pret);
    await jusqua(() => c.evaluer(() => (document.querySelector('#novelContent') || { textContent: '' }).textContent.length > 200), 'le chapitre dans le lecteur', 90000);
    await dormir(1500);
    capturer('mihon-romans-lecture');
    c.fermer();
}

essai().then(() => process.exit(0)).catch(async (e) => {
    console.error('::error::' + e.message);
    try { capturer('mihon-romans-echec'); } catch (x) { console.error('capture impossible : ' + x.message); }
    console.error(JSON.stringify(c && await c.evaluer(etat).catch((x) => x.message), null, 1));
    console.error(essayer('logcat', '-d', '-s', 'Capacitor/Console:V', 'chromium:V', 'AndroidRuntime:E').split('\n').slice(-40).join('\n')); process.exit(1);
});
