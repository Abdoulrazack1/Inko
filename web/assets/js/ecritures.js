// ecritures.js — le japonais, le chinois, le coréen et l'arabe dans le lecteur de romans (A11-06)
// Une source annonce souvent mal sa langue. C'est donc le TEXTE qui dit son
// écriture : le navigateur choisit alors la bonne police, coupe les lignes au
// bon endroit et lit dans le bon sens.
(function () {
    'use strict';
    const COMPTES = {
        kana: /[\u3040-\u30ff\uff66-\uff9f]/g,
        sinogrammes: /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g,
        hangul: /[\uac00-\ud7af\u1100-\u11ff\u3130-\u318f]/g,
        arabe: /[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufeff]/g,
        hebreu: /[\u0590-\u05ff\ufb1d-\ufb4f]/g,
        lettres: /[A-Za-z\u00c0-\u024f\u0370-\u052f]/g,
    };
    /** Les langues qui s'écrivent ainsi, la plus courante d'abord. */
    const LANGUES = { japonais: ['ja'], chinois: ['zh'], coreen: ['ko'], arabe: ['ar', 'fa', 'ur', 'ps', 'ug', 'ckb'], hebreu: ['he', 'iw', 'yi'] };
    const BLOCS = 'p, h1, h2, h3, h4, h5, h6, li, blockquote, td, th, dd, dt, figcaption, pre, div';
    const compte = (texte, quoi) => (texte.match(COMPTES[quoi]) || []).length;

    /** L'écriture d'un texte, ou '' pour une écriture comme la nôtre. Une citation n'y suffit pas. */
    function reconnaitre(texte) {
        const t = String(texte || '').slice(0, 20000);
        const n = {};
        for (const k of Object.keys(COMPTES)) n[k] = compte(t, k);
        const asie = n.kana + n.sinogrammes, total = asie + n.hangul + n.arabe + n.hebreu + n.lettres;
        if (!total) return '';
        // Un mot latin compte beaucoup de lettres là où un sinogramme en vaut un à lui seul.
        if (asie * 3 > n.lettres && asie > n.hangul && asie > n.arabe + n.hebreu) return n.kana * 20 > asie ? 'japonais' : 'chinois';
        if (n.hangul * 2 > n.lettres && n.hangul > n.arabe + n.hebreu) return 'coreen';
        if (n.arabe + n.hebreu > n.lettres) return n.hebreu > n.arabe ? 'hebreu' : 'arabe';
        return '';
    }

    const aRebours = (ecriture) => ecriture === 'arabe' || ecriture === 'hebreu';
    const langue = (ecriture, annoncee) => {
        const possibles = LANGUES[ecriture];
        if (!possibles) return annoncee || '';
        return possibles.includes(String(annoncee || '').toLowerCase().split(/[-_]/)[0]) ? annoncee : possibles[0];
    };

    /** Pose la langue, le sens et l'écriture d'un texte affiché. */
    function poser(el, annoncee) {
        const ecriture = reconnaitre(el.textContent);
        const l = langue(ecriture, annoncee);
        if (l) el.lang = l; else el.removeAttribute('lang');
        if (ecriture) el.dataset.ecriture = ecriture; else delete el.dataset.ecriture;
        if (aRebours(ecriture)) {
            el.dir = 'rtl';
            // Un titre ou une note en français garde son sens au milieu du texte arabe.
            el.querySelectorAll(BLOCS).forEach((b) => { if (!b.dir) b.dir = 'auto'; });
        } else el.removeAttribute('dir');
        return ecriture;
    }

    /** Le nombre de mots, ou son équivalent : ces langues ne mettent pas toutes d'espaces. */
    function mots(texte) {
        const t = String(texte || '').trim();
        if (!t) return 0;
        const asie = compte(t, 'kana') + compte(t, 'sinogrammes');
        // 500 signes se lisent à peu près le temps de 200 mots.
        return Math.round(asie / 2.5) + t.replace(COMPTES.kana, ' ').replace(COMPTES.sinogrammes, ' ').split(/\s+/).filter((m) => /[^\s\u3000-\u303f\uff00-\uff65.,!?:;…«»"'()-]/.test(m)).length;
    }

    window.MH = window.MH || {};
    window.MH.ecriture = { reconnaitre, poser, mots, langue, aRebours: (el) => !!el && el.dir === 'rtl' };
})();
