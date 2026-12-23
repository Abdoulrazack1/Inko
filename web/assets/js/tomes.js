// tomes.js — l'étagère d'une série : les volumes qu'on possède en vrai (BIB-17)
// ------------------------------------------------------------
// Un dos par tome, à la couleur de la couverture ; en pointillé quand il manque,
// au nom de l'emprunteur quand il est prêté. Toucher
// un dos vide le range ; toucher un dos plein ouvre sa fiche (prix, prêt, ISBN).
// Partagé par la fiche d'une série et la page « Collection papier ».
(function () {
    'use strict';
    const MH = window.MH;
    const aujourdhui = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
    const prix = (n) => new Intl.NumberFormat(MH.locale(), { style: 'currency', currency: 'EUR' }).format(n);
    const nb = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;
    const jour = (j) => MH.date(new Date(j + 'T12:00:00'));

    /** Les numéros qui manquent : jusqu'au total annoncé, sinon jusqu'au dernier possédé. */
    function manquants(s) {
        const a = new Set(s.tomes.map((t) => t.numero)), fin = Math.max(s.total || 0, ...a, 0), l = [];
        for (let n = 1; n <= fin; n++) if (!a.has(n)) l.push(n);
        return l;
    }
    /** 3, 7, 8, 9 → « 3, 7–9 » */
    function plages(l) {
        const r = [];
        for (const n of l) { const d = r[r.length - 1]; if (d && n === d[1] + 1) d[1] = n; else r.push([n, n]); }
        return r.map(([a, b]) => (a === b ? `${a}` : b === a + 1 ? `${a}, ${b}` : `${a}–${b}`)).join(', ');
    }
    /** Un morceau par balise : chacun se traduit seul. */
    const morceaux = (l) => MH.html`${l.filter(Boolean).map((x, i) => MH.html`${i ? ' · ' : ''}<span>${x}</span>`)}`;
    function resume(s) {
        const n = s.tomes.length, reste = manquants(s), prets = s.tomes.filter((t) => t.preteA).length;
        return morceaux([s.total ? `${n} sur ${s.total} tomes` : nb(n, 'tome'),
            reste.length ? (reste.length > 1 ? `manquent ${plages(reste)}` : `manque le ${reste[0]}`) : s.total ? 'série complète' : '',
            prets ? nb(prets, 'prêté') : '']);
    }

    /** ISBN-10 ou 13, tirets admis, rendu en ISBN-13 ; `null` si la clé est fausse. Même règle que le serveur. */
    function isbn13(v) {
        const s = String(v || '').replace(/[\s-]/g, '').toUpperCase();
        const cle = (d) => (10 - [...d].reduce((n, c, i) => n + Number(c) * (i % 2 ? 3 : 1), 0) % 10) % 10;
        if (/^97[89]\d{10}$/.test(s)) return cle(s.slice(0, 12)) === Number(s[12]) ? s : null;
        if (!/^\d{9}[\dX]$/.test(s) || [...s].reduce((n, c, i) => n + (c === 'X' ? 10 : Number(c)) * (10 - i), 0) % 11) return null;
        return '978' + s.slice(0, 9) + cle('978' + s.slice(0, 9));
    }

    const envoyer = (s, d) => window.API.me.modifierTomes(s.mangaId, { ...(s.source ? { source: s.source } : {}), ...(s.title ? { title: s.title } : {}), ...(s.cover ? { cover: s.cover } : {}), ...d })
        .then((r) => { s.tomes = r.tomes; s.total = r.total; return s; });

    /** Le code-barres au dos du livre. Rend l'ISBN lu, ou `null` si on renonce. */
    async function camera() {
        const formats = 'BarcodeDetector' in window ? await window.BarcodeDetector.getSupportedFormats().catch(() => []) : [];
        if (!formats.includes('ean_13') || !navigator.mediaDevices) throw new Error('Cet appareil ne sait pas lire les codes-barres. Tape les chiffres écrits dessous.');
        let flux;
        try { flux = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }); }
        catch (e) { throw new Error(e.name === 'NotAllowedError' ? 'L’accès à la caméra est refusé. Tape les chiffres écrits sous le code-barres.' : 'La caméra ne répond pas. Tape les chiffres écrits sous le code-barres.'); }
        const video = document.createElement('video');
        video.setAttribute('playsinline', ''); video.muted = true; video.srcObject = flux;
        const lecteur = new window.BarcodeDetector({ formats: ['ean_13'] });
        return new Promise((rendre) => {
            let lu = null;
            const { boite, fermer } = MH.fenetre(MH.html`<div class="mh-modal tome-camera" role="dialog" aria-modal="true" aria-label="Lire un code-barres">
                <p>Vise le code-barres au dos du livre.</p><div class="mh-modal-actions"><button type="button" class="mh-modal-btn ghost">Annuler</button></div></div>`,
            { surFermeture: () => { flux.getTracks().forEach((t) => t.stop()); rendre(lu); } });
            boite.prepend(video);
            boite.querySelector('button').addEventListener('click', () => fermer());
            video.play().catch(() => fermer());
            (async function chercher() {
                if (!video.isConnected) return;
                try {
                    const code = (await lecteur.detect(video)).map((c) => isbn13(c.rawValue)).find(Boolean);
                    if (code) { lu = code; MH.vibrer?.('succes'); fermer(); return; }
                } catch (e) { /* image pas encore prête : on retente */ }
                setTimeout(chercher, 150);
            })();
        });
    }
    /** Le bouton « Caméra » à côté d'un champ ISBN. */
    function brancherCamera(form, champ, surLecture) {
        form.querySelector('[data-camera]')?.addEventListener('click', async () => {
            try { const c = await camera(); if (c) { champ.value = c; surLecture?.(); } } catch (e) { MH.toast(e.message, 5000); }
        });
    }
    const champIsbn = (id, v) => MH.html`<div class="tome-isbn"><input type="text" id="${id}" class="list-modal-input" inputmode="numeric" autocomplete="off" maxlength="20" placeholder="978…" value="${v || ''}">
        <button type="button" class="mh-modal-btn ghost" data-camera>Caméra</button></div>`;

    /** La fiche d'un tome possédé. */
    function fiche(s, numero, surChangement) {
        const t = s.tomes.find((x) => x.numero === numero);
        const { boite: form, fermer } = MH.fenetre(MH.html`<form class="mh-modal tome-modal" role="dialog" aria-modal="true" aria-labelledby="tomeTitre">
            <div class="mh-modal-title" id="tomeTitre">${`Tome ${numero}`}</div>
            <div class="tome-champs">
                <label>Prix payé<input type="number" id="tomePrix" class="list-modal-input" min="0" max="99999" step="0.01" inputmode="decimal" placeholder="0,00 €" value="${t.prix ?? ''}"></label>
                <label>Acheté le<input type="date" id="tomeAchat" class="list-modal-input" max="${aujourdhui()}" value="${t.acheteLe || ''}"></label>
                <label>Prêté à<input type="text" id="tomePret" class="list-modal-input" maxlength="80" autocomplete="off" placeholder="Personne" value="${t.preteA || ''}"></label>
                <label>Prêté le<input type="date" id="tomePretLe" class="list-modal-input" max="${aujourdhui()}" value="${t.preteLe || ''}"></label>
            </div>
            <label class="list-modal-label" for="tomeIsbn">ISBN</label>${champIsbn('tomeIsbn', t.isbn)}
            <div class="mh-modal-actions">
                <button type="button" class="mh-modal-btn ghost" data-oter>Retirer</button>
                <button type="button" class="mh-modal-btn ghost" data-annuler>Annuler</button>
                <button type="submit" class="mh-modal-btn primary">Enregistrer</button></div></form>`);
        const v = (id) => /** @type {HTMLInputElement} */ (form.querySelector('#' + id));
        brancherCamera(form, v('tomeIsbn'));
        const pretLe = () => { v('tomePretLe').disabled = !v('tomePret').value.trim(); if (!v('tomePretLe').disabled && !v('tomePretLe').value) v('tomePretLe').value = aujourdhui(); };
        v('tomePret').addEventListener('input', pretLe);
        v('tomePretLe').disabled = !t.preteA;
        const agir = async (d, mot) => { try { await envoyer(s, d); fermer(); MH.toast(mot); surChangement(); } catch (e) { MH.toastErreur(e); } };
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            const isbn = v('tomeIsbn').value.trim();
            v('tomeIsbn').setAttribute('aria-invalid', String(!!isbn && !isbn13(isbn)));
            if (isbn && !isbn13(isbn)) { v('tomeIsbn').focus(); MH.toast('Cet ISBN n’est pas valide'); return; }
            agir({ poser: [{ numero, prix: v('tomePrix').value === '' ? null : Number(v('tomePrix').value), acheteLe: v('tomeAchat').value || null,
                preteA: v('tomePret').value.trim() || null, preteLe: v('tomePret').value.trim() ? v('tomePretLe').value || null : null, isbn: isbn ? isbn13(isbn) : null }] }, 'Tome enregistré');
        });
        form.querySelector('[data-annuler]').addEventListener('click', () => fermer());
        form.querySelector('[data-oter]').addEventListener('click', () => agir({ oter: [numero] }, `Tome ${numero} retiré de ta collection`));
        return form;
    }

    /** Plusieurs tomes d'un coup, et combien il en existe. */
    function ajouter(s, surChangement) {
        const premier = manquants(s)[0] || Math.max(0, ...s.tomes.map((t) => t.numero)) + 1;
        const { boite: form, fermer } = MH.fenetre(MH.html`<form class="mh-modal tome-modal" role="dialog" aria-modal="true" aria-labelledby="tomesTitre">
            <div class="mh-modal-title" id="tomesTitre">Mes tomes</div>
            <div class="tome-champs">
                <label>Du tome<input type="number" id="tomesDe" class="list-modal-input" min="0" max="999" required inputmode="numeric" value="${premier}"></label>
                <label>Au tome<input type="number" id="tomesA" class="list-modal-input" min="0" max="999" required inputmode="numeric" value="${premier}"></label>
                <label>Prix de chacun<input type="number" id="tomesPrix" class="list-modal-input" min="0" max="99999" step="0.01" inputmode="decimal" placeholder="0,00 €"></label>
                <label>Tomes parus<input type="number" id="tomesTotal" class="list-modal-input" min="1" max="999" inputmode="numeric" placeholder="Inconnu" value="${s.total || ''}"></label>
            </div>
            <p class="tome-aide">« Tomes parus » sert à montrer ceux qui te manquent.</p>
            <div class="mh-modal-actions"><button type="button" class="mh-modal-btn ghost" data-annuler>Annuler</button><button type="submit" class="mh-modal-btn primary">Ajouter</button></div></form>`);
        const v = (id) => /** @type {HTMLInputElement} */ (form.querySelector('#' + id));
        form.querySelector('[data-annuler]').addEventListener('click', () => fermer());
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const de = Math.min(+v('tomesDe').value, +v('tomesA').value), a = Math.max(+v('tomesDe').value, +v('tomesA').value), p = v('tomesPrix').value;
            const poser = Array.from({ length: a - de + 1 }, (_, i) => ({ numero: de + i, ...(p === '' ? {} : { prix: Number(p) }) }));
            const total = +v('tomesTotal').value || null;
            try { await envoyer(s, { poser, ...(total !== s.total ? { total } : {}) }); fermer(); MH.toast(poser.length > 1 ? `${poser.length} tomes ajoutés` : `Tome ${de} ajouté`); surChangement(); } catch (err) { MH.toastErreur(err); }
        });
        v('tomesA').focus(); v('tomesA').select();
    }

    /** L'étagère : un bouton par tome. */
    function etagere(s) {
        const a = new Map(s.tomes.map((t) => [t.numero, t])), fin = Math.max(s.total || 0, ...a.keys(), 0);
        const l = [...(a.has(0) ? [0] : []), ...Array.from({ length: fin }, (_, i) => i + 1)];
        return MH.html`<div class="tome-etagere" role="group" aria-label="Tomes">${l.map((n) => {
            const t = a.get(n);
            return MH.html`<button type="button" class="tome-dos${t ? ' la' : ''}${t?.preteA ? ' prete' : ''}" data-tome="${n}" data-a="${t?.preteA || ''}" aria-label="${`Tome ${n} : ${t ? (t.preteA ? `prêté à ${t.preteA}` : 'dans ta collection') : 'manquant'}`}">${n}</button>`;
        })}<button type="button" class="tome-dos plus" data-tomes-ajouter aria-label="Ajouter des tomes">${MH.brut(MH.icon('plus', 18))}</button></div>`;
    }
    /** Pose l'étagère dans `zone` et l'écoute. `surChangement` après chaque geste. */
    function monter(zone, s, surChangement) {
        const peindre = (foyer) => {
            zone.innerHTML = etagere(s).toString();
            if (foyer != null) /** @type {HTMLElement} */ (zone.querySelector(`[data-tome="${foyer}"]`))?.focus({ preventScroll: true });
        };
        const change = (n) => { if (s.tomes.length) peindre(n); surChangement?.(s); };
        zone.onclick = async (e) => {
            const b = /** @type {HTMLButtonElement} */ (/** @type {HTMLElement} */ (e.target).closest('.tome-dos'));
            if (!b) return;
            if ('tomesAjouter' in b.dataset) { ajouter(s, () => change()); return; }
            const n = Number(b.dataset.tome);
            if (s.tomes.some((t) => t.numero === n)) { fiche(s, n, () => change(n)); return; }
            b.disabled = true;
            try { await envoyer(s, { poser: [{ numero: n }] }); MH.vibrer?.('leger'); MH.toast(`Tome ${n} ajouté`); change(n); } catch (err) { b.disabled = false; MH.toastErreur(err); }
        };
        peindre();
    }

    /** Sur la fiche d'une série. */
    async function monterFiche(bloc, serie) {
        const s = { ...await window.API.me.tomesSerie(serie.mangaId), ...serie };
        const peindre = () => {
            bloc.hidden = false;
            bloc.innerHTML = MH.html`<div class="chapters-block-header"><h2 class="chapters-block-title">Mes tomes papier</h2>
                ${s.tomes.length ? MH.html`<a class="section-link" href="tomes.html">Toute ma collection</a>` : MH.html`<button type="button" class="section-link" data-commencer>J’ai des tomes</button>`}</div>
                ${s.tomes.length ? MH.html`<p class="tome-resume">${resume(s)}</p><div data-etagere></div>` : ''}`.toString();
            bloc.querySelector('[data-commencer]')?.addEventListener('click', () => ajouter(s, peindre));
            const z = /** @type {HTMLElement} */ (bloc.querySelector('[data-etagere]'));
            if (z) monter(z, s, () => { if (!s.tomes.length) return peindre(); bloc.querySelector('.tome-resume').innerHTML = resume(s).toString(); });
        };
        peindre();
        window.MHCouleur?.teinter(bloc, document.querySelector('.serie-cover img'));
    }

    MH.tomes = { nb, morceaux, manquants, plages, resume, isbn13, prix, jour, envoyer, ajouter, fiche, monter, monterFiche, brancherCamera, champIsbn };
})();
