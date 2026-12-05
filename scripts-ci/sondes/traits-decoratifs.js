// traits-decoratifs — un ::after décoratif posé sur un bouton ou un lien hérite de la
// zone tactile globale (global.css : top 50 %, translate, 24 px minimum à la souris,
// 44 au doigt). Un trait de 2 px y devient un pavé de couleur qui masque le libellé :
// l'onglet actif de la bibliothèque cachait « Tout » derrière un carré orange, et la
// barre d'avancement du scan était un carré au milieu du bouton.
//
// On visite chaque page, souris puis doigt, et on signale tout ::after VISIBLE (fond,
// bordure ou texte) d'un contrôle qui porte encore le minimum de la zone tactile.
// Correctif : redonner sa géométrie entière au trait (top: auto; transform: none;
// min-width: 0; min-height: 0; pointer-events: none).
'use strict';
const E = require('./_explore');

const releve = () => {
    const out = [];
    for (const el of document.querySelectorAll("button, a[href], [role='button'], summary, input[type='checkbox'], input[type='radio']")) {
        const a = getComputedStyle(el, '::after');
        if (a.content === 'none' || a.display === 'none') continue;
        const fond = a.backgroundColor;
        const visible = (fond !== 'rgba(0, 0, 0, 0)' && fond !== 'transparent')
            || (a.borderTopStyle !== 'none' && a.borderTopWidth !== '0px')
            || !['""', "''", 'normal'].includes(a.content);
        if (!visible || !['24px', '44px'].includes(a.minHeight)) continue;
        if (!el.getBoundingClientRect().width) continue;
        const nom = el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).join('.') : '');
        out.push(`${nom} : ::after ${a.width} × ${a.height} (minimum ${a.minHeight}), fond ${fond}`);
    }
    return [...new Set(out)];
};

module.exports = {
    nom: 'traits-decoratifs',
    description: 'Un ::after décoratif de bouton gonflé par la zone tactile globale',
    async run(ctx) {
        const o = await E.ouvrir(ctx, { base: 'inko_s_traits', port: 8169 });
        if (!o) return;
        try {
            const d = await E.semer(o.J, { favoris: 8 });
            const liste = E.adresses(ctx, d);
            const vus = new Map();
            for (const mobile of [false, true]) {
                const c = await E.contexte(o.nav, o.J, { mobile });
                for (const [f, u] of liste) {
                    const p = await c.newPage();
                    try {
                        await p.goto(`${o.J.url}/${u}`, { waitUntil: 'load', timeout: 20000 });
                        await p.waitForTimeout(1500);
                        for (const x of await p.evaluate(releve)) if (!vus.has(x)) vus.set(x, f);
                    } catch (e) { /* page trop lente : d'autres sondes le disent */ }
                    await p.close();
                }
                await c.close();
            }
            for (const [x, f] of vus) {
                ctx.trouver({
                    gravite: 'moyenne', id: 'TRAIT-GONFLE', categorie: 'visuel', fichier: f, effort: 'S',
                    titre: `${f} : un trait décoratif devient un pavé (${x.split(' : ')[0]})`,
                    detail: x,
                    correctif: 'Sur ce ::after : top: auto; transform: none; min-width: 0; min-height: 0; pointer-events: none.',
                });
            }
        } finally { await o.fermer(); }
    },
};
