// ============================================================
// sources-liees.js — une série, plusieurs sources (BIB-09)
// ------------------------------------------------------------
// La série garde sa source, sa fiche et sa progression. Les sources qu'on lui a
// liées (`liees` du favori) font deux choses :
//   · elles ajoutent les chapitres que la sienne n'a pas, et leurs versions de
//     ceux qu'elle a ;
//   · elles prennent le relais, sans rien demander, quand elle ne répond plus.
// Un chapitre venu d'ailleurs porte sa provenance dans son identifiant,
// « @weebcentral~01J… » : api.js s'en sert pour demander ses pages au bon
// endroit. Même forme côté hub (server/lib/sources-liees.js).
// ============================================================
(function () {
    'use strict';
    const MH = window.MH = window.MH || /** @type {any} */ ({});
    const ATTENTE = 4000, ATTENTE_RELAIS = 15000;   // on n'attend longtemps que si la sienne est muette
    const nombre = (c) => { const n = parseFloat(c && c.chapter); return Number.isFinite(n) ? n : null; };

    /** « @source~id » → [source, id], ou null pour un chapitre de la source de la série. */
    const decoder = (id) => { const m = /^@([\w-]+)~([\s\S]+)$/.exec(String(id)); return m ? [m[1], m[2]] : null; };

    /** Les autres sources d'une série suivie, celles qu'on peut lire à sa place. */
    function de(source, mangaId) {
        const f = window.Storage?.getCachedLibrary?.()?.favs?.find((x) => String(x.mangaId) === String(mangaId) && (!x.source || x.source === source));
        const unite = (s) => MH.sourceUnit?.(s) || 'chapter';
        // Des tomes et des chapitres ne se numérotent pas pareil.
        return (f?.liees || []).filter((l) => l.source !== source && unite(l.source) === unite(source) && MH.isSourceEnabled?.(l.source) !== false);
    }

    const auPlus = (p, ms) => Promise.race([p, new Promise((_, non) => { setTimeout(() => non(new Error('délai dépassé')), ms); })]);

    /**
     * Les chapitres de la série et de ses autres sources, en une liste. Pure, testée.
     * @param {any[]|null} siens  null : sa source n'a pas répondu
     * @param {Array<{ source: string, chapitres: any[] }>} autres
     */
    function unir(siens, autres) {
        const out = (siens || []).slice(), rang = new Map();
        out.forEach((c, i) => { const n = nombre(c); if (n !== null && !rang.has(n)) rang.set(n, i); });
        let ajout = false;
        for (const { source, chapitres } of autres) {
            for (const brut of chapitres) {
                const n = nombre(brut);
                if (n === null) continue;
                const c = { ...brut, id: `@${source}~${brut.id}`, source, versions: undefined };
                if (!rang.has(n)) { rang.set(n, out.push(c) - 1); ajout = true; continue; }
                const hote = out[rang.get(n)];
                out[rang.get(n)] = { ...hote, versions: [...(hote.versions || [hote]), c] };
            }
        }
        // Rien d'ajouté : l'ordre de la source reste le sien.
        return ajout ? out.sort((a, b) => (nombre(b) ?? -Infinity) - (nombre(a) ?? -Infinity)) : out;
    }

    /** Autour de la demande normale : la réponse de la source, complétée ou remplacée par les autres. */
    async function chapitres(demande, source, mangaId, params) {
        const liens = de(source, mangaId);
        if (!liens.length) return demande;
        const autres = liens.map((l) => window.API.mangas.chaptersFor(l.source, l.id, params).then((r) => ({ source: l.source, chapitres: r.results || r.chapters || [] })));
        let r = null, panne = null;
        try { r = await demande; } catch (e) { panne = e; }
        const vide = !r || !(r.results || []).length;
        const recues = (await Promise.allSettled(autres.map((p) => auPlus(p, vide ? ATTENTE_RELAIS : ATTENTE)))).flatMap((x) => (x.status === 'fulfilled' ? [x.value] : []));
        const utiles = recues.filter((x) => x.chapitres.length);
        if (panne && !utiles.length) throw panne;
        const results = unir(r && r.results, utiles);
        return { ...(r || {}), results, total: results.length, ...(vide && utiles.length ? { relais: utiles[0].source } : {}) };
    }

    /** La fiche, lue chez une autre source quand la sienne se tait ; l'identifiant reste celui de la série. */
    async function fiche(demande, source, mangaId) {
        let m = null, panne = null;
        try { m = await demande; } catch (e) { panne = e; }
        if (m && String(m.title || '').trim()) return m;
        for (const l of de(source, mangaId)) {
            try {
                const autre = await window.API.mangas.getFrom(l.source, l.id);
                if (String(autre?.title || '').trim()) return { ...autre, id: mangaId, relais: l.source };
            } catch (e) { /* muette aussi : la suivante */ }
        }
        if (panne) throw panne;
        return m;
    }

    /**
     * La feuille « Sources de la série » : celle qu'elle suit, celles qui
     * l'aident, et de quoi en lier d'autres.
     * @param {{ manga: { id: string, title: string }, source: string, titre: string, liees: Array<{ source: string, id: string }>, surChangement: (liees: any[]) => void }} o
     */
    function gerer(o) {
        let liees = o.liees.slice(), trouvees = null;
        const boite = document.createElement('div');
        const nom = (s) => MH.sourceName?.(s) || s;
        function peindre() {
            boite.innerHTML = MH.html`<p class="sl-dit">Inko suit la première. Les autres ajoutent les chapitres qui lui manquent, et prennent le relais si elle ne répond plus.</p>
                <ul class="sl-liste">
                    <li><span class="sl-nom"><b>${nom(o.source)}</b><span>Source de la série</span></span></li>
                    ${liees.map((l) => MH.html`<li><span class="sl-nom"><b>${nom(l.source)}</b><span>${MH.isSourceEnabled?.(l.source) === false ? 'Désactivée' : 'Liée'}</span></span>
                        <button type="button" class="btn btn-ghost btn-sm" data-delier="${l.source}" aria-label="${`Délier ${nom(l.source)}`}">Délier</button></li>`)}
                </ul>
                <div class="sl-autres">${trouvees === null ? MH.html`<button type="button" class="btn btn-secondary btn-sm" data-chercher>Chercher sur mes autres sources</button>`
                    : trouvees === 'attente' ? '' : trouvees.length ? MH.html`<h3>Aussi disponible</h3><ul class="sl-liste">${trouvees.map((t) => MH.html`<li><span class="sl-nom"><b>${t.nom}</b><span>${`${t.c.total} chapitre${t.c.total > 1 ? 's' : ''}, jusqu’au ${t.c.dernier}`}</span></span>
                        <button type="button" class="btn btn-secondary btn-sm" data-lier="${t.source}" aria-label="${`Lier ${t.nom}`}">Lier</button></li>`)}</ul>`
                    : MH.html`<p role="status">Aucune autre source activée ne propose exactement ce titre.</p>`}</div>`.toString();
            if (trouvees === 'attente') MH.squelette(boite.querySelector('.sl-autres'), { n: 2, type: 'ligne' });
        }
        async function enregistrer(nouvelles) {
            const r = await window.API.me.definirSources(o.manga.id, nouvelles);
            liees = r.liees;
            peindre();
            o.surChangement(liees);
        }
        boite.addEventListener('click', async (e) => {
            const b = /** @type {HTMLButtonElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('button'));
            if (!b) return;
            const { lier, delier } = b.dataset;
            b.disabled = true;
            try {
                if (delier) await enregistrer(liees.filter((l) => l.source !== delier));
                else if (lier) {
                    const t = trouvees.find((x) => x.source === lier);
                    trouvees = trouvees.filter((x) => x !== t);
                    await enregistrer([...liees, { source: t.source, id: String(t.id) }]);
                } else {
                    trouvees = 'attente'; peindre();
                    await MH.charger('assets/js/serie-secours.js');
                    trouvees = (await window.MHSecours.chercher({ titre: o.titre, source: o.source, arret: null })).filter((t) => !liees.some((l) => l.source === t.source));
                    peindre();
                }
                boite.querySelector('button')?.focus({ preventScroll: true });
            } catch (err) { if (trouvees === 'attente') trouvees = null; peindre(); MH.toastErreur(err); }
        });
        peindre();
        MH.feuille({ titre: 'Sources de la série', hauteur: 'auto', contenu: boite });
    }

    if (window.API?.mangas) window.API.mangas._relais = { chapitres, fiche };
    MH.sourcesLiees = { decoder, de, unir, chapitres, fiche, gerer };
})();
