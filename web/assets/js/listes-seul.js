// ============================================================
// listes-seul.js — les listes partagées, sur le téléphone sans PC (MOB-33)
// ------------------------------------------------------------
// Une liste publique vit chez quelqu'un : le hub de celui qui la partage. Sans
// PC à soi, son lien suffit à la lire, la suivre et la copier. L'adresse
// entière sert d'identifiant, là où un hub se contente du numéro.
//
// Copier et fusionner ses propres listes passent aussi par ici : sur un PC,
// c'est la même route. Chargé à la demande par moi-local.js.
// ============================================================
(function () {
    'use strict';
    const DELAI = 15000, MAX = 2000, GARDEES = 500;
    const erreur = (status, message) => Object.assign(new Error(message), { status, data: { error: message } });
    const absente = () => erreur(404, 'Cette liste n’existe pas ou n’est pas partagée publiquement.');

    /** Le lien d'une liste partagée, trouvé dans un texte collé ; null sinon. */
    function adresse(texte) {
        for (const brut of String(texte || '').match(/https?:\/\/\S+/gi) || []) {
            let u;
            try { u = new URL(brut); } catch (e) { continue; }
            const id = /\/liste(?:\.html)?$/.test(u.pathname) && u.searchParams.get('id');
            if (id && /^\d+$/.test(id) && !u.username && !u.password) return `${u.origin}${u.pathname.replace(/liste(?:\.html)?$/, 'liste.html')}?id=${id}`;
        }
        return null;
    }

    /** Les couvertures viennent de leur site : l'enveloppe du hub d'où vient la liste n'y est pour rien. */
    function image(cover, base) {
        if (!cover) return null;
        try {
            const u = new URL(cover, base), dedans = /\/api\/img$/.test(u.pathname) && u.searchParams.get('u');
            return /^https?:\/\//i.test(dedans || u.href) ? dedans || u.href : null;
        } catch (e) { return null; }
    }

    const texte = (v, n) => (v == null ? '' : String(v).slice(0, n));
    async function demander(lien) {
        // CNF-08 : en mode strict, le téléphone ne contacte personne lui-même.
        if (window.MH?.modeStrict?.()) throw erreur(409, 'Mode strict : ce téléphone n’ouvre pas les listes des autres.');
        const u = new URL(lien), url = new URL(`api/lists/${u.searchParams.get('id')}`, lien).href;
        const Http = window.Capacitor?.Plugins?.CapacitorHttp;
        let r;
        try {
            r = Http ? await Http.request({ url, method: 'GET', headers: { Accept: 'application/json' }, connectTimeout: DELAI, readTimeout: DELAI })
                : await fetch(url, { headers: { Accept: 'application/json' } }).then(async (x) => ({ status: x.status, data: await x.text() }));
        } catch (e) { throw Object.assign(erreur(0, 'Le PC qui partage cette liste ne répond pas.'), { network: true }); }
        if (r.status === 404) throw absente();
        let l = r.data;
        if (typeof l === 'string') { try { l = JSON.parse(l); } catch (e) { l = null; } }
        if (r.status !== 200 || !l || !Array.isArray(l.items)) throw erreur(502, 'Ce lien ne mène pas à une liste d’Inko.');
        return {
            id: lien, name: texte(l.name, 255) || 'Liste partagée', description: texte(l.description, 1000), owner: texte(l.owner, 50),
            items: l.items.slice(0, MAX).filter((x) => x && x.id != null).map((x) => ({
                id: String(x.id), source: x.source ? texte(x.source, 64) : null, title: texte(x.title, 500) || null, cover: image(x.cover, lien),
            })),
        };
    }

    const maintenant = () => new Date().toISOString();
    const suivies = (s) => s.listesSuivies || [];
    const garder = (l) => ({ id: l.id, name: l.name, description: l.description, owner: l.owner, total: l.items.length, items: l.items.slice(0, GARDEES), vueLe: maintenant() });

    /** La liste telle qu'elle est chez son auteur ; à défaut, la copie d'une liste suivie. */
    async function lire(id, s, ecrire) {
        const lien = adresse(id);
        if (!lien) throw absente();
        const i = suivies(s).findIndex((x) => x.id === lien), suivie = i >= 0;
        try {
            const l = await demander(lien);
            if (suivie) { s.listesSuivies[i] = { ...s.listesSuivies[i], ...garder(l) }; ecrire(); }
            return { ...l, distante: true, aMoi: false, suivie };
        } catch (e) {
            if (!e.network || !suivie) throw e;
            const { vueLe, ...copie } = suivies(s)[i];
            return { ...copie, distante: true, aMoi: false, suivie, copieDu: vueLe };
        }
    }

    async function suivre(id, s, ecrire) {
        const l = await lire(id, s, ecrire);
        if (!l.suivie) {
            s.listesSuivies = [{ ...garder(l), suivieLe: maintenant() }, ...suivies(s)].slice(0, 100);
            if (!ecrire()) { s.listesSuivies.shift(); throw erreur(507, 'Plus assez de place sur cet appareil pour garder cette liste.'); }
        }
        return { suivie: true };
    }

    /** Une nouvelle liste à soi, faite d'une ou plusieurs autres, sans doublon. */
    async function copier({ depuis, name }, s, ecrire) {
        const ids = Array.isArray(depuis) ? [...new Set(depuis.map(String))] : [], nom = String(name || '').trim().slice(0, 100);
        if (!ids.length || !nom) throw erreur(400, 'depuis[] et name requis');
        const pris = new Map();
        for (const id of ids) {
            const mienne = s.lists.find((l) => String(l.id) === id);
            const items = mienne ? remplir([mienne], s)[0].items || [] : (await lire(id, s, ecrire)).items;
            for (const x of items) {
                const mangaId = String(x.mangaId ?? x.id);
                if (!pris.has(mangaId)) pris.set(mangaId, { mangaId, source: x.source || null, title: x.title || null, cover: x.cover || null, addedAt: maintenant() });
            }
        }
        const l = { id: 'l' + Date.now().toString(36) + crypto.getRandomValues(new Uint16Array(1))[0].toString(36), name: nom, description: '', isPublic: false, items: [...pris.values()], createdAt: maintenant() };
        s.lists.unshift(l);
        if (!ecrire()) { s.lists.shift(); throw erreur(507, 'Plus assez de place sur cet appareil pour cette liste.'); }
        return { id: l.id, count: l.items.length };
    }

    // ── Listes intelligentes (AMEL-38) ───────────────────────
    // Les mêmes règles que le PC (server/controllers/compte/listes.js) : sans
    // elles, une liste intelligente faite au téléphone restait vide à jamais.
    function selonRegles(r, s) {
        const limite = Date.now() - (r.inactifJours || 0) * 864e5;
        return s.favorites.filter((f) => {
            const m = String(f.mangaId), p = s.progress[m], note = (s.ratings[m] || {}).rating;
            return (!r.status?.length || r.status.includes((s.library[m] || {}).status || f.status || (p ? 'reading' : null)))
                && (!r.category || f.category === r.category)
                && (!r.source || f.source === r.source)
                && (!r.etiquette || (f.etiquettes || []).includes(r.etiquette))
                && (!r.minRating || Number(note) >= r.minRating * 2)   // étoiles sur 5, notes gardées sur 10
                && (!r.inactifJours || !p?.updatedAt || new Date(p.updatedAt).getTime() < limite)
                && (!r.nonLusMin || Number(f.unreadCount) >= r.nonLusMin);
        }).sort((a, b) => new Date(b.addedAt || 0) - new Date(a.addedAt || 0)).slice(0, 500)
            .map((f) => ({ id: String(f.mangaId), source: f.source || null, title: f.title || null, cover: f.cover || null }));
    }
    const remplir = (listes, s) => listes.map((l) => {
        if (!l.rules) return l;
        const items = selonRegles(l.rules, s);
        return { ...l, smart: true, items, mangaIds: items.map((x) => x.id) };
    });

    function repondre(method, seg, corps, s, ecrire) {
        const id = seg[seg.length - 1];
        if (method === 'GET' && seg[0] === 'lists' && seg.length === 2) return lire(decodeURIComponent(id), s, ecrire);
        if (method === 'POST' && seg[2] === 'apercu') return { items: selonRegles(corps?.rules || {}, s) };
        if (method === 'POST' && seg[1] === 'lists') return copier(corps || {}, s, ecrire);
        if (seg[1] !== 'listes-suivies') return window.INKO_MOI_LOCAL.ABSENT;
        if (method === 'GET') return suivies(s).map((l) => ({ id: l.id, name: l.name, description: l.description, owner: l.owner, items: l.total, couvertures: l.items.slice(0, 5) }));
        if (method === 'PUT') return suivre(decodeURIComponent(id), s, ecrire);
        if (method !== 'DELETE') return window.INKO_MOI_LOCAL.ABSENT;
        s.listesSuivies = suivies(s).filter((l) => l.id !== decodeURIComponent(id));
        ecrire();
        return { suivie: false };
    }

    /** « Suivre une liste » : coller le lien reçu, et la voir avant de décider. */
    async function ouvrir() {
        const { MH } = window;
        const lu = await MH.prompt('Colle le lien reçu. La liste s’ouvre, et tu peux la suivre ou la copier chez toi.', {
            title: 'Ouvrir une liste partagée', placeholder: 'https://…/liste.html?id=12', okText: 'Ouvrir',
        });
        if (lu === null || lu === undefined) return;
        const lien = adresse(lu);
        if (lien) location.href = `liste.html?id=${encodeURIComponent(lien)}`;
        else MH.toast('Ce n’est pas le lien d’une liste d’Inko.');
    }

    window.InkoListesSeul = { repondre, adresse, ouvrir, remplir };
})();
