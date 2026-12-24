// ============================================================
// perso-texte.js — son CSS et son script dans le lecteur de romans (ROM-12)
// ------------------------------------------------------------
// Sur ordinateur seulement, et gardés sur cet ordinateur.
//
//   · Le CSS ne s'applique qu'au texte du chapitre : il est emboîté dans
//     `#novelContent { … }`. Les barres et les réglages lui échappent, donc
//     le bouton « Tout remettre à zéro » reste toujours sous la main.
//   · Le script tourne dans bac-a-sable.html : ni compte, ni stockage, ni
//     réseau. Il reçoit les paragraphes, il rend les paragraphes. Ce qu'il
//     rend est filtré : ni balise active, ni adresse qui n'était pas déjà
//     dans le chapitre (une image ajoutée ferait sortir ce qu'on lit).
//
// Chargé à la demande par lecture.js : personne d'autre ne le paie.
// ============================================================
(function () {
    'use strict';
    const MH = window.MH = window.MH || /** @type {any} */ ({});
    const CLE = 'romansPerso';
    const DELAI = 2000;              // au-delà, le script est coupé
    const MAX = 50000;               // signes, pour le CSS comme pour le script
    const VIDE = { css: '', cssActif: false, js: '', jsActif: false };

    const lire = () => {
        let v = window.Storage?.getPref?.(CLE);
        try { v = typeof v === 'string' ? JSON.parse(v) : v; } catch (e) { v = null; }
        return { ...VIDE, ...(v && typeof v === 'object' ? v : {}) };
    };
    const ecrire = (e) => window.Storage?.setPref?.(CLE, e.css || e.js ? JSON.stringify(e) : null);

    /* ── Le CSS ─────────────────────────────────────────── */
    let feuille = null;
    /** Une accolade de trop sortirait du texte du chapitre : on compte, hors commentaires et guillemets. */
    function accolades(css) {
        let n = 0;
        for (const c of css.replace(/\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '')) {
            if (c === '{') n++;
            if (c === '}' && --n < 0) return 'Une accolade se ferme sans avoir été ouverte.';
        }
        return n ? 'Une accolade n’est pas refermée.' : '';
    }
    /** Pose le CSS sur le texte. Rend une phrase s'il n'est pas lisible, sinon ''. */
    function poserCss(css) {
        const autres = [...document.adoptedStyleSheets].filter((f) => f !== feuille);
        feuille = null;
        document.adoptedStyleSheets = autres;
        if (!css.trim()) return '';
        if (/url\(\s*['"]?\s*(?:https?:)?\/\/|@import/i.test(css)) return 'Pas d’adresse Internet dans le CSS : lire un chapitre ne doit prévenir personne.';
        const bancal = accolades(css);
        if (bancal) return bancal;
        const f = new window.CSSStyleSheet();
        f.replaceSync(`#novelContent {\n${css}\n}`);
        const regle = f.cssRules[0];
        if (!regle?.cssRules) return 'Ce navigateur est trop ancien pour le CSS personnel.';
        if (!regle.cssRules.length && !regle.style.length) return 'Rien de lisible dans ce CSS.';
        feuille = f;
        document.adoptedStyleSheets = [...autres, f];
        return '';
    }

    /* ── Le script ──────────────────────────────────────── */
    let cadre = null, numero = 0;
    /** Le cadre fermé, ouvert à la première demande et gardé ensuite. */
    function ouvrirCadre() {
        cadre = cadre || new Promise((ok, ko) => {
            const f = document.createElement('iframe');
            f.setAttribute('sandbox', 'allow-scripts');
            f.hidden = true;
            f.title = 'Script personnel';
            const garde = setTimeout(() => { window.removeEventListener('message', pret); f.remove(); cadre = null; ko(new Error('CADRE')); }, 5000);
            const pret = (e) => {
                if (e.source !== f.contentWindow || !e.data?.pret) return;
                clearTimeout(garde);
                window.removeEventListener('message', pret);
                ok(f);
            };
            window.addEventListener('message', pret);
            f.src = 'assets/bac-a-sable.html';
            document.body.append(f);
        });
        return cadre;
    }
    async function executer(code, paragraphes, infos) {
        const f = await ouvrirCadre(), id = ++numero;
        return new Promise((ok) => {
            const fini = (r) => { clearTimeout(garde); window.removeEventListener('message', recu); ok(r); };
            const recu = (e) => { if (e.source === f.contentWindow && e.data?.id === id) fini(e.data); };
            const garde = setTimeout(() => fini({ erreur: 'TROP_LONG' }), DELAI + 1500);
            window.addEventListener('message', recu);
            f.contentWindow.postMessage({ id, code, paragraphes, infos, delai: DELAI }, '*');
        });
    }

    // Les balises d'un texte. Le reste disparaît ; ce qu'il contenait reste.
    const PERMISES = new Set(('p br hr em i b strong u s del ins mark small sub sup span div section article aside header h1 h2 h3 h4 h5 h6 blockquote cite q abbr '
        + 'code pre kbd ul ol li dl dt dd table caption thead tbody tfoot tr th td figure figcaption img a ruby rt rp time wbr').split(' '));
    const ACTIVES = ['script', 'style', 'link', 'meta', 'base', 'iframe', 'object', 'embed', 'form', 'svg', 'math', 'template', 'noscript', 'title', 'textarea', 'video', 'audio'].join();
    const ATTRIBUTS = new Set(['class', 'id', 'lang', 'dir', 'title', 'alt', 'colspan', 'rowspan', 'start', 'datetime', 'href', 'src', 'width', 'height']);
    /** Le HTML rendu par le script, réduit à du texte mis en forme. */
    function filtrer(html, origine) {
        const lireHtml = (h) => new DOMParser().parseFromString(`<body>${h}`, 'text/html').body;   // document sans vie : rien ne se charge
        const connues = new Set([...lireHtml(origine).querySelectorAll('[href], [src]')].flatMap((e) => [e.getAttribute('href'), e.getAttribute('src')]));
        const corps = lireHtml(html);
        corps.querySelectorAll(ACTIVES).forEach((e) => e.remove());
        for (const e of [...corps.querySelectorAll('*')]) {
            if (!PERMISES.has(e.localName)) { e.replaceWith(...e.childNodes); continue; }
            for (const a of [...e.attributes]) {
                const adresse = a.name === 'href' || a.name === 'src';
                if (!ATTRIBUTS.has(a.name) || (adresse && !a.value.startsWith('#') && !connues.has(a.value))) e.removeAttribute(a.name);
            }
            if (e.localName === 'img' && !e.hasAttribute('src')) e.remove();
        }
        return corps.innerHTML;
    }

    /** Les blocs d'un chapitre ; un texte pris dans une seule boîte est déballé. */
    function blocs(html) {
        let n = new DOMParser().parseFromString(`<body>${html}`, 'text/html').body;
        while (n.children.length === 1 && n.textContent.trim() === n.children[0].textContent.trim() && /^(div|section|article)$/.test(n.children[0].localName)) n = n.children[0];
        return [...n.childNodes].map((x) => (x.nodeType === 1 ? x.outerHTML : MH.esc(x.textContent).trim())).filter(Boolean);
    }

    /** Ce qui n'a pas marché, dit simplement. */
    function phrase(erreur) {
        if (erreur === 'TROP_LONG') return 'Ton script a été coupé au bout de deux secondes : cherche une boucle qui ne finit pas.';
        if (erreur === 'SANS_FONCTION') return 'Ton script doit contenir une fonction nommée « chapitre ».';
        if (erreur === 'SANS_RETOUR') return 'La fonction « chapitre » ne rend rien : il manque « return ».';
        if (erreur === 'CADRE') return 'Les scripts personnels ne peuvent pas s’ouvrir ici.';
        return `Ton script s’est arrêté : ${erreur}`;
    }

    /** Le chapitre passé par le script : { html } ou { erreur }. */
    async function transformer(html, infos, code) {
        try {
            const r = await executer(code, blocs(html), infos);
            return r.erreur ? { erreur: phrase(r.erreur) } : { html: filtrer(r.sortie.join('\n'), html) };
        } catch (e) { return { erreur: phrase(e.message) }; }
    }

    /**
     * À chaque chapitre : pose le CSS, passe le texte au script. Le chapitre
     * d'origine reste intact ; un script en panne n'empêche jamais de lire.
     */
    async function preparer(texte, infos) {
        const e = lire();
        delete texte.rendu;
        poserCss(e.cssActif ? e.css : '');
        if (!e.jsActif || !e.js.trim()) return;
        const r = await transformer(texte.content || '', infos, e.js);
        if (r.erreur) MH.toast?.(r.erreur); else texte.rendu = r.html;
    }

    /* ── Le panneau ─────────────────────────────────────── */
    const EXEMPLE_CSS = 'p { text-indent: 1.5em; }\np:first-of-type::first-letter { font-size: 3em; float: left; }';
    const EXEMPLE_JS = 'function chapitre(paragraphes, infos) {\n  return paragraphes.filter((p) => !p.includes("Patreon"));\n}';
    /** `apres()` redessine le chapitre et rend une promesse. */
    function ouvrir({ texte, infos, apres }) {
        const e = lire();
        const corps = document.createElement('form');
        corps.className = 'nt pt';
        const volet = (cle, interrupteur, nom, aide, exemple) => MH.html`<section class="pt-volet">
                <label class="pt-tete"><span><b>${nom}</b><small>${aide}</small></span><input type="checkbox" class="bascule" name="${interrupteur}" ${e[cle] && !e[interrupteur] ? '' : 'checked'}></label>
                <textarea name="${cle}" class="champ" rows="9" maxlength="${MAX}" spellcheck="false" autocapitalize="off" aria-label="${nom}" placeholder="${exemple}" data-no-i18n>${e[cle]}</textarea>
                <p class="nt-erreur" role="alert" data-pour="${cle}" hidden></p>
            </section>`;
        corps.innerHTML = MH.html`${volet('css', 'cssActif', 'Mon CSS', 'S’applique au texte du chapitre, pas aux barres.', EXEMPLE_CSS)}
            ${volet('js', 'jsActif', 'Mon script', 'Reçoit les paragraphes, rend ceux à afficher. Sans accès à ton compte ni à Internet.', EXEMPLE_JS)}
            <p class="nt-aide">Gardés sur cet ordinateur. Ne colle que du code que tu comprends.</p>`;
        const dire = (pour, texteErreur) => {
            const p = corps.querySelector(`[data-pour="${pour}"]`);
            p.textContent = texteErreur;
            p.hidden = !texteErreur;
        };
        const saisi = () => ({
            css: corps.elements.css.value, cssActif: corps.elements.cssActif.checked,
            js: corps.elements.js.value, jsActif: corps.elements.jsActif.checked,
        });
        /** Vérifie les deux, sans rien garder. Rend vrai si tout passe. */
        const verifier = async (v) => {
            const css = poserCss(v.css);
            const js = v.js.trim() ? (await transformer(texte().content || '', infos(), v.js)).erreur || '' : '';
            dire('css', css);
            dire('js', js);
            return !css && !js;
        };
        const enregistrer = async (f) => {
            const v = saisi();
            if (!await verifier(v)) return;
            ecrire(v);
            f.fermer();
            await apres();
            MH.toast?.('CSS et script enregistrés');
        };
        const vider = async (f) => {
            const avant = lire();
            ecrire(VIDE);
            f.fermer();
            await apres();
            if (avant.css || avant.js) MH.annuler?.('CSS et script retirés', { surAnnulation: () => { ecrire(avant); apres(); } });
        };
        const f = MH.feuille({
            titre: 'CSS et script personnels', hauteur: 'edition', contenu: corps,
            actionTete: { libelle: 'Tout remettre à zéro', onClick: vider },
            actions: [{ libelle: 'Annuler', onClick: (x) => x.fermer() }, { libelle: 'Enregistrer', principal: true, onClick: enregistrer }],
            onFermeture: () => { const v = lire(); poserCss(v.cssActif ? v.css : ''); },
        });
        corps.addEventListener('submit', (ev) => { ev.preventDefault(); enregistrer(f); });
    }

    MH.textePerso = { lire, ecrire, accolades, poserCss, filtrer, blocs, phrase, transformer, preparer, ouvrir, CLE };
})();
