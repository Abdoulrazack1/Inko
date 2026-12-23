// scripts/qualite/regles-eslint/sql-parametre.js — ING-01
//
// Signale une requête SQL dont un morceau vient d'une valeur, et non du code.
//
//   db.query(`SELECT * FROM t WHERE id = ${id}`)              ← signalé
//   db.query('SELECT * FROM t WHERE id = ?', [id])            ← sûr
//   db.query(`SELECT ${COLONNES} FROM t ORDER BY ${tri}`)     ← sûr si COLONNES et
//                                                               tri sont écrits ici
//
// La règle suit les noms jusqu'à leur définition dans le fichier : un texte du
// code, un assemblage de textes du code, un tableau qui n'en reçoit que de tels,
// des « ? » répétés, un nombre, ou ce que `escape` / `escapeId` a protégé. Un
// paramètre de fonction locale est suivi jusqu'à ses appels. Tout le reste est
// signalé : passer par « ? », ou expliquer sur la ligne d'au-dessus pourquoi la
// valeur est sûre :
//   // eslint-disable-next-line inko/sql-parametre -- la raison
'use strict';

const PROTEGE = new Set(['escape', 'escapeId', 'Number', 'parseInt', 'parseFloat', 'indexOf']);
const GARDE = new Set(['join', 'filter', 'slice', 'concat', 'trim', 'toLowerCase', 'toUpperCase', 'repeat', 'reverse', 'sort', 'flat', 'replace']);
const FONCTION = /^(Arrow)?Function(Expression|Declaration)$/;

const nomDe = (n) => !n ? '' : n.type === 'Identifier' ? n.name
    : n.type === 'MemberExpression' && !n.computed && n.property.type === 'Identifier' ? n.property.name : '';

/** Ce que rend une fonction : son expression, ou ses `return` sans descendre plus bas. */
function rendus(fn) {
    if (fn.body.type !== 'BlockStatement') return [fn.body];
    const out = [];
    (function voir(x) {
        if (!x || typeof x !== 'object') return;
        if (x.type === 'ReturnStatement') { out.push(x.argument); return; }
        if (FONCTION.test(x.type || '')) return;
        for (const k of Object.keys(x)) {
            if (k === 'parent') continue;
            const v = x[k];
            if (Array.isArray(v)) v.forEach(voir);
            else if (v && typeof v.type === 'string') voir(v);
        }
    })(fn.body);
    return out;
}

