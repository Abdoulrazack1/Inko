// mot-touche.js — LEC-17 : le sens d'un mot, là où il est écrit
// ------------------------------------------------------------
// Toucher un mot du texte ouvre une petite fiche à côté de lui : sa forme du
// dictionnaire, sa prononciation, ses sens. De là, on l'écoute ou on le garde
// dans Journal › Mots avec sa phrase. « Définir », sur une sélection, ouvre la
// même fiche.
//
// Rien ne sort de l'appareil : les dictionnaires y sont rangés
// (dictionnaires.js). Partagé par les romans en ligne et les livres importés,
// dont la page n'a pas global.js.
(function () {
    'use strict';
    const MH = window.MH;
    const COMPTE = 'inko_dicos_n';

    const el = (balise, classe, texte, attributs = {}) => {
        const n = document.createElement(balise);
        if (classe) n.className = classe;
        if (texte != null) n.textContent = texte;
        for (const [k, v] of Object.entries(attributs)) n.setAttribute(k, v);
        return n;
    };
    const outils = async () => { if (!MH.dictionnaires) await MH.charger('assets/js/dictionnaires.js'); return MH.dictionnaires; };

    /** Le texte d'un bloc sans ses furigana, et pour chaque caractère son nœud et sa position. */
    function aplatir(bloc) {
        const carte = [], it = document.createTreeWalker(bloc, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement?.closest('rt, rp') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
        let texte = '', n;
        while ((n = it.nextNode())) { const t = n.nodeValue || ''; for (let k = 0; k < t.length; k++) { texte += t[k]; carte.push([n, k]); } }
        return { texte, carte };
    }

    /** Le caractère sous ce point : { texte, carte, i }, ou null sur un blanc de la page. */
    function sousLePoint(x, y, zone) {
        const p = document.caretPositionFromPoint?.(x, y), r = p ? null : document.caretRangeFromPoint?.(x, y);
        let noeud = p ? p.offsetNode : r?.startContainer, place = p ? p.offset : r?.startOffset ?? 0;
        if (!noeud || !zone.contains(noeud)) return null;
        // Sur un furigana, le mot est en dessous.
        const lecture = (noeud instanceof Element ? noeud : noeud.parentElement)?.closest('rt, rp');
        if (lecture) { noeud = document.createTreeWalker(lecture.parentElement, NodeFilter.SHOW_TEXT).nextNode(); place = 0; }
        if (noeud?.nodeType !== Node.TEXT_NODE) return null;
        // Le curseur se pose entre deux caractères : on prend celui dont la boîte contient le point.
        const plage = document.createRange();
        const dans = (k) => {
            if (k < 0 || k >= (noeud.nodeValue || '').length) return false;
            plage.setStart(noeud, k); plage.setEnd(noeud, k + 1);
            const b = plage.getBoundingClientRect();
            return x >= b.left - 1 && x <= b.right + 1 && y >= b.top - 3 && y <= b.bottom + 3;
        };
        const k = lecture ? 0 : [place, place - 1].find(dans);
        if (k === undefined) return null;
        const bloc = noeud.parentElement.closest('p, h1, h2, h3, h4, h5, h6, li, blockquote, td, dd, dt, pre, div') || zone;
        const { texte, carte } = aplatir(bloc), i = carte.findIndex(([n, d]) => n === noeud && d === k);
        return i < 0 ? null : { texte, carte, i };
    }
    function plageDe(carte, debut, fin) {
        const r = document.createRange();
        r.setStart(carte[debut][0], carte[debut][1]);
        r.setEnd(carte[fin - 1][0], carte[fin - 1][1] + 1);
        return r;
    }

    const voixDe = (langue) => window.speechSynthesis?.getVoices?.().find((v) => v.lang.toLowerCase().startsWith(langue)) || null;

    /**
     * @param {{
     *   zone: () => HTMLElement|null,
     *   langue: () => string,
     *   passages: any,
     *   bords?: () => number,
     * }} o  `bords` : la part de chaque côté qui tourne la page au doigt, et ne définit donc rien.
     */
    function creer(o) {
        const aDesDictionnaires = () => +(localStorage.getItem(COMPTE) || 0) > 0;
        const actif = () => aDesDictionnaires() && window.Storage?.getPref?.('dico_toucher') === '1';

        const wiktionnaire = (mot, langue) => `https://${['fr', 'en', 'es', 'de', 'it', 'pt', 'ja', 'ko', 'zh'].includes(langue) ? langue : 'fr'}.wiktionary.org/wiki/${encodeURIComponent(mot)}`;

        function contenu({ mot, langue, articles, garder }) {
            const boite = el('div', 'dico-fiche'), sens = el('div', 'dico-sens');
            let dico = '';
            articles.forEach((a, k) => {
                const s = el('section'), tete = el('div', 'dico-mot', null, { lang: langue, 'data-no-i18n': '' });
                tete.append(el(k ? 'b' : 'h2', '', a.mot));
                if (a.lecture) tete.append(el('span', 'dico-lecture', a.lecture));
                s.append(tete);
                if (a.formes?.length) { const f = el('p', 'dico-formes'); a.formes.forEach((x, j) => { if (j) f.append(' · '); f.append(el('span', '', x)); }); s.append(f); }
                s.append(el('p', 'dico-texte', a.texte, { 'data-no-i18n': '' }));
                if (a.dico !== dico) s.append(el('small', '', dico = a.dico, { 'data-no-i18n': '' }));
                sens.append(s);
            });
            if (!articles.length) sens.append(el('p', 'dico-vide', `« ${mot} » n’est dans aucun de tes dictionnaires.`));
            const bas = el('div', 'dico-gestes'), tete = articles[0]?.mot || mot, voix = voixDe(langue);
            if (garder && articles.length) { const b = el('button', 'principal', 'Garder ce mot', { type: 'button' }); b.addEventListener('click', () => garder(articles[0])); bas.append(b); }
            if (voix) {
                const b = el('button', '', 'Écouter', { type: 'button' });
                b.addEventListener('click', () => { const u = new SpeechSynthesisUtterance(tete); u.voice = voix; u.lang = voix.lang; u.rate = .85; speechSynthesis.cancel(); speechSynthesis.speak(u); });
                bas.append(b);
            }
            bas.append(el('a', '', 'Wiktionnaire', { href: wiktionnaire(tete, langue), target: '_blank', rel: 'noopener noreferrer' }));
            boite.append(sens, bas);
            return boite;
        }

        function ouvrir({ mot, langue, articles, plage }) {
            const connecte = !!window.API?.isLoggedIn?.();
            const f = o.passages.fiche(plage, contenu({ mot, langue, articles, garder: connecte && (async (a) => {
                if (await o.passages.garder(a.mot, plage, (a.lecture ? `[${a.lecture}] ` : '') + a.texte, langue)) f.fermer();
            }) }), `Sens de « ${articles[0]?.mot || mot} »`);
        }

        let tour = 0;
        /** Le mot sous le doigt. Une réponse en retard sur un autre toucher est oubliée. */
        async function toucher({ texte, carte, i }) {
            const n = ++tour;
            try {
                const r = await (await outils()).aLEndroit(texte, i, o.langue());
                if (n !== tour || !r) return;
                ouvrir({ ...r, mot: texte.slice(r.debut, r.fin), plage: plageDe(carte, r.debut, r.fin) });
            } catch (e) { MH.toastErreur?.(e); }
        }

        /** « Définir », sur une sélection. Sans dictionnaire, le Wiktionnaire tout de suite : une attente ferait bloquer la fenêtre. */
        async function definir(selection) {
            const mot = selection.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
            if (!mot) return;
            if (!aDesDictionnaires()) { window.open(wiktionnaire(mot.toLowerCase(), o.langue()), '_blank', 'noopener,noreferrer'); return; }
            const s = getSelection(), plage = s?.rangeCount ? s.getRangeAt(0).cloneRange() : null;
            try {
                const d = await outils(), langue = await d.langueDe(mot, o.langue());
                ouvrir({ mot, langue, articles: await d.chercher(mot, langue), plage });
                s?.removeAllRanges();
            } catch (e) { MH.toastErreur?.(e); }
        }
        /** Le premier sens, pour le proposer quand on garde un mot à la main. */
        const sens = async (mot) => {
            if (!aDesDictionnaires()) return '';
            const a = (await (await outils()).chercher(mot, o.langue()))[0];
            return a ? (a.lecture ? `[${a.lecture}] ` : '') + a.texte : '';
        };

        // Avant tous les autres : sur un mot, le toucher ne tourne pas la page
        // et ne range pas les barres.
        window.addEventListener('click', (e) => {
            if (!actif()) return;
            const cible = /** @type {HTMLElement} */ (e.target), zone = o.zone();
            if (!zone?.contains(cible) || cible.closest('a, button, input, select, textarea, summary') || getSelection()?.isCollapsed === false) return;
            const bord = /** @type {PointerEvent} */ (e).pointerType === 'mouse' ? 0 : o.bords?.() || 0, x = e.clientX / window.innerWidth;
            if (x < bord || x > 1 - bord || o.passages.touche(e.clientX, e.clientY)) return;
            const ouverte = !!document.querySelector('.dico-bulle'), p = sousLePoint(e.clientX, e.clientY, zone);
            if (!p && !ouverte) return;
            e.preventDefault(); e.stopPropagation();
            if (ouverte) o.passages.fermer();
            if (p) toucher(p);
        }, true);

        return { actif, definir, sens };
    }

    window.MHMotTouche = { aplatir, creer };
})();
