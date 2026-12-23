// tomes-page.js — la collection papier : tout ce qu'on a sur l'étagère (BIB-17)
(function () {
    'use strict';
    const MH = window.MH;
    let series = [], filtre = 'tout';
    const $ = (id) => document.getElementById(id);
    const repli = (s) => MH.placeholderCover(s.mangaId);
    const titreDe = (s) => s.title || s.mangaId;
    const lien = (s) => `serie.html?id=${encodeURIComponent(s.mangaId)}&source=${encodeURIComponent(s.source || '')}`;
    const coll = new Intl.Collator('fr', { sensitivity: 'base', numeric: true });
    const prets = () => series.flatMap((s) => s.tomes.filter((t) => t.preteA).map((t) => ({ s, t }))).sort((a, b) => String(a.t.preteLe).localeCompare(String(b.t.preteLe)));

    function chiffres() {
        const { nb, prix } = MH.tomes, tomes = series.flatMap((s) => s.tomes), total = tomes.reduce((n, t) => n + (t.prix || 0), 0), p = prets().length;
        const incompletes = series.filter((s) => MH.tomes.manquants(s).length).length;
        $('cpResume').innerHTML = tomes.length ? MH.tomes.morceaux([nb(tomes.length, 'tome'), nb(series.length, 'série'), total ? prix(total) : '']).toString() : '';
        $('cpAjouter').hidden = !tomes.length;
        const f = $('cpFiltres'), utiles = incompletes || p;
        f.hidden = !utiles;
        if ((filtre === 'prets' && !p) || (filtre === 'manque' && !incompletes)) filtre = 'tout';
        f.innerHTML = MH.html`${[['tout', 'Tout', series.length], ['manque', 'À compléter', incompletes], ['prets', 'Prêtés', p]].filter(([k, , n]) => n || k === 'tout')
            .map(([k, l, n]) => MH.html`<button type="button" class="puce" data-filtre="${k}" aria-pressed="${filtre === k ? 'true' : 'false'}">${l} ${n}</button>`)}`.toString();
    }

    function peindre() {
        chiffres();
        const zone = $('cpListe');
        if (!series.length) {
            MH.poserEtatVide(zone, { signe: ['棚', 40], titre: 'Aucun tome dans ta collection', texte: 'Ajoute les volumes que tu as chez toi : tu verras ceux qui manquent et ceux que tu as prêtés.',
                actions: [{ libelle: 'Ajouter un tome', onClick: () => ajouter() }] });
            return;
        }
        if (filtre === 'prets') {
            zone.innerHTML = MH.html`<ul class="cp-prets">${prets().map(({ s, t }) => MH.html`<li class="cp-pret">
                <img class="df-couv" src="${MH.brut(MH.cover(s.cover, repli(s)))}" alt="" data-repli="${repli(s)}">
                <div><b>${`${titreDe(s)}, tome ${t.numero}`}</b><span>${t.preteLe ? `${t.preteA}, depuis le ${MH.tomes.jour(t.preteLe)}` : t.preteA}</span></div>
                <button type="button" class="btn btn-secondary btn-sm" data-rendu="${s.mangaId}" data-n="${t.numero}" aria-label="${`Rendu : ${titreDe(s)}, tome ${t.numero}`}">Rendu</button></li>`)}</ul>`.toString();
            return;
        }
        const l = series.filter((s) => filtre !== 'manque' || MH.tomes.manquants(s).length);
        const rangs = disposer(l);
        zone.innerHTML = MH.html`<ul class="cp-series">${l.map((s, i) => MH.html`<li class="cp-serie${rangs[i] ? ' longue' : ''}${finie(s) ? ' finie' : ''}" data-serie="${s.mangaId}">
            <a class="cp-couv" href="${lien(s)}" tabindex="-1" aria-hidden="true"><img src="${MH.brut(MH.cover(s.cover, repli(s)))}" alt="" loading="lazy" data-repli="${repli(s)}"></a>
            <div class="cp-corps"><h2 class="cp-titre"><a href="${lien(s)}">${titreDe(s)}</a></h2><p class="tome-resume">${MH.tomes.resume(s)}</p></div>
            <div class="cp-etagere"></div></li>`)}</ul>`.toString();
        zone.querySelectorAll('.cp-serie').forEach((li) => window.MHCouleur?.teinter(li, li.querySelector('img')));
        zone.querySelectorAll('.cp-serie').forEach((li, i) => MH.tomes.monter(li.querySelector('.cp-etagere'), l[i], (s) => {
            if (!s.tomes.length) { series = series.filter((x) => x !== s); peindre(); return; }
            li.querySelector('.tome-resume').innerHTML = MH.tomes.resume(s).toString();
            li.classList.toggle('finie', finie(s));
            chiffres();
        }));
    }
    const finie = (s) => !!s.total && !MH.tomes.manquants(s).length;
    /** Deux étagères par rang ; une longue, ou une seule en fin de rang, le prend en entier. */
    function disposer(l) {
        const longues = l.map((s) => Math.max(s.total || 0, ...s.tomes.map((t) => t.numero)) > 10);
        for (let i = 0; i < l.length; i++) {
            if (longues[i]) continue;
            if (i + 1 < l.length && !longues[i + 1]) i++;
            else longues[i] = true;
        }
        return longues;
    }

    /** Par le code-barres ou à la main : déjà là, on le dit ; sinon on le range. */
    async function ajouter() {
        const favs = await window.API.me.favorites().catch(() => []);
        const connues = [...series, ...favs.filter((f) => !series.some((s) => String(s.mangaId) === String(f.mangaId)))
            .map((f) => ({ mangaId: String(f.mangaId), source: f.source, title: f.perso?.title || f.title, cover: f.cover, total: null, tomes: [] }))];
        let choix = null;
        const { boite: form, fermer } = MH.fenetre(MH.html`<form class="mh-modal tome-modal" role="dialog" aria-modal="true" aria-labelledby="cpTitre">
            <div class="mh-modal-title" id="cpTitre">Ajouter un tome</div>
            <label class="list-modal-label" for="cpIsbn">ISBN, au dos du livre (facultatif)</label>${MH.tomes.champIsbn('cpIsbn', '')}
            <p class="cp-connu" role="status" hidden></p>
            <label class="list-modal-label" for="cpSerie">Série</label>
            <input type="search" id="cpSerie" class="list-modal-input" placeholder="Titre de la série" autocomplete="off">
            <div class="saga-trouvees" id="cpTrouvees"></div>
            <label class="list-modal-label" for="cpNumero">Numéro du tome</label>
            <input type="number" id="cpNumero" class="list-modal-input" min="0" max="999" required inputmode="numeric">
            <div class="mh-modal-actions"><button type="button" class="mh-modal-btn ghost" data-annuler>Fermer</button><button type="submit" class="mh-modal-btn primary" disabled>Ajouter</button></div></form>`, { fermerSurFond: false });
        const q = (x) => /** @type {any} */ (form.querySelector(x));
        const isbn = q('#cpIsbn'), champ = q('#cpSerie'), numero = q('#cpNumero'), connu = q('.cp-connu'), ok = q('[type=submit]');
        const choisir = (s) => {
            choix = s; champ.value = titreDe(s); q('#cpTrouvees').innerHTML = ''; ok.disabled = false;
            numero.value = MH.tomes.manquants(s)[0] || Math.max(0, ...s.tomes.map((t) => t.numero)) + 1;
        };
        const chercher = () => {
            const mot = champ.value.trim().toLowerCase();
            choix = null; ok.disabled = true;
            const l = mot ? connues.filter((s) => titreDe(s).toLowerCase().includes(mot)).slice(0, 5) : [];
            q('#cpTrouvees').innerHTML = mot && !l.length ? MH.html`<p class="saga-vide">Aucune série de ta bibliothèque ne porte ce titre. Suis-la d’abord.</p>`.toString()
                : MH.html`${l.map((s) => MH.html`<button type="button" class="saga-trouvee" data-choix="${s.mangaId}"><img class="df-couv" src="${MH.brut(MH.cover(s.cover, repli(s)))}" alt="" data-repli="${repli(s)}"><span>${titreDe(s)}</span></button>`)}`.toString();
        };
        const verifier = () => {
            const code = MH.tomes.isbn13(isbn.value), s = code && series.find((x) => x.tomes.some((t) => t.isbn === code)), t = s && s.tomes.find((x) => x.isbn === code);
            isbn.setAttribute('aria-invalid', String(isbn.value.replace(/\D/g, '').length >= 13 && !code));
            connu.hidden = !s;
            if (s) connu.textContent = `Tu l’as déjà : ${titreDe(s)}, tome ${t.numero}${t.preteA ? `, prêté à ${t.preteA}` : ''}.`;
        };
        MH.tomes.brancherCamera(form, isbn, () => { verifier(); if (connu.hidden) champ.focus(); });
        isbn.addEventListener('input', verifier);
        // Une douchette envoie Entrée après les chiffres : elle ne doit rien valider.
        isbn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (connu.hidden) champ.focus(); } });
        champ.addEventListener('input', chercher);
        champ.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); q('[data-choix]')?.click(); } });
        form.addEventListener('click', (e) => {
            const b = /** @type {HTMLElement} */ (e.target).closest('button');
            if (b?.dataset.choix) { choisir(connues.find((s) => String(s.mangaId) === b.dataset.choix)); numero.focus(); numero.select(); }
            if (b && 'annuler' in b.dataset) fermer();
        });
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const n = Number(numero.value), code = isbn.value.trim();
            if (code && !MH.tomes.isbn13(code)) { isbn.setAttribute('aria-invalid', 'true'); isbn.focus(); MH.toast('Cet ISBN n’est pas valide'); return; }
            if (!choix || (choix.tomes.some((t) => t.numero === n) && !code)) { if (choix) MH.toast(`Tu as déjà le tome ${n}`); return; }
            ok.disabled = true;
            try {
                await MH.tomes.envoyer(choix, { poser: [{ numero: n, ...(code ? { isbn: MH.tomes.isbn13(code) } : {}) }] });
                if (!series.includes(choix)) series = [...series, choix].sort((a, b) => coll.compare(titreDe(a), titreDe(b)));
                MH.toast(`${titreDe(choix)} : tome ${n} ajouté`);
                peindre();
                // Une pile de livres : la fenêtre reste ouverte, prête pour le suivant.
                choisir(choix); isbn.value = ''; verifier(); isbn.focus();
            } catch (err) { ok.disabled = false; MH.toastErreur(err); }
        });
    }

    document.addEventListener('DOMContentLoaded', async () => {
        MH.initPage('bibliotheque');
        const zone = $('cpListe');
        MH.squelette(zone, { n: 4, type: 'ligne' });
        $('cpAjouter').addEventListener('click', () => ajouter());
        $('cpFiltres').addEventListener('click', (e) => {
            const b = /** @type {HTMLElement} */ (e.target).closest('button');
            if (!b) return;
            filtre = b.dataset.filtre; peindre();
            /** @type {HTMLElement} */ (document.querySelector(`[data-filtre="${filtre}"]`))?.focus();
        });
        zone.addEventListener('click', async (e) => {
            const b = /** @type {HTMLButtonElement} */ (/** @type {HTMLElement} */ (e.target).closest('[data-rendu]'));
            if (!b) return;
            b.disabled = true;
            const s = series.find((x) => String(x.mangaId) === b.dataset.rendu), n = Number(b.dataset.n), t = s.tomes.find((x) => x.numero === n);
            try {
                await MH.tomes.envoyer(s, { poser: [{ numero: n, preteA: null }] });
                peindre();
                MH.annuler(`${titreDe(s)}, tome ${n} : rendu`, { surAnnulation: async () => { await MH.tomes.envoyer(s, { poser: [{ numero: n, preteA: t.preteA, preteLe: t.preteLe }] }); peindre(); } });
            } catch (err) { b.disabled = false; MH.toastErreur(err); }
        });
        await (window.API?.ready || Promise.resolve());
        if (!window.API.isLoggedIn()) { zone.innerHTML = MH.guestNotice(); return; }
        const charger = async () => {
            try { series = await window.API.me.tomes(); peindre(); } catch (e) { MH.poserEtatErreur(zone, e, { onRetry: charger }); }
        };
        charger();
    });
})();
