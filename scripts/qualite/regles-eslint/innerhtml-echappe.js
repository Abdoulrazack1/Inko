// scripts/qualite/regles-eslint/innerhtml-echappe.js — SEC-11
//
// Signale un `innerHTML` / `outerHTML` / `insertAdjacentHTML` alimenté par un
// gabarit NON étiqueté dont une interpolation n'est pas manifestement sûre.
//
//   el.innerHTML = `<b>${titre}</b>`;            ← signalé
//   el.innerHTML = `<b>${MH.esc(titre)}</b>`;    ← sûr
//   el.innerHTML = MH.html`<b>${titre}</b>`;     ← sûr (échappe par défaut)
//
// « Manifestement sûr » se lit sans exécuter le code : un littéral, un
// appel d'échappement (esc, MH.esc, encodeURIComponent…), une aide de
// global.js qui échappe elle-même (cover, icon, date…), une constante du code
// en MAJUSCULES, un nombre calculé, un gabarit MH.html — ou une combinaison
// de ceux-là (ternaire, &&, ||, gabarit imbriqué, map(...).join('')).
//
// Le reste n'est pas forcément dangereux — l'audit en a relu neuf, aucun ne
// l'était — mais sa sûreté tient à ce qu'est la valeur, AILLEURS dans le
// code. Ce sont ces lignes-là qu'il faut regarder, ou passer à MH.html.
'use strict';

const ECHAPPE = new Set([
    'esc', 'escHtml', 'escapeHtml', 'escAttr', 'echapper', 'html', 'brut',
    'encodeURIComponent', 'encodeURI', 'Number', 'parseInt', 'parseFloat',
    'toFixed', 'toLocaleString', 'fmt', 'round', 'floor', 'ceil', 'min', 'max', 'abs',
    'cover', 'icon', 'date', 'guestNotice', 'classeChiffre', 'placeholderCover', 'proxify',
]);

function nomAppele(callee) {
    if (!callee) return '';
    if (callee.type === 'Identifier') return callee.name;
    if (callee.type === 'MemberExpression' && !callee.computed && callee.property.type === 'Identifier') return callee.property.name;
    return '';
}

/** Les `return` d'un corps de fonction, sans descendre dans les fonctions imbriquées. */
function retours(corps) {
    const out = [];
    (function chercher(x) {
        if (!x || typeof x !== 'object') return;
        if (x.type === 'ReturnStatement') { out.push(x); return; }
        if (/Function/.test(x.type || '')) return;
        for (const k of Object.keys(x)) {
            if (k === 'parent') continue;
            const v = x[k];
            if (Array.isArray(v)) v.forEach(chercher);
            else if (v && typeof v.type === 'string') chercher(v);
        }
    })(corps);
    return out;
}

/** Les interpolations NON sûres d'une expression, au plus profond. */
function failles(n) {
    if (!n) return [];
    switch (n.type) {
        case 'Literal': case 'UnaryExpression': case 'UpdateExpression': return [];
        case 'TemplateLiteral': return n.expressions.flatMap(failles);
        case 'TaggedTemplateExpression': return nomAppele(n.tag) === 'html' ? [] : [n];
        case 'ConditionalExpression': return [...failles(n.consequent), ...failles(n.alternate)];
        case 'LogicalExpression': return [...failles(n.left), ...failles(n.right)];
        case 'BinaryExpression':
            // Arithmétique ou comparaison : un nombre, un booléen. Concaténation : chaque côté.
            return n.operator === '+' ? [...failles(n.left), ...failles(n.right)] : [];
        case 'MemberExpression':
            if (!n.computed && n.property.type === 'Identifier' && /^(length|size)$/.test(n.property.name)) return [];
            // ICON.radio, CONN_LOGOS.anilist : constantes du code.
            if (n.object.type === 'Identifier' && /^[A-Z][A-Z0-9_]+$/.test(n.object.name)) return [];
            return [n];
        case 'CallExpression': {
            const nom = nomAppele(n.callee);
            if (ECHAPPE.has(nom)) return [];
            // xs.map(x => ...).join('') : on descend dans ce que rend la fonction.
            if (nom === 'join' && n.callee.type === 'MemberExpression') {
                const m = n.callee.object;
                if (m.type === 'CallExpression' && nomAppele(m.callee) === 'map') {
                    const fn = m.arguments[0];
                    if (fn && (fn.type === 'ArrowFunctionExpression' || fn.type === 'FunctionExpression')) {
                        if (fn.body.type !== 'BlockStatement') return failles(fn.body);
                        const r = retours(fn.body);
                        return r.length ? r.flatMap(x => failles(x.argument)) : [n];
                    }
                }
            }
            return [n];
        }
        default: return [n];
    }
}
const estSur = (n) => failles(n).length === 0;

const PROPRIETES = new Set(['innerHTML', 'outerHTML']);

module.exports = {
    meta: {
        type: 'problem',
        docs: { description: 'innerHTML alimenté par une interpolation non échappée (SEC-11)' },
        schema: [],
        messages: {
            nonEchappe: 'Interpolation non échappée dans du HTML : passer par MH.html`…` (échappe par défaut) ou MH.esc(…). SEC-11.',
        },
    },
    create(context) {
        const verifier = (valeur) => {
            if (!valeur || valeur.type !== 'TemplateLiteral') return;
            for (const faille of failles(valeur)) context.report({ node: faille, messageId: 'nonEchappe' });
        };
        return {
            AssignmentExpression(n) {
                const g = n.left;
                if (g.type === 'MemberExpression' && !g.computed && g.property.type === 'Identifier'
                    && PROPRIETES.has(g.property.name)) verifier(n.right);
            },
            CallExpression(n) {
                if (nomAppele(n.callee) === 'insertAdjacentHTML') verifier(n.arguments[1]);
            },
        };
    },
    _internes: { estSur, failles },
};
