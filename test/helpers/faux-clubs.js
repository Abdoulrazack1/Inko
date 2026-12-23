// Un hub simulé pour les clubs de lecture (SOC-09) : la suite de bout en bout
// n'a qu'un compte. Le vrai est éprouvé dans server/test/clubs.db.test.js.
'use strict';

const couv = (i) => `https://couvertures.invalid/${i}.jpg`;
const membre = (id, nom, chapitre, o = {}) => ({ id, nom, accepte: chapitre !== null, chapitre, moi: false, ...o });
const etapes = (noms, par, jours) => noms.map((nom, i) => ({ nom, du: i * par + 1, au: (i + 1) * par, pour: jours[i] || null, messages: 0 }));

/** Deux clubs et une invitation, le 1er décembre 2026. */
function exemples() {
    const lune = { id: 1, nom: null, mangaId: 'ref-0', source: 'weebcentral', titre: 'Le Passeur de lune', cover: couv(0), role: 'organise',
        membres: [membre(1, 'Moi', 13, { moi: true, organise: true }), membre(21, 'Alex', 17), membre(22, 'Lou', 11), membre(23, 'Sacha', null)],
        etapes: etapes(['La traversée', null, 'L’île sans nom', null], 6, ['2026-11-24', '2026-11-28', '2026-12-05', '2026-12-31']) };
    lune.etapes[0].messages = 2; lune.etapes[2].messages = 3;
    const encres = { id: 2, nom: 'Les encreurs', mangaId: 'ref-2', source: 'weebcentral', titre: 'Les Encres du Nord', cover: couv(2), role: 'membre',
        membres: [membre(21, 'Alex', 30, { organise: true }), membre(1, 'Moi', 8, { moi: true })], etapes: etapes(['Tome 1', 'Tome 2', 'Tome 3'], 10, ['2026-11-20', '2026-12-10', '2026-12-30']) };
    const invitation = { id: 3, nom: null, mangaId: 'ref-3', source: 'weebcentral', titre: 'Atelier Yoru', cover: couv(3), role: 'invite',
        membres: [membre(22, 'Lou', null, { accepte: true, organise: true }), membre(1, 'Moi', null, { moi: true })], etapes: etapes([null, null], 12, ['2026-12-08', '2026-12-15']) };
    const mots = { '1:6': [{ id: 1, auteur: 'Alex', moi: false, texte: 'La scène du pont, sans un mot sur quatre pages. J’ai relu trois fois.', le: '2026-11-25T19:10:00Z' },
        { id: 2, auteur: 'Moi', moi: true, texte: 'Et la lune qui n’est jamais entière : je viens de comprendre.', le: '2026-11-26T08:00:00Z' }],
    '1:18': [{ id: 3, auteur: 'Alex', moi: false, texte: 'Vous n’êtes pas prêts.', le: '2026-11-30T21:00:00Z' }] };
    return { clubs: [invitation, lune, encres], mots };
}

/** Répond aux routes des clubs ; rend ce que la page a envoyé. */
async function fauxClubs(page, etat = exemples()) {
    const envois = [];
    await page.route(/\/api\/me\/foyer$/, (r) => r.fulfill({ json: { membres: [{ id: 21, nom: 'Alex' }, { id: 22, nom: 'Lou' }, { id: 23, nom: 'Sacha' }] } }));
    await page.route(/\/api\/me\/foyer\/activite$/, (r) => r.fulfill({ json: { actif: true, lignes: [], clubs: etat.clubs.length } }));
    await page.route(/\/api\/me\/clubs(\/.*)?(\?.*)?$/, (r) => {
        const q = r.request(), url = new URL(q.url()), chemin = url.pathname.replace('/api/me/clubs', ''), corps = q.method() === 'GET' ? null : q.postDataJSON();
        if (corps || q.method() !== 'GET') envois.push([q.method(), chemin, corps]);
        const m = /^\/(\d+)(\/.*)?$/.exec(chemin);
        if (!m && q.method() === 'GET') return r.fulfill({ json: { clubs: etat.clubs } });
        if (!m) return r.fulfill({ status: 201, json: { club: { id: 9 } } });
        const c = etat.clubs.find((x) => x.id === Number(m[1])), suite = m[2] || '';
        if (!c) return r.fulfill({ status: 404, json: { error: 'Club introuvable' } });
        const moi = c.membres.find((x) => x.moi), e = /^\/etapes\/([\d.]+)\/messages$/.exec(suite);
        if (e) {
            const cle = `${c.id}:${e[1]}`, liste = etat.mots[cle] = etat.mots[cle] || [];
            if (corps) liste.push({ id: 100 + envois.length, auteur: 'Moi', moi: true, texte: corps.texte, le: '2026-12-01T12:59:00Z' });
            const ouverte = !!corps || moi.chapitre >= Number(e[1]) || url.searchParams.get('quandMeme') === '1';
            return r.fulfill({ status: corps ? 201 : 200, json: { ouverte, total: c.etapes.find((x) => x.au === Number(e[1])).messages, messages: ouverte ? liste : [] } });
        }
        if (suite === '/reponse') { if (!corps.accepte) return r.fulfill({ json: { club: null } }); c.role = 'membre'; Object.assign(moi, { accepte: true, chapitre: 0 }); }
        if (suite === '/position') moi.chapitre = corps.chapitre;
        if (q.method() === 'PUT' && !suite) { c.nom = corps.nom || null; if (corps.etapes) c.etapes = corps.etapes.map((x) => ({ nom: null, pour: null, messages: 0, ...x })); }
        if (q.method() === 'DELETE') return r.fulfill({ json: { ok: true } });
        return r.fulfill({ json: { club: c } });
    });
    return envois;
}

module.exports = { fauxClubs, exemples };
