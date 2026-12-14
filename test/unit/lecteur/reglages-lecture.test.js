// Réglages de lecture : filtres, seuil de « lu », préchargement, décalage des
// doubles pages, réglages par série (mangas) ; marges et justification (romans).
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ouvrirPage } = require('../../helpers/page');

const SESSION = { token: 't', user: { id: 1, username: 'lectrice' } };
const PLANCHES = Array.from({ length: 10 }, (_, i) => ({ url: `https://exemple.test/${i + 1}.jpg`, index: i }));
const CHAPITRES = [2, 1].map((n) => ({ id: `c${n}`, chapter: n, title: '' }));

async function manga(t, { prefs = {}, serie = 'm1', requete = '' } = {}) {
    const p = await ouvrirPage('chapitre.html', {
        requete: `?manga=${serie}&chapter=c1&source=mangadex${requete}`,
        local: { mh_session: SESSION, mh_source: 'mangadex', mh_prefs: { readMode: 'page', ...prefs } },
        routes: {
            'GET /health': { ok: true }, 'GET /auth/me': { user: SESSION.user }, 'GET /me/progress': {}, 'GET /me/settings': {}, 'GET /me/favorites': [], 'GET /me/bookmarks': [],
            'GET /sources': [{ id: 'mangadex', name: 'MangaDex', type: 'manga' }],
            [`GET /sources/mangadex/mangas/${serie}`]: { id: serie, title: 'Série', langs: ['fr'] },
            [`GET /sources/mangadex/mangas/${serie}/chapters*`]: { results: CHAPITRES },
            'GET /sources/mangadex/chapters/*': { pages: PLANCHES },
            [`PUT /me/progress/${serie}`]: { ok: true }, 'POST /me/read-chapters': { ok: true },
        },
    });
    t.after(p.fermer);
    await p.attendre(() => p.$('#readerPagesArea .reader-page-img'), 'la première planche');
    p.lus = () => p.appels.filter((a) => a.methode === 'POST' && a.chemin.startsWith('/me/read-chapters')).length;
    p.reglages = () => { if (!p.$('#readerSettings')) p.$('#btnReaderSettings').click(); return p.$('#readerSettings'); };
    p.choisir = (cle, val) => p.reglages().querySelector(`[data-key="${cle}"] [data-val="${val}"]`).click();
    p.cocher = (id, oui) => { const c = p.reglages().querySelector('#' + id); c.checked = oui; c.dispatchEvent(new p.w.Event('change')); };
    p.prefs = () => p.w.Storage.getPrefs();
    p.filtre = () => p.w.document.documentElement.style.getPropertyValue('--filtre-planche');
    return p;
}

test('filtres de couleur : appliqués, gardés, et rien par défaut', async (t) => {
    const p = await manga(t);
    assert.equal(p.filtre(), 'none');
    p.cocher('rsGris', true);
    const c = p.reglages().querySelector('#rsContraste'); c.value = '130'; c.dispatchEvent(new p.w.Event('input'));
    assert.equal(p.filtre(), 'grayscale(1) contrast(130%)');
    assert.equal(p.prefs().reader_gris, '1');
    const q = await manga(t, { prefs: { reader_gris: '1', reader_contraste: 130 } });
    assert.equal(q.filtre(), 'grayscale(1) contrast(130%)', 'retrouvés à l’ouverture');
});

test('le chapitre compte comme lu au seuil choisi, une seule fois', async (t) => {
    const p = await manga(t, { prefs: { reader_seuilLu: '90' } });
    p.w.goToPage(8);
    assert.equal(p.lus(), 0);
    p.w.goToPage(9);
    await p.attendre(() => p.lus() === 1, 'marqué lu à 9 sur 10');
    p.w.goToPage(10);
    assert.equal(p.lus(), 1);
});

test('par défaut à la dernière page ; « à la main », jamais', async (t) => {
    const p = await manga(t);
    p.w.goToPage(9);
    assert.equal(p.lus(), 0);
    p.w.goToPage(10);
    await p.attendre(() => p.lus() === 1, 'marqué lu à la dernière page');
    const q = await manga(t, { prefs: { reader_seuilLu: 'manuel' } });
    q.w.goToPage(10);
    assert.equal(q.lus(), 0);
});

