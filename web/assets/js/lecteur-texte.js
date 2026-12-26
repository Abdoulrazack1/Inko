// lecteur-texte.js — LEC-15, LEC-16 : lire une bulle, la copier, la traduire
//
// Un cadre se trace sur la planche ; ce qu'il entoure, et rien d'autre, part au
// moteur que l'administrateur a relié au hub (server/lib/moteurs/texte.js). Le
// texte revient dans un champ : une lettre mal lue se corrige avant de copier
// ou de traduire.
//
// `L` est l'état du lecteur, en LECTURE SEULE : seul chapitre.js le modifie.
window.MHLecteur = window.MHLecteur || {};
window.MHLecteur.texte = function (L) {
    'use strict';
    const MH = window.MH;
    const MINI = 24, PAS = 16, COTE_MAX = 1800, POIDS_MAX = 1_300_000;
    const pref = (k) => window.Storage?.getPref?.(k);
    const poser = (k, v) => window.Storage?.setPref?.(k, v);
    const nomLangue = (c) => { try { return new Intl.DisplayNames([document.documentElement.lang || 'fr'], { type: 'language' }).of(c) || c; } catch (e) { return c; } };
    const courte = (l) => String(l || '').toLowerCase().split(/[-_]/)[0];

    /** Le cadre, tenu dans la zone. Pure, testée. */
    function tenir(c, w, h) {
        const l = Math.min(Math.max(c.l, MINI), w), t = Math.min(Math.max(c.h, MINI), h);
        return { x: Math.min(Math.max(c.x, 0), w - l), y: Math.min(Math.max(c.y, 0), h - t), l, h: t };
    }

    /** Fait choisir une zone de l'image. Rend ses proportions (0 à 1), ou null. */
    function choisirZone(img) {
        const b = img.getBoundingClientRect();
        const x0 = Math.max(0, b.left), y0 = Math.max(0, b.top), w = Math.min(window.innerWidth, b.right) - x0, h = Math.min(window.innerHeight, b.bottom) - y0;
        return new Promise((rendre) => {
            const avant = /** @type {HTMLElement|null} */ (document.activeElement);
            const voile = document.createElement('div');
            voile.className = 'lt-voile';
            voile.setAttribute('role', 'dialog');
            voile.setAttribute('aria-modal', 'true');
            voile.setAttribute('aria-label', 'Lire une bulle');
            voile.innerHTML = MH.html`<div class="lt-planche"><div class="lt-cadre" tabindex="0" role="group" aria-label="Cadre de lecture" aria-describedby="ltAide"></div></div>
                <div class="lt-barre"><p id="ltAide">Entoure une bulle. Au clavier : les flèches déplacent le cadre, Maj + flèches l’agrandissent.</p>
                <button type="button" class="btn btn-secondary btn-sm" data-non>Annuler</button><button type="button" class="btn btn-primary btn-sm" data-oui>Lire</button></div>`;
            const planche = /** @type {HTMLElement} */ (voile.querySelector('.lt-planche')), cadre = /** @type {HTMLElement} */ (voile.querySelector('.lt-cadre'));
            for (const [k, v] of Object.entries({ left: x0, top: y0, width: w, height: h })) planche.style[k] = v + 'px';
            let c = tenir({ x: w * .3, y: h * .35, l: w * .4, h: h * .2 }, w, h);
            const peindre = () => { for (const [k, v] of Object.entries({ left: c.x, top: c.y, width: c.l, height: c.h })) cadre.style[k] = v + 'px'; };
            const relacher = MH.piegerFocus(voile);
            const finir = (oui) => {
                relacher();
                voile.remove();
                window.removeEventListener('resize', annuler);
                avant?.focus?.({ preventScroll: true });
                rendre(oui ? { x: (x0 + c.x - b.left) / b.width, y: (y0 + c.y - b.top) / b.height, l: c.l / b.width, h: c.h / b.height } : null);
            };
            const annuler = () => finir(false);
            let depart = null;
            planche.addEventListener('pointerdown', (e) => {
                e.preventDefault();
                planche.setPointerCapture(e.pointerId);
                depart = { x: e.clientX - x0, y: e.clientY - y0, bouge: false };
            });
            planche.addEventListener('pointermove', (e) => {
                if (!depart) return;
                const x = e.clientX - x0, y = e.clientY - y0;
                if (!depart.bouge && Math.hypot(x - depart.x, y - depart.y) < 6) return;
                depart.bouge = true;
                c = tenir({ x: Math.min(x, depart.x), y: Math.min(y, depart.y), l: Math.abs(x - depart.x), h: Math.abs(y - depart.y) }, w, h);
                peindre();
            });
            planche.addEventListener('pointerup', () => {
                const trace = depart?.bouge;
                // Un simple toucher amène le cadre sous le doigt.
                if (depart && !trace) { c = tenir({ ...c, x: depart.x - c.l / 2, y: depart.y - c.h / 2 }, w, h); peindre(); }
                depart = null;
                if (trace) finir(true);
            });
            planche.addEventListener('pointercancel', () => { depart = null; });
            voile.addEventListener('keydown', (e) => {
                e.stopPropagation();       // les flèches tourneraient la page
                if (e.key === 'Escape') { annuler(); return; }
                const d = { ArrowLeft: [-PAS, 0], ArrowRight: [PAS, 0], ArrowUp: [0, -PAS], ArrowDown: [0, PAS] }[e.key];
                if (d) {
                    e.preventDefault();
                    c = tenir(e.shiftKey ? { ...c, l: c.l + d[0], h: c.h + d[1] } : { ...c, x: c.x + d[0], y: c.y + d[1] }, w, h);
                    peindre();
                } else if (e.key === 'Enter' && e.target === cadre) { e.preventDefault(); finir(true); }
            });
            voile.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
            voile.querySelector('[data-non]').addEventListener('click', annuler);
            voile.querySelector('[data-oui]').addEventListener('click', () => finir(true));
            window.addEventListener('resize', annuler);
            document.body.appendChild(voile);
            peindre();
            cadre.focus();
        });
    }

    /** La zone découpée dans l'image d'origine, agrandie quand elle est petite : le moteur lit mal les petites lettres. */
    function decouper(im, z) {
        const l = z.l * im.naturalWidth, h = z.h * im.naturalHeight, grand = Math.max(l, h);
        const k = Math.min(COTE_MAX / grand, grand < 900 ? 3 : 1.5), c = document.createElement('canvas');
        c.width = Math.max(8, Math.round(l * k)); c.height = Math.max(8, Math.round(h * k));
        const g = c.getContext('2d');
        g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
        g.imageSmoothingQuality = 'high';
        g.drawImage(im, z.x * im.naturalWidth, z.y * im.naturalHeight, l, h, 0, 0, c.width, c.height);
        let d = c.toDataURL('image/png');
        for (const q of [.85, .6]) if (d.length > POIDS_MAX) d = c.toDataURL('image/jpeg', q);
        return { image: d.slice(d.indexOf(',') + 1), vertical: h > l * 1.1 };
    }
    /** L'image d'origine, relue de ses octets : le découpage ne dépend pas de l'affichage. */
    async function ouvrirImage(blob) {
        const url = URL.createObjectURL(blob);
        try {
            const im = new Image();
            im.src = url;
            await im.decode();
            return im;
        } finally { URL.revokeObjectURL(url); }
    }

    // La langue d'une série ne change pas d'une bulle à l'autre : elle se retient.
    function langueDe(moteur) {
        const codes = moteur.langues.map((l) => l.code);
        return [(pref('ocr_langues') || {})[L.manga.id], courte(L.currentChap?.lang), 'en'].find((c) => codes.includes(c)) || codes[0];
    }
    const garderLangue = (langue) => poser('ocr_langues', Object.fromEntries([...Object.entries(pref('ocr_langues') || {}).filter(([k]) => k !== L.manga.id), [L.manga.id, langue]].slice(-200)));
    const choixLangue = (moteur, langue) => MH.html`<select class="champ" data-langue data-no-i18n>${moteur.langues.map((l) => [nomLangue(l.code), l.code]).sort((a, b) => a[0].localeCompare(b[0])).map(([nom, c]) => MH.html`<option value="${c}" ${c === langue ? 'selected' : ''}>${nom}</option>`)}</select>`.toString();

    /**
     * @param {HTMLImageElement} img  la planche
     * @param {any} moteur            ce que le hub dit de son moteur : { langues, ailleurs }
     * @param {(img: any) => Promise<Blob>} octets
     */
    async function lire(img, moteur, octets) {
        const zone = await choisirZone(img);
        if (!zone) return;
        let langue = langueDe(moteur);
        if (!MH.feuille) await MH.charger('assets/js/feuille.js');
        const morceau = decouper(await ouvrirImage(await octets(img)), zone);
        const traduction = MH.charger('assets/js/traduction.js').then(() => window.MHTraduction).catch(() => null);

        const f = document.createElement('div');
        f.className = 'lt-feuille';
        f.innerHTML = MH.html`<label class="lt-langue"><span>Langue du texte</span>${MH.brut(choixLangue(moteur, langue))}</label>
            <p class="lt-etat" role="status"></p>
            <textarea class="champ lt-texte" rows="4" aria-label="Texte lu" data-no-i18n hidden></textarea>
            <div class="lt-gestes" hidden><button type="button" class="btn btn-secondary btn-sm" data-copier>Copier</button>
                <button type="button" class="btn btn-secondary btn-sm" data-traduire>Traduire</button>
                <button type="button" class="btn btn-ghost btn-sm" data-chercher>Chercher sur le web</button></div>
            <div class="lt-sortie" aria-live="polite"></div>`;
        const un = (s) => /** @type {any} */ (f.querySelector(s));
        const champ = un('textarea'), etat = un('.lt-etat'), gestes = un('.lt-gestes'), sortie = un('.lt-sortie');
        let tour = 0;

        async function relire() {
            const n = ++tour;
            champ.hidden = gestes.hidden = true;
            sortie.textContent = '';
            etat.textContent = 'Lecture…';
            try {
                const { texte } = await window.API.moteurs.lire({ image: morceau.image, vertical: morceau.vertical, langue });
                if (n !== tour) return;
                etat.textContent = texte ? '' : 'Aucun texte trouvé. Entoure la bulle de plus près, ou change la langue.';
                champ.value = texte;
                champ.lang = langue;
                champ.hidden = gestes.hidden = !texte;
            } catch (e) { if (n === tour) etat.textContent = (e.data && e.data.error) || MH.messageErreur(e, { onRetry: relire }).titre; }
        }
        un('select').addEventListener('change', (e) => {
            langue = e.target.value;
            garderLangue(langue);
            relire();
        });
        un('[data-copier]').addEventListener('click', async () => {
            try { await navigator.clipboard.writeText(champ.value); MH.toast('Texte copié'); }
            catch (e) { champ.select(); MH.toast('Copie impossible : le texte est sélectionné.'); }
        });
        un('[data-chercher]').addEventListener('click', () => window.open('https://duckduckgo.com/?q=' + encodeURIComponent(champ.value.slice(0, 300)), '_blank', 'noopener,noreferrer'));
        un('[data-traduire]').addEventListener('click', async (e) => {
            const T = await traduction, b = e.target;
            b.disabled = true;
            try { sortie.replaceChildren(await traduire(T, champ.value.trim(), langue)); }
            catch (x) { sortie.textContent = (x.data && x.data.error) || MH.messageErreur(x, { onRetry: () => b.click() }).titre; }
            finally { b.disabled = false; }
        });
        MH.feuille({ titre: 'Texte de la bulle', hauteur: 'filtres', contenu: f });
        if (moteur.ailleurs && moteur.ailleurs !== pref('ocr_accord')) {
            // Hors de la maison : rien ne part avant un accord.
            etat.innerHTML = MH.html`<span>Ce morceau de la planche sera envoyé à ce serveur, choisi par l’administrateur :</span> <strong data-no-i18n>${moteur.ailleurs}</strong> <button type="button" class="btn btn-secondary btn-sm">Envoyer</button>`;
            etat.querySelector('button').addEventListener('click', () => { poser('ocr_accord', moteur.ailleurs); relire(); });
        } else await relire();
    }

    /** Le bloc à montrer sous le texte : la traduction, ou ce qui manque pour l'avoir. */
    async function traduire(T, texte, de) {
        const p = document.createElement('p');
        const vers = T.versParDefaut(de), m = texte ? await T.moteur(de, vers) : null;
        if (!m) { p.textContent = 'Rien ne sait traduire entre ces deux langues. L’administrateur du hub peut y relier un moteur.'; return p; }
        if (m.ailleurs && m.ailleurs !== pref('trad_accord')) {
            p.innerHTML = MH.html`<span>Le texte sera envoyé à ce serveur, choisi par l’administrateur :</span> <strong data-no-i18n>${m.ailleurs}</strong> <button type="button" class="btn btn-secondary btn-sm">Envoyer</button>`;
            p.querySelector('button').addEventListener('click', async () => {
                poser('trad_accord', m.ailleurs);
                try { p.replaceWith(await traduire(T, texte, de)); } catch (e) { MH.toastErreur(e); }
            });
            return p;
        }
        const rendu = (await m.traduire(texte.split('\n').slice(0, 8).map((x) => x.slice(0, 2000)))).join('\n');
        p.className = 'lt-traduit';
        p.lang = vers;
        p.setAttribute('data-no-i18n', '');
        p.textContent = rendu;
        return p;
    }

    return { lire, tenir, decouper, ouvrirImage, langueDe, garderLangue, choixLangue };
};