function analyser(sourceCode) {
    const enCours = new Set();

    function variable(noeud) {
        for (let s = sourceCode.getScope(noeud); s; s = s.upper) {
            const v = s.set.get(noeud.name);
            if (v) return v;
        }
        return null;
    }

    /** Tout ce que la variable peut contenir vient-il du code ? */
    function variableSure(v) {
        if (!v || v.defs.length !== 1) return false;
        if (enCours.has(v)) return true;   // récursion : jugée par ses autres sources
        enCours.add(v);
        try {
            const def = v.defs[0];
            if (def.type === 'Parameter') return parametreSur(v, def);
            if (def.type === 'FunctionName') return true;   // du code, rangé à côté d'un texte
            if (def.type !== 'Variable') return false;
            // for (const x of [...]) : sûr si la liste l'est.
            const boucle = def.parent.parent;
            if (boucle && boucle.type === 'ForOfStatement' && boucle.left === def.parent) {
                if (def.node.id.type === 'Identifier') return sur(boucle.right);
                // for (const [table, lignes] of [['a', x], ['b', y]]) : la même place dans chaque ligne.
                const place = def.node.id.type === 'ArrayPattern' ? def.node.id.elements.findIndex((e) => e && e.name === v.name) : -1;
                return place >= 0 && boucle.right.type === 'ArrayExpression'
                    && boucle.right.elements.every((e) => e && e.type === 'ArrayExpression' && sur(e.elements[place]));
            }
            if (def.node.id.type !== 'Identifier') return destructuree(def.node, v.name);
            return v.references.every((r) => {
                if (r.isWrite()) return !r.writeExpr || sur(r.writeExpr);
                // liste.push(…), liste.unshift(…)
                const m = r.identifier.parent;
                if (m && m.type === 'MemberExpression' && m.object === r.identifier && /^(push|unshift)$/.test(nomDe(m))
                    && m.parent.type === 'CallExpression' && m.parent.callee === m) return m.parent.arguments.every(sur);
                return true;
            });
        } finally { enCours.delete(v); }
    }

    // const [colonne, sens] = ORDRES[x] ; const { a, b } = { a: '…', b: '…' }
    function destructuree(decl, nom) {
        if (!decl.init) return false;
        if (decl.init.type === 'ObjectExpression' && decl.id.type === 'ObjectPattern') {
            const p = decl.init.properties.find((x) => x.key && nomDe(x.key) === nom);
            return !!p && sur(p.value);
        }
        return sur(decl.init);
    }

    /**
     * Les tableaux et objets écrits dans le code que `n` peut valoir, ou null si
     * l'un d'eux échappe : `ordre.sql` ou `choix[0]` se jugent alors sur la seule
     * case lue, pas sur les valeurs rangées à côté.
     */
    function formes(n, niveau = 0) {
        if (!n || niveau > 5) return null;
        if (n.type === 'ObjectExpression' || n.type === 'ArrayExpression') return [n];
        if (n.type === 'Literal') return [];
        if (n.type === 'ConditionalExpression') return reunir([n.consequent, n.alternate], niveau);
        if (n.type === 'Identifier') {
            const v = variable(n), d = v && v.defs.length === 1 ? v.defs[0] : null;
            if (!d || d.type !== 'Variable' || d.node.id.type !== 'Identifier' || v.references.filter((r) => r.isWrite()).length !== 1) return null;
            return formes(d.node.init, niveau + 1);
        }
        if (n.type === 'CallExpression' && n.callee.type === 'Identifier') {
            const fn = fonction(n.callee);
            return fn ? reunir(rendus(fn), niveau) : null;
        }
        return null;
    }
    function reunir(liste, niveau) {
        const vues = liste.map((x) => formes(x, niveau + 1));
        return vues.every(Boolean) ? vues.flat() : null;
    }
    function fonction(id) {
        const v = variable(id), d = v && v.defs.length === 1 ? v.defs[0] : null;
        const fn = d && (d.type === 'FunctionName' ? d.node : d.type === 'Variable' ? d.node.init : null);
        return fn && FONCTION.test(fn.type) ? fn : null;
    }
    function caseLue(n) {
        const cle = !n.computed ? nomDe(n) : n.property.type === 'Literal' ? n.property.value : null;
        const liste = cle === null ? null : formes(n.object);
        return !!liste && liste.length > 0 && liste.every((f) => {
            if (f.type === 'ArrayExpression') return typeof cle === 'number' && sur(f.elements[cle]);
            const p = f.properties.find((x) => x.key && (nomDe(x.key) === cle || x.key.value === cle));
            return !!p && sur(p.value);
        });
    }

    function parametreSur(v, def) {
        const fn = def.node;
        const rang = fn.params.findIndex((p) => p === def.name || (p.type === 'AssignmentPattern' && p.left === def.name));
        if (rang < 0) return false;
        if (fn.params[rang].type === 'AssignmentPattern' && !sur(fn.params[rang].right)) return false;
        const p = fn.parent;
        // colonnes.map((c) => …) : l'élément vaut ce que vaut la liste.
        if (p.type === 'CallExpression' && p.arguments[0] === fn && p.callee.type === 'MemberExpression') {
            return rang > 0 || sur(p.callee.object);
        }
        const nom = fn.id || (p.type === 'VariableDeclarator' ? p.id : null);
        if (!nom || nom.type !== 'Identifier') return false;
        const f = variable(nom);
        const appels = f ? f.references.filter((r) => r.identifier !== nom && !r.init) : [];
        return appels.length > 0 && appels.every((r) => {
            const a = r.identifier.parent;
            return a.type === 'CallExpression' && a.callee === r.identifier && (!a.arguments[rang] || sur(a.arguments[rang]));
        });
    }

    function appelSur(n) {
        const nom = nomDe(n.callee);
        if (PROTEGE.has(nom)) return true;
        if (n.callee.type === 'Identifier') {
            const fn = fonction(n.callee);
            return !!fn && rendus(fn).every(sur);
        }
        if (n.callee.type !== 'MemberExpression') return false;
        const objet = n.callee.object;
        if (nomDe(objet) === 'Math') return true;
        // Un fichier .sql du dépôt : du code, relu comme le reste.
        if (nom === 'readFileSync') return /\.sql['"`]\s*\)/.test(sourceCode.getText(n));
        if (/^(keys|values|entries)$/.test(nom) && nomDe(objet) === 'Object') return n.arguments.every(sur);
        if (nom === 'fill') return n.arguments.every(sur);
        if (nom === 'map' || nom === 'flatMap') {
            const fn = n.arguments[0];
            return !!fn && FONCTION.test(fn.type) && rendus(fn).every(sur);
        }
        if (nom === 'replace') return sur(objet) && sur(n.arguments[1]);
        return GARDE.has(nom) && sur(objet) && (nom !== 'concat' && nom !== 'join' || n.arguments.every(sur));
    }

    function sur(n) {
        if (!n) return true;
        switch (n.type) {
            case 'Literal': case 'UnaryExpression': case 'UpdateExpression': return true;
            case 'TemplateLiteral': return n.expressions.every(sur);
            case 'ConditionalExpression': return sur(n.consequent) && sur(n.alternate);
            case 'LogicalExpression': return sur(n.left) && sur(n.right);
            case 'BinaryExpression': return n.operator !== '+' || (sur(n.left) && sur(n.right));
            case 'AssignmentExpression': return sur(n.right);
            case 'ArrayExpression': return n.elements.every(sur);
            case 'SpreadElement': return sur(n.argument);
            case 'ObjectExpression': return n.properties.every((p) => p.type === 'SpreadElement' ? sur(p.argument) : sur(p.value));
            case 'ChainExpression': case 'AwaitExpression': return sur(n.expression || n.argument);
            case 'Identifier': return n.name === 'undefined' || variableSure(variable(n));
            case 'MemberExpression':
                return (!n.computed && /^(length|size)$/.test(nomDe(n))) || caseLue(n) || sur(n.object);
            case 'CallExpression': return appelSur(n);
            case 'FunctionExpression': case 'ArrowFunctionExpression': return true;
            default: return false;
        }
    }

    /** Les morceaux fautifs, au plus près de la valeur. */
    function fautes(n) {
        if (!n || sur(n)) return [];
        if (n.type === 'TemplateLiteral') return n.expressions.flatMap(fautes);
        if (n.type === 'BinaryExpression') return [...fautes(n.left), ...fautes(n.right)];
        if (n.type === 'ConditionalExpression') return [...fautes(n.consequent), ...fautes(n.alternate)];
        if (n.type === 'ObjectExpression') {
            const p = n.properties.find((x) => x.key && nomDe(x.key) === 'sql');
            return p ? fautes(p.value) : [n];
        }
        return [n];
    }
    return { fautes };
}

// Les fonctions qui envoient du SQL, et la place du texte dans leurs arguments.
// `pageSql` (compte/commun.js) habille la requête qu'on lui donne : c'est chez
// ceux qui l'appellent que le texte se juge.
const ENVOIS = { query: [0], execute: [0], pageSql: [1, 3] };

module.exports = {
    meta: {
        type: 'problem',
        docs: { description: 'requête SQL dont un morceau vient d’une valeur (ING-01)' },
        schema: [],
        messages: {
            valeur: 'Une valeur entre dans le texte de la requête : « {{quoi}} ». Passer par « ? », ou par une liste écrite dans le code. ING-01.',
        },
    },
    create(context) {
        const { fautes } = analyser(context.sourceCode);
        return {
            CallExpression(n) {
                const places = Object.hasOwn(ENVOIS, nomDe(n.callee)) ? ENVOIS[nomDe(n.callee)] : [];
                for (const f of places.flatMap((i) => fautes(n.arguments[i]))) {
                    context.report({ node: f, messageId: 'valeur', data: { quoi: context.sourceCode.getText(f).slice(0, 60) } });
                }
            },
        };
    },
};