test('le sens de lecture choisi dans le lecteur est encore là à la réouverture', async (t) => {
    const p = await manga(t);
    p.choisir('direction', 'ltr');
    const q = await manga(t, { prefs: p.prefs() });
    assert.ok(q.reglages().querySelector('[data-key="direction"] [data-val="ltr"]').classList.contains('on'));
});

test('réglages gardés pour une série : les autres ne bougent pas', async (t) => {
    const p = await manga(t);
    p.cocher('rsSerie', true);
    p.choisir('direction', 'ltr'); p.choisir('bg', 'black');
    const sens = (x) => x.reglages().querySelector('[data-key="direction"] .on').dataset.val;
    assert.equal(sens(await manga(t, { prefs: p.prefs() })), 'ltr');
    assert.equal(sens(await manga(t, { prefs: p.prefs(), serie: 'm2' })), 'rtl');
});

test('doubles pages décalées : la paire avance d’une planche, et la série s’en souvient', async (t) => {
    const p = await manga(t, { prefs: { readMode: 'double' } });
    const paire = (x) => x.texte('.page-counter-badge').match(/\d+(–\d+)?/)[0];
    p.w.navStep(1);
    assert.equal(paire(p), '3–4');
    p.cocher('rsDecal', true);
    assert.equal(paire(p), '4–5');
    const q = await manga(t, { prefs: p.prefs() });
    assert.equal(paire(q), '1');
    q.w.navStep(1);
    assert.equal(paire(q), '2–3');
});

test('l’heure ne s’affiche qu’en plein écran, et se désactive', async (t) => {
    const p = await manga(t);
    assert.equal(p.$('#lecteurHeure'), null);
    p.w.document.body.classList.add('reader-immersive');
    await p.attendre(() => /\d.*1\/10/.test(p.texte('#lecteurHeure')), 'heure et page');
    p.cocher('rsHeure', false);
    assert.equal(p.$('#lecteurHeure'), null);
});

test('romans : paragraphes, marges, justification et césure, dans la langue du texte', async (t) => {
    const p = await ouvrirPage('lecture.html', {
        requete: '?manga=r1&chapter=c1&source=novelfull', local: { mh_session: SESSION, mh_source: 'novelfull' },
        routes: {
            'GET /health': { ok: true }, 'GET /auth/me': { user: SESSION.user }, 'GET /me/progress': {}, 'GET /me/settings': {}, 'GET /me/favorites': [],
            'GET /sources': [{ id: 'novelfull', name: 'NovelFull', type: 'novel' }],
            'GET /sources/novelfull/mangas/r1': { id: 'r1', title: 'La Tour', langs: ['en'] },
            'GET /sources/novelfull/mangas/r1/chapters*': { results: CHAPITRES },
            'GET /sources/novelfull/chapters/c1/text': { title: 'Un', content: 'Once upon a time.' },
        },
    });
    t.after(p.fermer);
    await p.attendre(() => /Once upon/.test(p.texte('#novelContent')), 'le texte');
    assert.equal(p.$('#novelContent').lang, 'en');
    const zone = p.$('#novelWrap');
    assert.equal(zone.style.getPropertyValue('--novel-marge'), '', 'rien de choisi : la feuille de style décide');
    p.$('#btnNovelSettings').click();
    const regler = (id, v) => { const c = p.$(id); c.value = v; c.dispatchEvent(new p.w.Event('input')); };
    regler('#nsPara', '0.5'); regler('#nsMarge', '40');
    p.$('[data-key="justif"] [data-val="1"]').click(); p.$('[data-key="cesure"] [data-val="1"]').click();
    assert.equal(zone.style.getPropertyValue('--novel-para'), '0.5');
    assert.equal(zone.style.getPropertyValue('--novel-marge'), '40px');
    assert.ok(zone.classList.contains('novel-justifie') && zone.classList.contains('novel-cesure'));
});
