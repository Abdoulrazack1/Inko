// livres-audio-regles.js — lire le catalogue de LibriVox (M27)
//
// LibriVox fait lire par des bénévoles des livres du domaine public, et range
// tout chez Internet Archive. C'est là qu'on cherche : la recherche y ignore
// les accents, connaît la langue et le nombre d'écoutes.
//
// Les mêmes règles sur le PC (server/lib/livres-audio.js) et sur le téléphone
// sans PC (livres-audio.js) : ce qu'on demande, et ce qu'on garde des réponses.
/* global module */
((api) => {
    if (typeof module === 'object' && module.exports) module.exports = api;
    else window.InkoLivresAudio = api;
})((() => {
    'use strict';
    const BASE = 'https://archive.org';
    const PAR_PAGE = 24, MOTS = 8;
    const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
    // Comment Internet Archive écrit la langue : un code, ou un nom en anglais.
    const LANGUES = {
        fr: ['fre', 'fra', 'French'], en: ['eng', 'English'], de: ['ger', 'deu', 'German'], es: ['spa', 'Spanish'], it: ['ita', 'Italian'],
        pt: ['por', 'Portuguese'], nl: ['dut', 'nld', 'Dutch'], pl: ['pol', 'Polish'], ru: ['rus', 'Russian'], la: ['lat', 'Latin'], zh: ['chi', 'zho', 'Chinese'], ja: ['jpn', 'Japanese'],
    };
    const liste = (v) => (Array.isArray(v) ? v : v === undefined || v === null || v === '' ? [] : [v]).map(String);
    const premier = (v) => liste(v)[0] || '';
    const illisible = () => Object.assign(new Error('Le catalogue de LibriVox a répondu autre chose que prévu.'), { status: 502 });
    const absent = () => Object.assign(new Error('Ce livre audio n’est pas chez LibriVox.'), { status: 404 });

    /** Des mots simples : rien de ce qu'on tape ne peut changer la requête. */
    const mots = (q) => (/** @type {string[]} */ (String(q || '').slice(0, 200).toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])).filter((m) => m.length > 1).slice(0, MOTS);
    function adresseRecherche({ q = '', langue = '', page = 1 } = {}) {
        const parts = ['collection:librivoxaudio'];
        if (Object.hasOwn(LANGUES, langue)) parts.push(`language:(${LANGUES[langue].join(' OR ')})`);
        for (const m of mots(q)) parts.push(`(title:${m} OR creator:${m})`);
        const p = new URLSearchParams({ q: parts.join(' AND '), fl: 'identifier,title,creator,language,runtime', sort: 'downloads desc', rows: String(PAR_PAGE), page: String(Math.max(1, Math.min(400, Math.floor(Number(page)) || 1))), output: 'json' });
        return `${BASE}/advancedsearch.php?${p}`;
    }
    const adresseLivre = (id) => `${BASE}/metadata/${encodeURIComponent(id)}`;
    const adresseFichier = (id, nom) => `${BASE}/download/${encodeURIComponent(id)}/${String(nom).split('/').map(encodeURIComponent).join('/')}`;

    /** « 8:05:21 », « 14:32 » ou « 872.71 », en secondes. */
    function secondes(v) {
        const l = String(v || '').trim().split(':').map(Number);
        return l.length > 3 || l.some((n) => !Number.isFinite(n) || n < 0) ? 0 : Math.round(l.reduce((t, n) => t * 60 + n, 0));
    }
    /** « Verne, Jules » devient « Jules Verne ». */
    const nom = (v) => { const m = /^([^,]+),\s*([^,]+)$/.exec(v.trim()); return m ? `${m[2]} ${m[1]}` : v.trim(); };
    const auteurs = (v) => liste(v).flatMap((x) => x.split(';')).map(nom).filter(Boolean).slice(0, 5);
    const langueDe = (v) => { const l = premier(v).toLowerCase(); return Object.keys(LANGUES).find((c) => LANGUES[c].some((x) => x.toLowerCase() === l)) || ''; };

    function lireRecherche(json, page = 1) {
        const r = json && json.response;
        if (!r || !Array.isArray(r.docs)) throw illisible();
        const livres = r.docs.filter((d) => d && ID.test(d.identifier) && premier(d.title)).map((d) => ({
            id: d.identifier, titre: premier(d.title).trim(), auteurs: auteurs(d.creator), langue: langueDe(d.language), duree: secondes(premier(d.runtime)),
            pochette: `${BASE}/services/img/${d.identifier}`,
        }));
        return { livres, total: Number(r.numFound) || 0, encore: page * PAR_PAGE < (Number(r.numFound) || 0) };
    }

    const ENTITES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '’', nbsp: ' ', '#39': '’' };
    /** Le résumé sans balises, et sans l'annonce que LibriVox met à la fin de chacun. */
    function resume(v) {
        // Coupé à chaque « < » : aucune balise, même mal fermée, ne peut rester.
        const texte = liste(v).join('\n').split('<').map((m, i) => (!i ? m : (/^(br|\/p|\/div)\b/i.test(m) ? '\n' : '') + (m.includes('>') ? m.slice(m.indexOf('>') + 1) : ''))).join('')
            .replace(/&(#39|[a-z]+);/gi, (t, e) => ENTITES[e.toLowerCase()] || t);
        const lignes = texte.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
        const fin = lignes.findIndex((l) => /^(for (further|more) |to (hear|volunteer)|download m4b|m4b |pour (plus|de plus amples|tout|télécharger)|visit librivox|this (book|reading) is)/i.test(l));
        return (fin > 0 ? lignes.slice(0, fin) : lignes).join('\n').slice(0, 1500);
    }
    // 64 kbit/s d'abord : c'est de la voix seule, et un livre de 50 heures pèse deux fois moins.
    const FORMATS = ['64kbps mp3', '128kbps mp3', 'vbr mp3', 'mp3'];
    const rang = (f) => { const i = FORMATS.indexOf(String(f.format || '').toLowerCase()); return i < 0 ? 9 : i; };
    const naturel = (a, b) => a.localeCompare(b, 'fr', { numeric: true });

    /** Un livre et ses parties, une par enregistrement d'origine, dans l'ordre du livre. */
    function lireLivre(json, id) {
        const m = json && json.metadata;
        if (json && !m) throw absent();   // l'adresse d'un objet inconnu rend « {} »
        if (!m || !Array.isArray(json.files)) throw illisible();
        if (m.identifier !== id || !liste(m.collection).includes('librivoxaudio')) throw absent();
        const parNom = new Map(json.files.map((f) => [f.name, f])), groupes = new Map();
        for (const f of json.files) {
            if (!/\.mp3$/i.test(f.name || '') || f.private === 'true' || f.private === true) continue;
            const o = parNom.get(f.original), cle = o && /\.mp3$/i.test(o.name) ? o.name : f.name;
            const g = groupes.get(cle);
            if (!g || rang(f) < rang(g)) groupes.set(cle, f);
        }
        const auteursDuLivre = auteurs(m.creator), titre = premier(m.title).trim() || id;
        const parties = [...groupes].map(([cle, f]) => {
            const o = parNom.get(cle);
            return { fichier: f.name, cle, piste: parseInt(o.track || f.track, 10) || 0, titre: String(o.title || f.title || '').trim(), duree: secondes(o.length) || secondes(f.length) };
        });
        // Les pistes ne disent l'ordre que si chacune a la sienne.
        const numerotees = parties.length > 0 && new Set(parties.map((p) => p.piste)).size === parties.length && parties.every((p) => p.piste);
        parties.sort((a, b) => (numerotees ? a.piste - b.piste : naturel(a.cle, b.cle)));
        if (!parties.length) throw Object.assign(new Error('Ce livre audio n’a pas de fichier qu’Inko sache lire.'), { status: 404 });
        const image = json.files.find((f) => /^(jpeg|png|item image)$/i.test(f.format || '') && f.source === 'original' && !/thumb/i.test(f.name) && /\.(jpe?g|png)$/i.test(f.name));
        return {
            id, titre, auteurs: auteursDuLivre, langue: langueDe(m.language), resume: resume(m.description), pochette: image ? adresseFichier(id, image.name) : '',
            duree: parties.reduce((n, p) => n + p.duree, 0), page: `${BASE}/details/${id}`,
            // « 01 - Tour du monde » : la liste numérote déjà.
            parties: parties.map(({ fichier, titre: t, duree }, i) => ({ fichier, duree, titre: t.replace(/^\d{1,3}\s*[-–—.:]\s*(?=\S)/, '') || `Partie ${i + 1}` })),
        };
    }
    return { BASE, ID, LANGUES, PAR_PAGE, adresseRecherche, adresseLivre, adresseFichier, lireRecherche, lireLivre, secondes };
})());
