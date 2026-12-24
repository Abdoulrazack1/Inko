// ============================================================
// personnages.js — le carnet des personnages d'un roman (ROM-17)
// ------------------------------------------------------------
// « C'est qui, déjà ? » Au chapitre 200 d'un roman, un nom revient qu'on a
// croisé au chapitre 12. Le carnet répond avec la phrase où on l'a lu la
// première fois et celle de la dernière, comme l'index au dos d'un livre.
//
//  · les noms sont relevés sur l'appareil (noms-du-texte.js) ; rien ne part ;
//  · un chapitre est relevé quand on l'ouvre, pas avant ;
//  · on ne montre que ce qui précède la ligne qu'on lit : ni un chapitre
//    d'après, ni la fin de celui-ci ;
//  · ce qu'on corrige (un type, une note, deux noms pour une personne) suit le
//    compte, dans la préférence `carnetPersonnages`.
// ============================================================
(function () {
    'use strict';
    const MH = window.MH;
    const VERSION = 1, GARDES = 3000, AVANT_MAX = 200, PAUSE = 400;
    const CLE = 'carnetPersonnages';
    const TYPES = [['personnage', 'Personnages', 'Personnage'], ['lieu', 'Lieux', 'Lieu'], ['autre', 'Autres', 'Autre']];

    // ── Les relevés, sur l'appareil ──────────────────────────
    let base = null;
    const ouvrirBase = () => (base ||= new Promise((ok, non) => {
        const r = indexedDB.open('inko-personnages', 1);
        r.onupgradeneeded = () => {
            const s = r.result.createObjectStore('chapitres', { keyPath: 'cle' });
            s.createIndex('serie', 'serie');
            s.createIndex('quand', 'quand');
        };
        r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); base = null; }; ok(r.result); };
        r.onerror = () => { base = null; non(r.error); };
    }));
    const attendre = (r) => new Promise((ok, non) => { r.onsuccess = () => ok(r.result); r.onerror = () => non(r.error); });
    const magasin = async (mode) => (await ouvrirBase()).transaction('chapitres', mode).objectStore('chapitres');
    async function lire(serie) {
        try { return (await attendre((await magasin('readonly')).index('serie').getAll(serie))).filter((c) => c.v === VERSION); } catch (e) { return []; }
    }
    async function garder(fiche) {
        try {
            const s = await magasin('readwrite');
            await attendre(s.put(fiche));
            const trop = (await attendre(s.count())) - GARDES;
            if (trop > 0) for (const k of await attendre(s.index('quand').getAllKeys(null, trop))) s.delete(k);
        } catch (e) { /* stockage refusé : le chapitre ouvert se relève quand même */ }
    }

    // ── Ce qu'on a corrigé ───────────────────────────────────
    // Rangé en texte, comme les remplacements : le hub fusionne les objets, et
    // une correction retirée y reviendrait.
    const interdite = (k) => k === '__proto__' || k === 'constructor' || k === 'prototype';
    /** La table refaite avec `k` → `v`, ou sans `k` quand `v` est vide. */
    const avec = (table, k, v) => Object.fromEntries([...Object.entries(table).filter(([c]) => c !== k), ...(v && Object.keys(v).length && !interdite(k) ? [[k, v]] : [])]);
    let ecritures = 0, recu = null;
    function lireTout() {
        try { const o = JSON.parse(window.Storage?.getPref?.(CLE) || '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch (e) { return {}; }
    }
    const corrections = (serie) => new Map(Object.entries(lireTout())).get(serie) || {};
    function corriger(serie, nom, quoi) {
        const s = corrections(serie), avant = new Map(Object.entries(s)).get(nom);
        const c = Object.fromEntries(Object.entries({ ...avant, ...quoi }).filter(([, v]) => v));
        const texte = JSON.stringify(avec(lireTout(), serie, avec(s, nom, c)));
        ecritures++;
        window.Storage?.setPref?.(CLE, texte);
        if (window.API?.isLoggedIn?.()) window.API.me.saveSettings({ [CLE]: texte }).catch(() => { /* l'appareil les garde */ });
    }
    /** Ce qui a été corrigé sur un autre appareil ; une correction faite entre-temps gagne. */
    const recevoir = () => (recu ||= (async () => {
        if (!window.API?.isLoggedIn?.()) return;
        const avant = ecritures;
        try {
            const v = (await window.API.me.settings())?.[CLE];
            if (ecritures === avant && typeof v === 'string') window.Storage?.setPref?.(CLE, v);
        } catch (e) { recu = null; }
    })());

    const plat = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
    /** Celui qu'on cherche, par son nom ou l'une de ses formes ; un « d' » ou un « 's » en trop ne gêne pas. */
    function trouver(liste, nom) {
        const n = plat(nom).replace(/^[^\p{L}]+|[^\p{L}\p{N}]+$/gu, '').replace(/['’]s$/, '').replace(/^(?:d|l|qu|j|n|s|m|t|c)['’]/, '');
        if (!n) return null;
        return liste.find((x) => [x.nom, x.affiche, ...x.formes].some((f) => plat(f) === n))
            || (n.length > 2 && liste.find((x) => [x.nom, ...x.formes].some((f) => plat(f).split(' ').includes(n)))) || null;
    }
    /**
     * @param {{
     *   serie: () => string,
     *   chapitre: () => { id: string, rang: number, titre: string },
     *   precedents: () => { id: string, rang: number, titre: string }[],
     *   zone: () => HTMLElement|null,
     *   preparer: (id: string) => Promise<HTMLElement>,
     *   langue: () => string,
     *   prive: () => boolean,
     *   aller: (id: string, paragraphe: number) => void,
     *   visible: (el: HTMLElement) => boolean,
     * }} o  `preparer` rend le texte d'un autre chapitre, hors de la page.
     */
    function creer(o) {
        const paragraphes = (zone) => window.MHVoix.blocs(zone).filter((b) => !/^H\d$/.test(b.tagName));
        const relever = (blocs) => window.MHNoms.relever(blocs.map((b) => (b.textContent || '').trim()), o.langue(),
            Object.entries(corrections(o.serie())).filter(([, c]) => c.ajoute).map(([n]) => n));
        const fiche = (c, noms) => ({ cle: `${o.serie()}/${c.id}`, serie: o.serie(), id: c.id, rang: c.rang, titre: c.titre, v: VERSION, quand: Date.now(), noms });

        /** Relève le chapitre ouvert. En lecture privée, rien ne s'écrit. */
        async function noter() {
            const zone = o.zone();
            if (zone && !o.prive()) await garder(fiche(o.chapitre(), relever(paragraphes(zone))));
        }
        /** Les fiches lues jusqu'ici, et ce chapitre jusqu'à la ligne à l'écran. */
        async function jusquIci() {
            const c = o.chapitre(), zone = o.zone();
            const avant = (await lire(o.serie())).filter((x) => x.rang < c.rang && x.id !== c.id);
            if (zone) {
                const blocs = paragraphes(zone);
                let n = blocs.length;
                while (n > 1 && !o.visible(blocs[n - 1])) n--;
                avant.push(fiche(c, relever(blocs.slice(0, n))));
            }
            return avant.sort((a, b) => a.rang - b.rang);
        }

        /** @param {string} [demande] un nom choisi dans le texte */
        async function ouvrir(demande) {
            const { charger, feuille, icon, html, brut } = MH;
            await charger('assets/js/feuille.js');
            await Promise.race([recevoir(), new Promise((r) => setTimeout(r, 1000))]);
            let fiches = await jusquIci(), liste = window.MHNoms.reunir(fiches, corrections(o.serie()));
            let type = 'personnage', vu = null, stop = false, dernier = '';
            const corps = document.createElement('div');
            corps.className = 'carnet';
            const f = feuille({ titre: 'Personnages', sansTete: true, hauteur: 'filtres', contenu: corps, onFermeture: () => { stop = true; } });
            const recompter = () => { liste = window.MHNoms.reunir(fiches, corrections(o.serie())); };
            const manquants = () => { const la = new Set(fiches.map((x) => x.id)); return o.precedents().filter((c) => !la.has(c.id)).slice(-AVANT_MAX); };
            const chap = (x) => x.titre;

            // ── La liste : un index, comme au dos d'un livre ──
            function peindreListe() {
                vu = null;
                const comptes = TYPES.map(([t, nom]) => [t, nom, liste.filter((x) => x.type === t).length]).filter((x) => x[2]);
                if (comptes.length && !comptes.some(([t]) => t === type)) type = comptes[0][0];
                const reste = manquants().length;
                corps.innerHTML = html`<header class="carnet-tete"><h2>Personnages</h2>${comptes.length > 1 ? html`<div class="carnet-types" role="group" aria-label="Montrer">${comptes.map(([t, nom, n]) =>
                    html`<button type="button" class="puce" data-type="${t}" aria-pressed="${String(t === type)}">${nom} <small>${n}</small></button>`)}</div>` : ''}</header>
                    ${liste.length ? html`<ul class="carnet-liste">${liste.filter((x) => x.type === type).map((x) => html`<li><button type="button" data-nom="${x.nom}">
                        <b data-no-i18n>${x.affiche}</b><span class="carnet-ou" data-no-i18n>${chap(x.dernier)}</span>
                        <span class="carnet-phrase" data-no-i18n>${x.note || x.premier.premier[1]}</span></button></li>`)}</ul>`
                        : html`<p class="carnet-vide">Aucun nom relevé pour l’instant. Le carnet se remplit au fil de ta lecture.</p>`}
                    ${reste ? html`<div class="carnet-avant"><p>${reste === 1 ? 'Un chapitre d’avant n’a pas encore été relevé.' : `${reste} chapitres d’avant n’ont pas encore été relevés.`}</p>
                        <button type="button" class="btn btn-secondary" data-parcourir>${reste === 1 ? 'Le parcourir' : 'Les parcourir'}</button></div>` : ''}`;
                f.corps.scrollTop = 0;
                if (dernier) [...corps.querySelectorAll('[data-nom]')].find((b) => /** @type {HTMLElement} */ (b).dataset.nom === dernier)?.focus();
            }

            // ── Une fiche ────────────────────────────────────
            /** Les chapitres relevés, et combien de fois le nom y est : au plus 40 traits. */
            function bande(x) {
                const la = new Map(x.chapitres.map((c) => [c.id, c.n])), par = Math.ceil(fiches.length / 40), traits = [];
                for (let i = 0; i < fiches.length; i += par) traits.push(fiches.slice(i, i + par).reduce((s, c) => s + (la.get(c.id) || 0), 0));
                const haut = Math.max(...traits);
                const b = document.createElement('div');
                b.className = 'carnet-bande';
                b.setAttribute('aria-hidden', 'true');
                for (const n of traits) {
                    const t = document.createElement('i');
                    if (n) t.style.height = Math.max(18, Math.round(100 * Math.sqrt(n / haut))) + '%';
                    b.append(t);
                }
                return b;
            }
            const extrait = (libelle, c, [p, phrase]) => html`<button type="button" class="carnet-extrait" data-aller="${c.id}" data-p="${p}"><small>${libelle} · <span data-no-i18n>${chap(c)}</span></small><span data-no-i18n>${phrase}</span></button>`;
            function peindreFiche(x) {
                vu = x; dernier = x.nom;
                const meme = x.premier === x.dernier && x.n === 1;
                corps.innerHTML = html`<header class="carnet-tete"><button type="button" class="carnet-retour" data-retour aria-label="Retour à la liste">${brut(icon('gauche', 18))}</button><h2 data-no-i18n tabindex="-1">${x.affiche}</h2></header>
                    ${x.formes.length ? html`<p class="carnet-formes">Aussi : <span data-no-i18n>${x.formes.slice(0, 6).join(', ')}</span></p>` : ''}
                    <label class="carnet-note"><span>Ma note</span><textarea class="champ" rows="2" maxlength="300" placeholder="Qui c’est, ce qu’il faut retenir…"></textarea></label>
                    <div class="carnet-extraits">${extrait(meme ? 'La seule fois' : 'La première fois', x.premier, x.premier.premier)}${meme ? '' : extrait('La dernière fois', x.dernier, x.dernier.dernier)}</div>
                    ${fiches.length > 1 ? html`<figure class="carnet-presence"><figcaption>${`Dans ${x.chapitres.length} des ${fiches.length} chapitres relevés`}</figcaption></figure>` : ''}
                    <div class="carnet-types" role="group" aria-label="C’est">${TYPES.map(([t, , nom]) => html`<button type="button" class="puce" data-ranger="${t}" aria-pressed="${String(t === x.type)}">${nom}</button>`)}</div>
                    <div class="carnet-gestes">${liste.length > 1 ? html`<label><span>La même personne que</span><select class="champ" data-meme><option value="">Choisir…</option>${liste.filter((y) => y !== x && y.type === x.type).slice(0, 80).map((y) => html`<option value="${y.nom}" data-no-i18n>${y.affiche}</option>`)}</select></label>` : ''}
                        ${x.formes.some((n) => corrections(o.serie())[n]?.avec) ? html`<button type="button" class="btn btn-secondary" data-separer>Séparer les noms réunis</button>` : ''}
                        <button type="button" class="btn btn-secondary" data-retirer>Retirer du carnet</button></div>`;
                if (fiches.length > 1) corps.querySelector('.carnet-presence')?.prepend(bande(x));
                const champ = /** @type {HTMLTextAreaElement} */ (corps.querySelector('textarea'));
                champ.value = x.note;
                champ.addEventListener('change', () => { x.note = champ.value.trim(); corriger(o.serie(), x.nom, { note: x.note }); recompter(); });
                f.corps.scrollTop = 0;
                corps.querySelector('h2')?.focus({ preventScroll: true });
            }
            /** Le nom choisi n'est pas dans le carnet : on le dit, et on propose de l'y mettre. */
            function peindreInconnu(nom) {
                corps.innerHTML = html`<header class="carnet-tete"><button type="button" class="carnet-retour" data-retour aria-label="Retour à la liste">${brut(icon('gauche', 18))}</button><h2 data-no-i18n tabindex="-1">${nom}</h2></header>
                    <p class="carnet-vide">Ce nom n’est pas encore dans le carnet : tu le croises peut-être pour la première fois.</p>
                    <div class="carnet-gestes"><button type="button" class="btn btn-primary" data-ajouter="${nom}">L’ajouter</button></div>`;
            }

            /** Les chapitres d'avant, un par un : la source n'est pas pressée. */
            async function parcourir(bouton) {
                const l = manquants(), texte = bouton.previousElementSibling;
                bouton.disabled = true;
                let faits = 0, rates = 0;
                for (const c of l) {
                    if (stop) return;
                    texte.textContent = `Chapitre ${faits + rates + 1} sur ${l.length}…`;
                    try {
                        const x = fiche(c, relever(paragraphes(await o.preparer(c.id))));
                        if (!o.prive()) await garder(x);
                        fiches.push(x); faits++;
                    } catch (e) { if (++rates > 2 && !faits) break; }
                    await new Promise((r) => setTimeout(r, PAUSE));
                }
                if (stop) return;
                fiches.sort((a, b) => a.rang - b.rang);
                recompter();
                if (!vu) peindreListe();
                MH.toast?.(faits ? (faits === 1 ? '1 chapitre relevé' : `${faits} chapitres relevés`) : 'La source ne répond pas. Réessaie plus tard.');
            }

            corps.addEventListener('click', (e) => {
                const b = /** @type {HTMLButtonElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('button'));
                if (!b) return;
                const d = b.dataset, s = o.serie();
                if (d.type) { type = d.type; dernier = ''; peindreListe(); /** @type {HTMLElement|null} */ (corps.querySelector(`[data-type="${type}"]`))?.focus(); }
                else if (d.nom) { const x = liste.find((y) => y.nom === d.nom); if (x) peindreFiche(x); }
                else if ('retour' in d) peindreListe();
                else if (d.aller) { f.fermer(); o.aller(d.aller, Number(d.p)); }
                else if ('parcourir' in d) parcourir(b);
                else if (d.ranger && vu) {
                    corriger(s, vu.nom, { type: d.ranger });
                    recompter();
                    type = d.ranger;
                    const x = trouver(liste, vu.nom);
                    if (x) { peindreFiche(x); /** @type {HTMLElement|null} */ (corps.querySelector(`[data-ranger="${type}"]`))?.focus(); }
                } else if ('separer' in d && vu) {
                    for (const n of vu.formes) if (corrections(s)[n]?.avec) corriger(s, n, { avec: '' });
                    recompter(); peindreListe();
                } else if ('retirer' in d && vu) {
                    const { nom, affiche } = vu;
                    corriger(s, nom, { cache: true });
                    dernier = ''; recompter(); peindreListe();
                    const annuler = () => { corriger(s, nom, { cache: false }); if (!stop) { recompter(); peindreListe(); } };
                    MH.bandeau(`« ${affiche} » retiré du carnet`, { action: 'Annuler', duree: 8000, onAction: annuler });
                } else if (d.ajouter) {
                    corriger(s, d.ajouter, { ajoute: true, type: 'personnage', cache: false });
                    noter();
                    jusquIci().then((l) => { fiches = l; recompter(); const x = trouver(liste, d.ajouter); if (x) peindreFiche(x); else peindreListe(); });
                }
            });
            corps.addEventListener('change', (e) => {
                const c = /** @type {HTMLSelectElement} */ (e.target);
                if (!('meme' in c.dataset) || !c.value || !vu) return;
                // La note écrite des deux côtés ne se perd pas.
                const notes = [corrections(o.serie())[c.value]?.note, vu.note].filter(Boolean).join('\n');
                corriger(o.serie(), vu.nom, { avec: c.value });
                if (notes) corriger(o.serie(), c.value, { note: notes.slice(0, 300) });
                recompter();
                const x = trouver(liste, c.value);
                if (x) peindreFiche(x);
            });

            const trouve = demande && trouver(liste, demande);
            if (trouve) peindreFiche(trouve); else if (demande) peindreInconnu(demande.trim()); else peindreListe();
        }
        return { noter, ouvrir };
    }

    window.MHPersonnages = { creer, trouver };
})();
