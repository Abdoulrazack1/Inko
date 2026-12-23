// a11y-html — accessibilité statique des pages (la dynamique est dans « pages »)
'use strict';
const { JSDOM } = require('jsdom');

/** Le nom qu'un lecteur d'écran donnera, tel que le HTML le porte déjà. */
function nom(e, doc) {
    const texte = (x) => (x ? x.textContent.trim() : '');
    const cite = (e.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean).map((id) => texte(doc.getElementById(id))).join(' ').trim();
    if (cite || e.getAttribute('aria-label')) return cite || e.getAttribute('aria-label');
    if (e.matches('input,select,textarea')) {
        for (const l of e.labels || []) { const c = l.cloneNode(true); for (const x of c.querySelectorAll('select,textarea')) x.remove(); if (texte(c)) return texte(c); }
        return e.title || '';
    }
    return texte(e) || [...e.querySelectorAll('img[alt]')].map((i) => i.alt).join(' ').trim() || e.title || '';
}

module.exports = {
    nom: 'a11y-html',
    description: 'Images sans alt, boutons sans nom, champs sans label, titres, lang, tabindex, clics sur éléments non interactifs',
    async run(ctx) {
        const pages = [...ctx.parcourir(ctx.abs('web'), ctx.ext('.html'))].filter(p => ctx.rel(p).split('/').length === 2);
        const js = [...ctx.parcourir(ctx.abs('web', 'assets', 'js'), ctx.ext('.js'))].filter(p => !/vendor|\.min\./.test(p));
        ctx.mesure('pages_html', pages.length);
        let sansAlt = 0, btnMuets = 0, champsSansLabel = 0;
        for (const p of pages) {
            const t = ctx.lire(p), r = ctx.rel(p);
            const dom = new JSDOM(t, { includeNodeLocations: true }), doc = dom.window.document;
            const ligne = (e) => dom.nodeLocation(e)?.startLine;
            const dire = (gravite, id, titre, e, plus = {}) => ctx.trouver({ gravite, id, categorie: 'accessibilité', titre, fichier: r, effort: 'S', ...(e ? { ligne: ligne(e), detail: e.outerHTML.replace(/\s+/g, ' ').slice(0, 140) } : {}), ...plus });
            if (!doc.documentElement.lang) dire('moyenne', 'A11Y-LANG', 'Pas d\'attribut lang sur <html>', null, { correctif: '<html lang="fr">' });
            if (!doc.querySelector('meta[name="viewport"]')) dire('haute', 'A11Y-VIEWPORT', 'Pas de meta viewport', null, { categorie: 'mobile' });
            if (!doc.title.trim()) dire('moyenne', 'A11Y-TITRE', '<title> absent ou vide');
            if (!doc.querySelector('h1')) dire('basse', 'A11Y-H1', 'Aucun <h1> dans le HTML statique (peut être rendu en JS)', null, { correctif: 'Un h1 (même visuellement masqué) donne le repère de page aux lecteurs d\'écran.' });
            if (!doc.querySelector('main,[role="main"]')) dire('basse', 'A11Y-MAIN', 'Pas de landmark <main>');
            for (const e of doc.querySelectorAll('img:not([alt])')) { sansAlt++; dire('moyenne', 'A11Y-IMG-ALT', '<img> sans alt', e, { correctif: 'alt="" si décorative, sinon texte.' }); }
            // Sans aucun contenu et avec un identifiant, un script l'écrira : la sonde « pages » regarde la page rendue.
            for (const e of doc.querySelectorAll('button,a[href]')) if (!nom(e, doc) && !(e.id && !e.firstElementChild)) { btnMuets++; dire('moyenne', 'A11Y-BOUTON-MUET', 'Bouton ou lien sans nom accessible', e, { correctif: 'aria-label="…"' }); }
            for (const e of doc.querySelectorAll('input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]),select,textarea')) if (!nom(e, doc)) { champsSansLabel++; dire('moyenne', 'A11Y-CHAMP-SANS-LABEL', `<${e.tagName.toLowerCase()}> sans label`, e); }
            for (const e of doc.querySelectorAll('[tabindex]')) if (e.tabIndex > 0) dire('basse', 'A11Y-TABINDEX-POSITIF', 'tabindex positif : casse l\'ordre naturel de tabulation', e);
            for (const e of doc.querySelectorAll('div[onclick],span[onclick],li[onclick],p[onclick]')) if (!e.hasAttribute('role') && !e.hasAttribute('tabindex')) dire('moyenne', 'A11Y-CLIC-NON-INTERACTIF', `<${e.tagName.toLowerCase()} onclick> sans rôle ni tabindex : inatteignable au clavier`, e);
            // saut de titres
            const niveaux = [...t.matchAll(/<h([1-6])\b/g)].map(x => +x[1]);
            for (let i = 1; i < niveaux.length; i++) if (niveaux[i] - niveaux[i - 1] > 1) { ctx.trouver({ gravite: 'basse', id: 'A11Y-SAUT-TITRE', categorie: 'accessibilité', titre: `Saut de titre h${niveaux[i - 1]} → h${niveaux[i]}`, fichier: r, effort: 'S' }); break; }
            if (!/skip|aller au contenu|contenu principal|assets\/js\/global\.js/i.test(t)) ctx.trouver({ gravite: 'basse', id: 'A11Y-LIEN-EVITEMENT', categorie: 'accessibilité', titre: 'Pas de lien d\'évitement (« Aller au contenu »)', fichier: r, correctif: 'Premier élément focusable : <a class="skip" href="#main">.', effort: 'S' });
        }
        // JS : éléments cliquables fabriqués sans rôle/clavier
        let divClic = 0; const liste = [];
        for (const p of js) {
            const t = ctx.lire(p), r = ctx.rel(p);
            ctx.chercher(t, /(\w+)\s*=\s*document\.createElement\(['"](?:div|span)['"]\)[\s\S]{0,300}?\b\1\.addEventListener\(\s*['"]click['"]/, (m, l) => {
                // Un conteneur qui écoute pour ses boutons (« closest ») n'est pas lui-même cliquable.
                if (!/role|tabindex|button|closest/.test(m[0] + t.slice(m.index + m[0].length, m.index + m[0].length + 160))) { divClic++; liste.push(`${r}:${l}`); }
            });
            ctx.chercher(t, /<(div|span)\b[^>]*\bclass=["'][^"']*(?:btn|button|clickable|cliquable)(?![\w-]*-(?:check|ico|texte|label))[^"']*["'][^>]*>/, (m, l) => { if (!/role=|tabindex/.test(m[0])) { divClic++; liste.push(`${r}:${l}`); } });
        }
        ctx.mesure('a11y_img_sans_alt', sansAlt); ctx.mesure('a11y_boutons_muets', btnMuets); ctx.mesure('a11y_champs_sans_label', champsSansLabel); ctx.mesure('a11y_div_cliquables_js', divClic);
        if (divClic) ctx.trouver({ gravite: 'moyenne', id: 'A11Y-DIV-CLIQUABLE-JS', categorie: 'accessibilité', titre: `${divClic} élément(s) div/span cliquable(s) créés en JS sans rôle ni tabindex`, detail: liste.slice(0, 25).join('\n'), correctif: 'Utiliser <button>, ou role="button" + tabindex="0" + gestion Entrée/Espace.', effort: 'M' });
        // focus visible
        const css = [...ctx.parcourir(ctx.abs('web', 'assets', 'css'), ctx.ext('.css'))].map(p => ctx.lire(p)).join('\n');
        const nbOutlineNone = (css.match(/outline\s*:\s*(none|0)\b/g) || []).length;
        const nbFocusVisible = (css.match(/:focus-visible/g) || []).length;
        ctx.mesure('css_outline_none', nbOutlineNone); ctx.mesure('css_focus_visible', nbFocusVisible);
        if (nbOutlineNone > nbFocusVisible) ctx.trouver({ gravite: 'moyenne', id: 'A11Y-FOCUS-SUPPRIME', categorie: 'accessibilité', titre: `${nbOutlineNone} « outline: none » pour ${nbFocusVisible} :focus-visible`, correctif: 'Chaque outline:none doit avoir son remplaçant :focus-visible.', effort: 'M' });
        if (!/prefers-reduced-motion/.test(css)) ctx.trouver({ gravite: 'moyenne', id: 'A11Y-REDUCED-MOTION', categorie: 'accessibilité', titre: 'Aucun @media (prefers-reduced-motion)', correctif: 'Couper animations/parallax/GSAP/Three pour ces utilisateurs.', effort: 'S' });
        const nbReduced = (css.match(/prefers-reduced-motion/g) || []).length;
        const jsAll = js.map(p => ctx.lire(p)).join('\n');
        const anim = (css.match(/@keyframes/g) || []).length;
        ctx.mesure('keyframes', anim); ctx.mesure('reduced_motion_css', nbReduced); ctx.mesure('reduced_motion_js', (jsAll.match(/prefers-reduced-motion/g) || []).length);
    },
};
