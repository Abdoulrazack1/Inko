// axe-core dans la page, une fois ses données là : partagé par les essais
// d'accessibilité (a11y.spec.js, a11y-toutes.spec.js).
'use strict';
const fs = require('fs');
const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

async function analyser(page, opts = {}) {
    // Les transitions CSS faussent la mesure de contraste : un élément saisi
    // en plein fondu a une couleur composée avec son fond, et axe la juge
    // insuffisante. C'est ainsi que le recensement a rapporté 25 violations
    // que le même parcours, rejoué, ne retrouvait pas — un chiffre fantôme est
    // pire qu'aucun chiffre. On fige donc l'animation avant d'analyser.
    await page.addStyleTag({ content: `*, *::before, *::after {
        transition: none !important; animation: none !important;
    }` });
    await page.waitForTimeout(250);
    await page.addScriptTag({ content: AXE });
    await page.evaluate((aaa) => { window.__aaa = aaa; }, !!opts.aaa);
    return page.evaluate(async () => {
        const res = await window.axe.run(document, {
            // WCAG 2.1 niveau AA : la cible que l'audit a retenue.
            // Le theme « contraste » vise AAA : on ajoute alors la regle
            // color-contrast-enhanced (7:1), sinon on ne verifierait de lui
            // que ce qu'on verifie deja partout ailleurs.
            runOnly: window.__aaa
                ? { type: 'rule', values: ['color-contrast-enhanced'] }
                : { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
        });
        return res.violations.map(v => ({
            id: v.id,
            impact: v.impact,
            aide: v.help,
            nb: v.nodes.length,
            exemples: v.nodes.slice(0, 3).map(n => n.html.slice(0, 120)),
        }));
    });
}

/** Ce qui empêche réellement d'utiliser la page. `rapport` se lit dans l'échec. */
async function bloquantes(page) {
    const l = (await analyser(page)).filter((v) => v.impact === 'critical' || v.impact === 'serious');
    return { nombre: l.length, rapport: l.map((v) => `  ${v.impact.toUpperCase()} ${v.id} (${v.nb}) — ${v.aide}\n    ${v.exemples.join('\n    ')}`).join('\n') };
}

module.exports = { analyser, bloquantes };
