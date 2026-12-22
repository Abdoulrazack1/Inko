// Données simulées, toujours les mêmes, pour regarder une page (captures de
// référence, contraste) sans dépendre d'une source ni de l'heure.
'use strict';
const { passerPremierLancement } = require('./e2e');

const TEINTES = ['#8a3b2a', '#2f5d62', '#6b5b95', '#b8860b', '#3b6b3b', '#7a4a6a', '#44577a', '#9a5b2a'];
const svg = (l, h, fond, texte) => `<svg xmlns="http://www.w3.org/2000/svg" width="${l}" height="${h}"><rect width="${l}" height="${h}" fill="${fond}"/><circle cx="${l / 2}" cy="${h / 2}" r="${l / 4}" fill="${texte}"/></svg>`;
const SERIES = ['Le Passeur de lune', 'Kaze no Uta', 'Les Encres du Nord', 'Atelier Yoru', 'Minuit à Kanda', 'Sabre de papier', 'La Librairie des brumes', 'Orchidée noire']
    .map((title, i) => ({
        id: 'ref-' + i, title, cover: `https://couvertures.invalid/${i}.jpg`, source: 'weebcentral', author: 'Autrice ' + (i + 1), authors: ['Autrice ' + (i + 1)],
        description: 'Une histoire de référence, toujours la même, pour comparer deux rendus.', status: i % 2 ? 'completed' : 'ongoing',
        tags: ['Aventure', 'Drame'], langs: ['fr', 'en'], year: 2020 + (i % 5), type: 'manga',
    }));
const CHAPITRES = Array.from({ length: 12 }, (_, i) => ({ id: 'c' + (12 - i), chapter: String(12 - i), title: 'Chapitre ' + (12 - i), lang: 'fr', publishAt: '2026-11-0' + (1 + i % 9) + 'T10:00:00Z' }));

const SOURCES = [['weebcentral', 'Weeb Central', 'en', 'manga'], ['mangadex', 'MangaDex', 'multi', 'manga'], ['gutenberg', 'Project Gutenberg', 'en', 'novel']]
    .map(([id, name, lang, type]) => ({ id, name, lang, type, unit: 'chapter', version: '1.0.0', nsfw: false, baseUrl: `https://${id}.invalid`, description: '' }));
const dans = (...n) => n.map((i) => ({ id: SERIES[i].id, source: 'weebcentral', title: SERIES[i].title, cover: SERIES[i].cover, addedAt: '2026-11-0' + (i + 1) + 'T10:00:00Z' }));
const LISTES = [
    { id: 1, name: 'Pour les soirs de pluie', description: 'Des histoires calmes, à lire d’une traite.', isPublic: false, items: dans(0, 1, 2, 3, 4, 5, 6) },
    { id: 2, name: 'À finir avant janvier', description: '', isPublic: true, items: dans(4, 5) },
    { id: 3, name: 'En pause', description: '', isPublic: false, smart: true, rules: { status: ['paused'] }, items: dans(6, 1, 3) },
    { id: 4, name: 'Idées cadeaux', description: '', isPublic: false, items: [] },
].map((l) => ({ smart: false, rules: null, createdAt: '2026-10-02T10:00:00Z', mangaIds: l.items.map((i) => i.id), ...l }));
const STATS = { totals: { favorites: 6, library: 0, chapters_read: 42, chapters_this_month: 7, series_read: 5, ratings: 0 }, heatmap: { '2026-11-30': 2, '2026-12-01': 3 }, streak: { current: 2, best: 9 } };

async function figer(page, theme) {
    await passerPremierLancement(page, { consentement: true });
    await page.clock.setFixedTime(new Date('2026-12-01T14:00:00+01:00'));
    await page.addInitScript((t) => {
        try {
            const p = JSON.parse(localStorage.getItem('mh_prefs') || '{}');
            // Les astuces passagères recouvriraient ce qu'on veut comparer.
            localStorage.setItem('inko_astuces_vues', JSON.stringify(['catalogue', 'bibliotheque', 'serie', 'chapitre', 'stats', 'profil', 'notifications']));
            localStorage.setItem('mh_prefs', JSON.stringify({ ...p, theme: t }));
        } catch (e) { /* noop */ }
    }, theme);
    const json = (motif, corps) => page.route(motif, (r) => (r.request().method() === 'GET' ? r.fulfill({ json: corps }) : r.fulfill({ json: {} })));
    // Du plus général au plus précis : la dernière route posée l'emporte.
    await json(/\/api\/.*mangas\/(popular|search|latest|random)/, { results: SERIES, total: SERIES.length });
    await json(/\/api\/.*mangas\/ref-\d+(\?|$)/, SERIES[0]);
    await json(/\/api\/.*mangas\/ref-\d+\/chapters/, { results: CHAPITRES, total: CHAPITRES.length });
    await json(/\/api\/.*chapters\/[^/]+\/pages/, { pages: [1, 2, 3, 4].map((n) => ({ url: `https://planches.invalid/${n}.jpg` })) });
    await json(/\/api\/me\/favorites(\?|$)/, SERIES.slice(0, 6).map((s, i) => ({ ...s, mangaId: s.id, status: i % 2 ? 'reading' : 'planned', addedAt: '2026-11-0' + (i + 1) + 'T10:00:00Z' })));
    await json(/\/api\/me\/progress(\?|$)/, { 'ref-1': { chapterId: 'c3', chapter: '3', page: 2, total: 4, source: 'weebcentral', title: SERIES[1].title, cover: SERIES[1].cover, updatedAt: '2026-11-20T10:00:00Z' } });
    // Ce qu'un essai précédent a laissé dans la base ne doit pas entrer dans l'image.
    await json(/\/api\/me\/progress\/[^/]+\/(appareils|history)/, []);
    await json(/\/api\/sources(\?|$)/, SOURCES);
    await json(/\/api\/me\/lists(\?|$)/, LISTES);
    await json(/\/api\/me\/listes-suivies(\?|$)/, [{ id: 9, name: 'Les classiques', description: null, owner: 'Alex', items: 12, couvertures: dans(7, 3, 1, 0, 6) }]);
    await json(/\/api\/lists\/9(\?|$)/, { ...LISTES[0], id: 9, name: 'Les classiques', isPublic: true, owner: 'Alex', abonnes: 3, suivie: false, aMoi: false });
    // Une source en panne dans un autre essai ferait paraître son avertissement ici.
    await json(/\/api\/extensions\/health/, []);
    await json(/\/api\/me\/stats(\?|$)/, STATS);
    await json(/\/api\/.*(updates|nouveautes|recommendations|suggestions)/, { results: [], items: [] });
    await page.route(/\/api\/img\?|\.invalid\//, (r) => {
        const u = decodeURIComponent(r.request().url());
        const n = +(/\/(\d+)\.jpg/.exec(u) || [0, 0])[1];
        return r.fulfill({ contentType: 'image/svg+xml', body: /planches/.test(u) ? svg(700, 1000, '#ffffff', '#222222') : svg(300, 450, TEINTES[n % 8], '#f4efe6') });
    });
}

module.exports = { figer };
