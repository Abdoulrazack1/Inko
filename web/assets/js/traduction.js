// traduction.js — ROM-16 : un chapitre traduit, à côté de l'original
// ------------------------------------------------------------
// Deux façons de traduire, dans cet ordre : le moteur du hub, que
// l'administrateur installe chez lui (server/lib/moteurs.js), ou celui que le
// navigateur porte déjà, sur l'appareil. Le texte ne part ailleurs que si le
// moteur du hub est ailleurs, et seulement après un accord donné ici.
//
// L'original n'est jamais remplacé : chaque paragraphe traduit est posé après
// le sien, dans un bloc à part que la recherche de passages, les surlignages
// et la voix savent ignorer. On retire les blocs, et la page est comme avant.
//
// Ce qu'on lit d'abord se traduit d'abord, et un chapitre traduit reste sur
// l'appareil : il se rouvre sans moteur ni réseau.
(function () {
    'use strict';
    const MH = window.MH;
    const LANGUES = ['fr', 'en', 'es', 'de', 'it', 'pt', 'ja', 'ko', 'zh', 'ru'];
    const VUES = { cote: 'Côte à côte', dessous: 'Sous chaque paragraphe', seule: 'Traduction seule' };
    const LOT = 8, LOT_SIGNES = 2400, GARDES = 80;

    const pref = (k) => window.Storage?.getPref?.(k);
    const poser = (k, v) => window.Storage?.setPref?.(k, v);
    const courte = (l) => String(l || '').toLowerCase().split(/[-_]/)[0];
    const nomLangue = (c) => { try { return new Intl.DisplayNames([document.documentElement.lang || 'fr'], { type: 'language' }).of(c) || c; } catch (e) { return c; } };
    const interfaceLangue = () => courte(document.documentElement.lang) || 'fr';

    // ── Ce qui est déjà traduit, sur l'appareil ──────────────
    let base = null;
    const ouvrirBase = () => (base ||= new Promise((ok, non) => {
        const r = indexedDB.open('inko-traductions', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('chapitres', { keyPath: 'cle' }).createIndex('quand', 'quand');
        r.onsuccess = () => ok(r.result);
        r.onerror = () => { base = null; non(r.error); };
    }));
    const attendre = (r) => new Promise((ok, non) => { r.onsuccess = () => ok(r.result); r.onerror = () => non(r.error); });
    async function relire(cle) {
        try { return new Map((await attendre((await ouvrirBase()).transaction('chapitres').objectStore('chapitres').get(cle)))?.textes || []); }
        catch (e) { return new Map(); }
    }
    async function garder(cle, textes) {
        try {
            const s = (await ouvrirBase()).transaction('chapitres', 'readwrite').objectStore('chapitres');
            await attendre(s.put({ cle, quand: Date.now(), textes: [...textes] }));
            const trop = (await attendre(s.count())) - GARDES;
            if (trop > 0) for (const k of await attendre(s.index('quand').getAllKeys(null, trop))) s.delete(k);
        } catch (e) { /* stockage refusé : on retraduira */ }
    }

    // ── Les moteurs ──────────────────────────────────────────
    let duHub = null;
    const hub = () => (duHub ||= window.API.isLoggedIn() ? window.API.moteurs.ouverts().then((m) => m.traduction).catch(() => { duHub = null; return null; }) : Promise.resolve(null));
    const codeHub = (langues, l) => langues.find((x) => x.code === l) || langues.find((x) => courte(x.code) === l);

    /** Celui qui sait aller de `de` à `vers` : { nom, ailleurs, traduire, telecharger? }, ou null. */
    async function moteur(de, vers) {
        const h = await hub(), source = h && codeHub(h.langues, de), cible = h && codeHub(h.langues, vers);
        if (source && cible && (!source.vers || source.vers.includes(cible.code))) {
            return { nom: 'hub', ailleurs: h.ailleurs, ensemble: 2, traduire: (textes) => window.API.moteurs.traduire({ de, vers, textes }).then((r) => r.textes) };
        }
        const T = window.Translator;
        if (!T?.availability) return null;
        const etat = await T.availability({ sourceLanguage: de, targetLanguage: vers }).catch(() => 'unavailable');
        if (etat === 'unavailable') return null;
        let pret = null;
        return {
            nom: 'navigateur', ailleurs: null, ensemble: 1, telecharger: etat !== 'available',
            async traduire(textes, avance) {
                pret ||= T.create({ sourceLanguage: de, targetLanguage: vers, monitor: (m) => m.addEventListener('downloadprogress', (e) => avance?.(e.loaded)) });
                const t = await pret.catch((e) => { pret = null; throw e; }), l = [];
                for (const x of textes) l.push(await t.translate(x));
                return l;
            },
        };
    }

    /**
     * @param {{
     *   zone: () => HTMLElement|null,
     *   langue: () => string,
     *   chapitre: () => { serie: string, id: string },
     *   pagine: () => boolean,
     *   replacer: () => void,
     * }} o  `replacer` remet la page des colonnes où elle était.
     */
    function creer(o) {
        let tour = 0, etat = null;     // { de, vers, faits, total, moteur }
        // Deux colonnes demandent de la place : ailleurs, la traduction passe dessous.
        const large = () => window.matchMedia('(min-width: 900px)').matches;
        const vue = () => { const v = pref('trad_vue') || 'cote'; return !VUES[v] || (v === 'cote' && !large()) ? 'dessous' : v; };
        const suivies = () => pref('trad_series') || {};

        // ── Poser et retirer ─────────────────────────────────
        const enveloppe = () => o.zone()?.parentElement;
        function appliquerVue() {
            const z = o.zone(), e = enveloppe();
            if (!z || !e) return;
            for (const v of Object.keys(VUES)) e.classList.toggle('trad-' + v, !!etat && v === vue());
            z.querySelectorAll('.nv-cote').forEach((x) => x.classList.remove('nv-cote'));
            if (etat && vue() === 'cote' && !o.pagine()) z.querySelectorAll('.nv-trad').forEach((t) => { if (!t.parentElement.matches('ul, ol')) t.parentElement.classList.add('nv-cote'); });
        }
        /** Change la page sans bouger ce qu'on lit : le premier paragraphe à l'écran y reste. */
        function sansBouger(changer) {
            if (o.pagine()) { changer(); o.replacer(); return; }
            const repere = [...(o.zone()?.querySelectorAll('.nv-orig, .nv-trad') || [])].find((x) => { const b = x.getBoundingClientRect(); return b.height && b.bottom > 72; });
            const avant = repere?.getBoundingClientRect().top;
            const h = document.documentElement;
            h.classList.add('nv-ancre');
            changer();
            if (repere?.getClientRects().length && window.scrollY > 0) window.scrollBy({ top: repere.getBoundingClientRect().top - avant, behavior: 'instant' });
            requestAnimationFrame(() => h.classList.remove('nv-ancre'));
        }
        function posee(bloc, texte, vers) {
            const suivant = bloc.nextElementSibling;
            const t = suivant?.classList.contains('nv-trad') ? suivant : document.createElement(bloc.matches('li') ? 'li' : 'div');
            t.className = 'nv-trad' + (/^H\d$/.test(bloc.tagName) ? ' titre' : '');
            t.lang = vers;
            t.setAttribute('data-no-i18n', '');
            t.textContent = texte;
            if (t !== suivant) bloc.after(t);
        }
        function retirer() {
            tour++;
            etat = null;
            const z = o.zone();
            document.getElementById('nvTradBarre')?.remove();
            if (!z) return;
            sansBouger(() => {
                z.querySelectorAll('.nv-trad').forEach((t) => t.remove());
                z.querySelectorAll('.nv-orig').forEach((t) => t.classList.remove('nv-orig'));
                appliquerVue();
            });
        }

        // ── La ligne d'état, au-dessus du texte ──────────────
        function barre(message = '', erreur = false) {
            const e = enveloppe();
            if (!e || !etat) return;
            let b = document.getElementById('nvTradBarre');
            if (!b) {
                b = document.createElement('div');
                b.id = 'nvTradBarre';
                b.className = 'nv-trad-barre';
                b.innerHTML = MH.html`<span role="status"></span><button type="button" data-reessayer hidden>Réessayer</button><button type="button" data-regler>Régler</button><button type="button" data-oter>Retirer</button>`;
                b.addEventListener('click', (ev) => {
                    const c = /** @type {HTMLElement} */ (ev.target);
                    if (c.closest('[data-regler]')) ouvrir();
                    else if (c.closest('[data-reessayer]')) lancer(etat);
                    else if (c.closest('[data-oter]')) { oublierSerie(); retirer(); }
                });
                o.zone().before(b);
            }
            const paire = `${nomLangue(etat.de)} → ${nomLangue(etat.vers)}`;
            b.querySelector('span').textContent = message || (etat.faits < etat.total ? `Traduction : ${Math.floor((etat.faits / etat.total) * 100)} %` : `Traduit : ${paire}`);
            b.classList.toggle('ko', erreur);
            /** @type {HTMLElement} */ (b.querySelector('[data-reessayer]')).hidden = !erreur;
        }
        const oublierSerie = () => { const { [o.chapitre().serie]: _, ...reste } = suivies(); poser('trad_series', reste); };

        // ── Traduire ─────────────────────────────────────────
        async function lancer({ de, vers }) {
            const n = ++tour, z = o.zone();
            if (!z) return;
            const { serie, id } = o.chapitre(), cle = `${serie}|${id}|${de}>${vers}`;
            const blocs = window.MHVoix.blocs(z).filter((b) => /\p{L}/u.test(b.textContent)), texteDe = (b) => b.textContent.replace(/\s+/g, ' ').trim();
            const connus = await relire(cle);
            if (n !== tour) return;
            etat = { de, vers, faits: 0, total: blocs.length, moteur: '' };
            const poserLot = (l) => { etat.faits += l.length; sansBouger(() => { l.forEach((b) => { b.classList.add('nv-orig'); posee(b, connus.get(texteDe(b)), vers); }); appliquerVue(); }); };
            const deja = blocs.filter((b) => connus.has(texteDe(b)));
            if (deja.length) poserLot(deja);
            // D'abord ce qu'on a sous les yeux et la suite, puis le début.
            const reste = blocs.filter((b) => !connus.has(texteDe(b)));
            const premier = Math.max(0, reste.findIndex((b) => { const r = b.getBoundingClientRect(); return r.bottom > 0 && r.right > 0; }));
            const file = [...reste.slice(premier), ...reste.slice(0, premier)];
            barre();
            if (!file.length) return;
            const m = await moteur(de, vers);
            if (n !== tour) return;
            if (!m) { barre('Aucun moteur ne sait traduire vers cette langue.', true); return; }
            etat.moteur = m.nom;
            const lots = [];
            for (const b of file) {
                const l = lots[lots.length - 1], signes = texteDe(b).length;
                if (l && l.blocs.length < LOT && l.signes + signes <= LOT_SIGNES) { l.blocs.push(b); l.signes += signes; } else lots.push({ blocs: [b], signes });
            }
            let echec = /** @type {any} */ (null);
            const ouvrier = async () => {
                for (let l = lots.shift(); l && !echec && n === tour; l = lots.shift()) {
                    try {
                        // Un paragraphe hors norme passe en morceaux, coupés entre deux phrases.
                        const morceaux = l.blocs.map((b) => couper(texteDe(b))), plats = morceaux.flat();
                        const rendus = [];
                        for (let i = 0; i < plats.length; i += LOT) rendus.push(...await m.traduire(plats.slice(i, i + LOT), (x) => { if (n === tour) barre(`Téléchargement de la langue : ${Math.round(x * 100)} %`); }));
                        if (n !== tour) return;
                        let k = 0;
                        l.blocs.forEach((b, i) => { connus.set(texteDe(b), morceaux[i].map(() => rendus[k++]).join(' ')); });
                        poserLot(l.blocs);
                        barre();
                    } catch (e) { echec = e; }
                }
            };
            await Promise.all(Array.from({ length: m.ensemble }, ouvrier));
            if (n !== tour) return;
            await garder(cle, connus);
            if (echec) barre(echec.data?.error || (echec.network ? 'Réseau indisponible.' : 'La traduction s’est arrêtée.'), true);
        }

        /** Après l'affichage d'un chapitre : la série qu'on suit en traduction continue seule. */
        async function suivre() {
            retirer();
            const s = suivies()[o.chapitre().serie];
            if (!s) return;
            const m = await moteur(s.de, s.vers);
            // Un moteur devenu lointain, ou une langue à télécharger, demandent un geste.
            if (m && ((m.ailleurs && m.ailleurs !== pref('trad_accord')) || m.telecharger)) return;
            lancer(s);
        }

        // ── La feuille ───────────────────────────────────────
        async function ouvrir() {
            const { serie } = o.chapitre(), h = await hub();
            const connues = [...new Set([...(h?.langues || []).map((l) => courte(l.code)), ...LANGUES])];
            const de0 = etat?.de || suivies()[serie]?.de || courte(o.langue()) || 'en';
            const vers0 = etat?.vers || suivies()[serie]?.vers || pref('trad_vers') || (interfaceLangue() === de0 ? (de0 === 'en' ? 'fr' : 'en') : interfaceLangue());
            const options = (choisie) => (connues.includes(choisie) ? connues : [choisie, ...connues]).map((c) => [nomLangue(c), c]).sort((a, b) => a[0].localeCompare(b[0]))
                .map(([nom, c]) => MH.html`<option value="${c}" ${c === choisie ? 'selected' : ''}>${nom}</option>`);
            const f = document.createElement('form');
            f.className = 'nv-trad-feuille';
            f.innerHTML = MH.html`<div class="nv-trad-langues"><label>De<select class="champ" name="de" data-no-i18n>${options(de0)}</select></label><label>Vers<select class="champ" name="vers" data-no-i18n>${options(vers0)}</select></label></div>
                <fieldset class="nv-trad-vues"><legend>Affichage</legend>${Object.entries(VUES).filter(([v]) => v !== 'cote' || large()).map(([v, nom]) => MH.html`<label><input type="radio" name="vue" value="${v}" ${v === vue() ? 'checked' : ''}><span>${nom}</span></label>`)}</fieldset>
                <label class="nv-trad-suite"><span>Traduire aussi les prochains chapitres de cette série</span><input type="checkbox" class="bascule" role="switch" name="suite" ${suivies()[serie] ? 'checked' : ''}></label>
                <p class="nv-trad-moteur" role="status"></p>`;
            const champ = (n) => /** @type {any} */ (f.elements.namedItem(n));
            let m = null, demande = 0;
            const verifier = async () => {
                const n = ++demande, p = f.querySelector('.nv-trad-moteur'), de = champ('de').value, vers = champ('vers').value;
                const r = de === vers ? null : await moteur(de, vers);
                if (n !== demande) return;
                m = r;
                p.replaceChildren();
                if (de === vers) p.textContent = 'Choisis deux langues différentes.';
                else if (m?.ailleurs) p.innerHTML = MH.html`<span>Le texte du chapitre sera envoyé à ce serveur, choisi par l’administrateur :</span> <strong data-no-i18n>${m.ailleurs}</strong>`;
                else if (m?.nom === 'hub') p.textContent = 'Traduit par ton hub. Rien ne sort de chez toi.';
                else if (m) p.textContent = m.telecharger ? 'Traduit par ton navigateur, sur cet appareil. La langue sera d’abord téléchargée.' : 'Traduit par ton navigateur, sur cet appareil.';
                else if (window.API.user?.role === 'admin') p.innerHTML = MH.html`<span>Rien ne sait traduire entre ces deux langues.</span> <a class="link-orange" href="parametres.html#cardMoteurs">Relier un moteur de traduction</a>`;
                else p.textContent = 'Rien ne sait traduire entre ces deux langues. L’administrateur du hub peut y relier un moteur.';
                const b = /** @type {HTMLButtonElement} */ (document.querySelector('.mh-feuille-pied [data-f="0"]'));
                if (b) b.disabled = !m;
            };
            f.addEventListener('change', (e) => {
                const c = /** @type {HTMLInputElement} */ (e.target);
                if (c.name === 'vue') { poser('trad_vue', c.value); sansBouger(appliquerVue); }
                else if (c.name === 'de' || c.name === 'vers') verifier();
            });
            const valider = (feuille) => {
                if (!m) return;
                const s = { de: champ('de').value, vers: champ('vers').value };
                poser('trad_vers', s.vers);
                if (m.ailleurs) poser('trad_accord', m.ailleurs);
                if (champ('suite').checked) poser('trad_series', Object.fromEntries([...Object.entries(suivies()).filter(([k]) => k !== serie), [serie, s]].slice(-200))); else oublierSerie();
                feuille.fermer();
                if (!etat || etat.de !== s.de || etat.vers !== s.vers) { retirer(); lancer(s); }
            };
            const feuille = MH.feuille({ titre: 'Traduire le chapitre', hauteur: 'edition', contenu: f, actions: [
                { libelle: etat ? 'Enregistrer' : 'Traduire', principal: true, onClick: valider },
                { libelle: 'Annuler', onClick: (x) => x.fermer() },
            ] });
            f.addEventListener('submit', (e) => { e.preventDefault(); valider(feuille); });
            verifier();
        }

        /** « Traduire », sur une sélection : ce qui est déjà là, sinon un site, en le disant par son adresse. */
        async function selection(texte) {
            const de = courte(o.langue()) || 'en', vers = pref('trad_vers') || interfaceLangue(), extrait = texte.slice(0, 2000);
            const m = de === vers ? null : await moteur(de, vers).catch(() => null);
            if (!m || m.telecharger || (m.ailleurs && m.ailleurs !== pref('trad_accord'))) {
                window.open(`https://www.deepl.com/translator#${encodeURIComponent(de)}/${encodeURIComponent(vers)}/${encodeURIComponent(extrait)}`, '_blank', 'noopener,noreferrer');
                return;
            }
            try {
                const [sortie] = await m.traduire([extrait]);
                const corps = document.createElement('div');
                corps.className = 'novel-trad';
                corps.innerHTML = MH.html`<p class="novel-trad-src" data-no-i18n>${extrait}</p><p class="novel-trad-sortie" data-no-i18n>${sortie}</p><p class="novel-trad-note">${m.ailleurs ? m.ailleurs : m.nom === 'hub' ? 'Traduit par ton hub.' : 'Traduit par le navigateur, sur cet appareil.'}</p>`;
                MH.feuille({ titre: 'Traduction', hauteur: 'rapide', contenu: corps, actions: [{ libelle: 'Fermer', principal: true, onClick: (x) => x.fermer() }] });
            } catch (e) { MH.toastErreur(e); }
        }

        return { ouvrir, suivre, selection, retirer, active: () => !!etat, seule: () => !!etat && vue() === 'seule', vers: () => etat?.vers || '' };
    }

    /** En morceaux de 2 000 signes au plus, coupés après une phrase quand il y en a une. */
    function couper(texte, max = 2000) {
        const l = [];
        let reste = texte;
        while (reste.length > max) {
            const fin = [...reste.slice(0, max).matchAll(/[.!?…。！？]+[»”"’)\]」』]*\s?/g)].pop(), n = fin && fin.index > max / 4 ? fin.index + fin[0].length : reste.lastIndexOf(' ', max) > 0 ? reste.lastIndexOf(' ', max) : max;
            l.push(reste.slice(0, n).trim());
            reste = reste.slice(n).trim();
        }
        return [...l, reste];
    }

    /** Vers quelle langue, quand rien n'est choisi : celle du lecteur, jamais celle du texte. */
    const versParDefaut = (de) => [pref('trad_vers'), interfaceLangue(), de === 'en' ? 'fr' : 'en'].find((l) => l && l !== de);

    window.MHTraduction = { couper, creer, moteur, versParDefaut };
})();
