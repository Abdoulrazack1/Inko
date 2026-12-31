// ============================================================
// repli-chrome61.js — ce qu'esbuild n'abaisse pas, pour le WebView d'Android 8
// ------------------------------------------------------------
// Appelé par `build-mobile-www.js`, sur le PAQUET MOBILE seulement : le site et
// le bureau tournent sur des moteurs récents et gardent leur CSS tel quel.
//
// Les captures d'émulateur (MOB-07) ont montré ce que coûtaient ces propriétés
// ignorées sans erreur : logo collé au titre, boutons collés entre eux, onglet
// actif sans couleur. Trois familles :
//
//   gap en flexbox (Chrome 84)   une marge entre frères. Elle est écrite AU
//                                DÉBUT de la feuille et avec la spécificité du
//                                conteneur : une règle qui pose sa propre marge
//                                sur l'enfant (`margin-left: auto`) gagne.
//   color-mix(), min(), max(),   une valeur calculée d'avance, et l'originale
//   clamp()                      sous `@supports`. Une déclaration de repli
//                                dans la même règle ne suffirait pas : avec un
//                                `var()` dedans, l'ancien moteur ACCEPTE la
//                                ligne puis la vide au moment de l'appliquer.
//   :is(), :not() à liste        écrits en clair (Chrome 88), à la même
//                                spécificité
//   :where()                     repris en tête de feuille, sur la balise
//                                seule : il ne doit passer devant personne.
//   :focus-visible, :has()       sortis des listes : un sélecteur inconnu fait
//                                jeter la règle entière, donc ses voisins.
//
// Les valeurs sont calculées pour un téléphone de 411 px et le thème par
// défaut. Un moteur récent ne lit aucun de ces replis.
// ============================================================
'use strict';

const LARGEUR = 411, HAUTEUR = 731;
// `appearance` sans préfixe et `gap` en flexbox datent de la même version,
// Chrome 84 : on ne peut pas interroger le second, on interroge le premier.
const SANS_GAP = '@supports not (appearance: none)';
const AVEC = { melange: '@supports (color: color-mix(in srgb, red, red))', bornes: '@supports (width: min(1px, 2px))' };

/** Sans expression rationnelle : `/*` répétés sans fermeture la feraient s'emballer. */
function sansCommentaires(css) {
    let out = '', i = 0;
    for (;;) {
        const d = css.indexOf('/*', i), fin = d < 0 ? -1 : css.indexOf('*/', d + 2);
        if (d < 0) return out + css.slice(i);
        out += css.slice(i, d);
        if (fin < 0) return out;
        i = fin + 2;
    }
}

// ── Lecture ─────────────────────────────────────────────────
/** Découpe au premier niveau, hors parenthèses et guillemets. */
function decouper(texte, sep) {
    const out = []; let prof = 0, q = null, debut = 0;
    for (let i = 0; i < texte.length; i++) {
        const c = texte[i];
        if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
        if (c === '"' || c === "'") q = c;
        else if (c === '(' || c === '[') prof++;
        else if (c === ')' || c === ']') prof--;
        else if (!prof && (sep === ' ' ? /\s/.test(c) : c === sep)) { out.push(texte.slice(debut, i)); debut = i + 1; }
    }
    out.push(texte.slice(debut));
    return out.map((s) => s.trim()).filter(Boolean);
}

/** Un arbre : { tete, enfants } pour un bloc conditionnel, { tete, decls } pour une règle, { brut } pour le reste. */
function lire(css) {
    let i = 0;
    const corps = (tete) => {
        let prof = 1, q = null; const debut = i;
        for (; i < css.length && prof; i++) {
            const c = css[i];
            if (q) { if (c === '\\') i++; else if (c === q) q = null; }
            else if (c === '"' || c === "'") q = c;
            else if (c === '{') prof++;
            else if (c === '}') prof--;
        }
        const dedans = css.slice(debut, i - 1);
        if (/^@(media|supports)\b/.test(tete)) return { tete, enfants: lire(dedans) };
        if (tete[0] === '@') return { brut: `${tete} {${dedans}}` };
        return { tete, decls: decouper(dedans, ';').map((d) => { const k = d.indexOf(':'); return [d.slice(0, k).trim(), d.slice(k + 1).trim()]; }) };
    };
    const out = []; let tampon = '', q = null;
    css = sansCommentaires(css);
    while (i < css.length) {
        const c = css[i++];
        if (q) { tampon += c; if (c === '\\') tampon += css[i++]; else if (c === q) q = null; continue; }
        if (c === '"' || c === "'") { q = c; tampon += c; }
        else if (c === '{') { out.push(corps(tampon.trim())); tampon = ''; }
        else if (c === ';') { if (tampon.trim()) out.push({ brut: tampon.trim() + ';' }); tampon = ''; }
        else tampon += c;
    }
    return out;
}

const ecrireRegle = (tete, decls) => `${tete} {\n${decls.map(([p, v]) => `  ${p}: ${v};`).join('\n')}\n}`;
const ecrire = (noeuds) => noeuds.map((n) => n.brut !== undefined ? n.brut
    : n.enfants ? `${n.tete} {\n${ecrire(n.enfants)}\n}` : ecrireRegle(n.tete, n.decls)).join('\n');

// ── Valeurs ─────────────────────────────────────────────────
/** Remplace chaque appel d'une des fonctions nommées par ce que rend `f(nom, arguments)`. */
function remplacerAppels(valeur, noms, f) {
    const re = new RegExp(`(^|[^\\w-])(${noms.join('|')})\\(`, 'i');
    let reste = valeur, out = '';
    for (;;) {
        const m = re.exec(reste);
        if (!m) return out + reste;
        const ouv = m.index + m[0].length; let prof = 1, j = ouv;
        for (; j < reste.length && prof; j++) { if (reste[j] === '(') prof++; else if (reste[j] === ')') prof--; }
        const r = f(m[2].toLowerCase(), reste.slice(ouv, j - 1));
        if (r === null) return null;
        out += reste.slice(0, m.index) + m[1] + r;
        reste = reste.slice(j);
    }
}

/** Une longueur en pixels, ou null quand elle dépend du conteneur. */
function enPixels(expr) {
    let e = expr.trim();
    const dedans = remplacerAppels(e, ['min', 'max', 'clamp'], (nom, a) => {
        const v = decouper(a, ',').map(enPixels);
        if (v.some((x) => x === null)) return null;
        return '(' + (nom === 'clamp' ? Math.max(v[0], Math.min(v[1], v[2])) : Math[nom](...v)) + ')';
    });
    if (dedans === null) return null;
    e = dedans.replace(/\bcalc\(/g, '(').replace(/(\d*\.?\d+)(px|vw|vh|rem|em)\b/g, (_, n, u) =>
        String(n * { px: 1, vw: LARGEUR / 100, vh: HAUTEUR / 100, rem: 16, em: 16 }[u]));
    if (!/^[\d\s.+\-*/()]+$/.test(e)) return null;   // %, var(), env()… : pas calculable ici
    const v = Function(`return (${e})`)();
    return Number.isFinite(v) ? v : null;
}

/** Ce qui approche le mieux une borne qu'on ne sait pas calculer. */
function borne(nom, args) {
    const a = decouper(args, ','), tout = enPixels(`${nom}(${args})`);
    if (tout !== null) return Math.round(tout * 100) / 100 + 'px';
    // min(440px, 100%) : le pourcentage seul ne déborde jamais.
    if (nom === 'min') return a.find((x) => x.includes('%')) || null;
    return a.find((x) => enPixels(x) !== null) || null;
}

function couleur(texte, jetons, n = 0) {
    const t = texte.trim(); let m;
    if (n > 6) return null;
    if (t === 'transparent') return [0, 0, 0, 0];
    if (t === 'red') return [255, 0, 0, 1];
    if ((m = /^#([0-9a-f]{3,8})$/i.exec(t))) {
        const h = m[1].length < 6 ? m[1].replace(/./g, '$&$&') : m[1];
        return [0, 2, 4].map((k) => parseInt(h.slice(k, k + 2), 16)).concat(h.length > 6 ? parseInt(h.slice(6, 8), 16) / 255 : 1);
    }
    if ((m = /^rgba?\(([^)]+)\)$/i.exec(t))) { const v = m[1].split(/[\s,/]+/).filter(Boolean).map(parseFloat); return [v[0], v[1], v[2], v[3] === undefined ? 1 : v[3]]; }
    if ((m = /^var\(\s*(--[\w-]+)\s*(?:,([\s\S]*))?\)$/.exec(t))) {
        const pose = jetons.get(m[1]);
        return pose !== undefined ? couleur(pose, jetons, n + 1) : m[2] ? couleur(m[2], jetons, n + 1) : null;
    }
    return null;
}

/** color-mix(in srgb, A p%, B), en clair. */
function melanger(args, jetons) {
    const [, a, b] = decouper(args, ',');
    const part = (x) => { const m = /\s+([\d.]+)%$/.exec(x); return m ? { c: x.slice(0, m.index), p: m[1] / 100 } : { c: x, p: null }; };
    const A = part(a), B = part(b);
    const p = A.p !== null ? A.p : B.p !== null ? 1 - B.p : 0.5;
    // Deux teintes du thème, ou un voile épais : on garde la dominante telle
    // quelle. Un calcul figerait les couleurs d'un seul thème.
    if (B.c !== 'transparent' && /var\(/.test(B.c)) return p >= 0.5 ? A.c : B.c;
    if (B.c === 'transparent' && /^var\(/.test(A.c) && p >= 0.4) return A.c;
    // Un voile fin tiré de l'encre ou du papier s'inverse avec le thème : un
    // gris se voit sur les deux.
    if (B.c === 'transparent' && /^(var\(\s*--(text|bg)|currentColor)/i.test(A.c)) return `rgba(128, 128, 128, ${p})`;
    const ca = couleur(A.c, jetons), cb = couleur(B.c, jetons);
    if (!ca || !cb) return null;
    const al = ca[3] * p + cb[3] * (1 - p);
    const rvb = [0, 1, 2].map((k) => al ? Math.round((ca[k] * ca[3] * p + cb[k] * cb[3] * (1 - p)) / al) : 0);
    return `rgba(${rvb.join(', ')}, ${Math.round(al * 1000) / 1000})`;
}

/** Les jetons de `:root`, première définition : le thème par défaut. */
function jetonsDe(css) {
    const j = new Map();
    for (const n of lire(css)) if (n.decls && /(^|,)\s*:root\s*(,|$)/.test(n.tete)) for (const [p, v] of n.decls) if (p.startsWith('--') && !j.has(p)) j.set(p, v);
    return j;
}

// ── Sélecteurs ──────────────────────────────────────────────
/** Le contenu de la parenthèse ouverte juste avant `i`, et ce qui la suit. */
function parenthese(s, i) {
    let prof = 1, j = i;
    for (; j < s.length && prof; j++) { if (s[j] === '(') prof++; else if (s[j] === ')') prof--; }
    return { dedans: s.slice(i, j - 1), apres: s.slice(j) };
}
/** [identifiants, classes, balises] d'un sélecteur. */
function specificite(sel) {
    const n = [0, 0, 0];
    const ajouter = (m) => m.forEach((x, k) => { n[k] += x; });
    let s = sel, m;
    while ((m = /:(is|not|has|where)\(/.exec(s))) {
        const { dedans, apres } = parenthese(s, m.index + m[0].length);
        if (m[1] !== 'where') ajouter(plusForte(decouper(dedans, ',')));
        s = s.slice(0, m.index) + apres;
    }
    s = s.replace(/\[[^\]]*\]/g, () => { n[1]++; return ''; })
        .replace(/::[\w-]+/g, () => { n[2]++; return ''; })
        .replace(/:[\w-]+(\([^)]*\))?/g, () => { n[1]++; return ''; })
        .replace(/#[\w-]+/g, () => { n[0]++; return ''; })
        .replace(/\.[\w-]+/g, () => { n[1]++; return ''; });
    n[2] += (s.match(/[a-z][\w-]*/gi) || []).length;
    return n;
}
const plusForte = (l) => l.map(specificite).sort((a, b) => b[0] - a[0] || b[1] - a[1] || b[2] - a[2])[0] || [0, 0, 0];
/** De quoi peser autant que `cible` : des refus toujours vrais, que tous les moteurs lisent. */
function lester(sel, cible) {
    const a = specificite(sel), d = cible.map((x, k) => x - a[k]);
    const k = d.findIndex((x) => x);
    if (k < 0 || d[k] < 0) return '';
    // Une fois passé devant sur un rang, les rangs suivants ne comptent plus : on rend l'exact quand on peut.
    return [':not(#_)', ':not(._)', ':not(x-x)'].map((t, i) => t.repeat(Math.max(0, d[i]))).join('');
}
/** `.a :is(.b, p)` donne `.a .b` et `.a p`, au même poids. Une branche à plusieurs niveaux ne s'ouvre que derrière `html`. */
function ecrireEnClair(sel) {
    const i = sel.indexOf(':is(');
    if (i < 0) return [sel];
    // Au fond d'un autre `:not(…)`, on n'y touche pas.
    if ((sel.slice(0, i).match(/\(/g) || []).length !== (sel.slice(0, i).match(/\)/g) || []).length) return [sel];
    const { dedans, apres } = parenthese(sel, i + 4), branches = decouper(dedans, ',');
    const cible = plusForte(branches), avant = sel.slice(0, i);
    // Derrière `html `, une branche à plusieurs niveaux garde son sens : la racine est au-dessus de tout.
    if (!/^html\S*\s+$/.test(avant) && branches.some((b) => /[\s>+~]/.test(b.replace(/\([^)]*\)|\[[^\]]*\]/g, '')))) return [sel];
    const coupe = avant.search(/[^\s>+~]*$/), tete = avant.slice(0, coupe), voisin = avant.slice(coupe);
    if (voisin && branches.some((b) => /^[a-z*]/i.test(b)) && /^[a-z*]/i.test(voisin)) return [sel];
    return branches.flatMap((b) => {
        const lest = lester(b, cible);
        // La balise vient toujours en premier : `.x:is(p)` donne `p.x`. Un pseudo-élément, en dernier.
        return ecrireEnClair(tete + (/^[a-z*]/i.test(b) ? b + voisin : voisin + b) + lest + apres);
    });
}
/** `:not(a, b)` refuse a et refuse b. */
const refusSepares = (sel) => sel.replace(/:not\(([^()]*,[^()]*)\)/g, (_, l) => decouper(l, ',').map((x) => `:not(${x})`).join(''));
function deplierSelecteurs(noeuds) {
    return noeuds.flatMap((n) => {
        if (n.enfants) return [{ ...n, enfants: deplierSelecteurs(n.enfants) }];
        if (!n.decls || !/:is\(|:not\([^()]*,/.test(n.tete)) return [n];
        const l = decouper(n.tete, ',').flatMap(ecrireEnClair), regle = { ...n, tete: l.join(', ') };
        const refus = l.filter((s) => /:not\([^()]*,/.test(s)).map(refusSepares).filter((s) => !INCONNU.test(s));
        // Deux refus pèsent plus qu'un seul à liste : l'ancien moteur seul les reçoit.
        return refus.length ? [regle, { tete: SANS_GAP, enfants: [{ ...n, tete: refus.join(', ') }] }] : [regle];
    });
}

/** `:where(a[href])` ne pèse rien. Pour l'ancien moteur, la balise seule, posée avant toutes les autres règles. */
function replierOu(noeuds) {
    const out = [];
    for (const n of noeuds) {
        if (n.enfants) { if (/^@media/.test(n.tete)) { const d = replierOu(n.enfants); if (d.length) out.push({ tete: n.tete, enfants: d }); } continue; }
        if (!n.decls || !n.tete.includes(':where(')) continue;
        const tetes = decouper(n.tete, ',').flatMap((s) => {
            const m = /^:where\(/.exec(s);
            if (!m) return [];
            const { dedans, apres } = parenthese(s, m[0].length);
            return decouper(dedans, ',').map((b) => (/^[a-z]/i.test(b) ? /^[a-z][\w-]*/i.exec(b)[0] : b) + apres);
        });
        if (tetes.length) out.push({ tete: [...new Set(tetes)].join(', '), decls: n.decls });
    }
    return out;
}

// ── Les replis ──────────────────────────────────────────────
const INCONNU = /:focus-visible|:has\(|:is\(|:where\(|:not\([^()]*,/;

/** Les déclarations d'une règle : celles que tous lisent, et celles à mettre sous @supports. */
function trier(decls, jetons) {
    const pour = [], garde = { melange: [], bornes: [] };
    for (const [p, v] of decls) {
        const mel = /color-mix\(/i.test(v), bor = /(^|[^\w-])(min|max|clamp)\(/i.test(v);
        if (!mel && !bor) { pour.push([p, v]); continue; }
        garde[mel ? 'melange' : 'bornes'].push([p, v]);
        let r = v;
        if (mel) r = remplacerAppels(r, ['color-mix'], (_, a) => melanger(a, jetons));
        if (bor && r) r = remplacerAppels(r, ['min', 'max', 'clamp'], borne);
        if (r) pour.push([p, r]);
    }
    return { pour, garde };
}

function replierValeurs(noeuds, jetons) {
    const out = [];
    for (const n of noeuds) {
        if (n.enfants) {
            // Une règle déjà sous `@supports` a été pensée pour ces moteurs.
            out.push(/^@supports/.test(n.tete) ? n : { tete: n.tete, enfants: replierValeurs(n.enfants, jetons) });
            continue;
        }
        if (!n.decls) { out.push(n); continue; }
        const sel = decouper(n.tete, ','), sus = sel.filter((s) => !INCONNU.test(s)), inc = sel.filter((s) => INCONNU.test(s));
        const { pour, garde } = trier(n.decls, jetons);
        for (const liste of sus.length && inc.length ? [sus, inc] : [sel]) {
            const tete = liste.join(', ');
            if (pour.length) out.push({ tete, decls: pour });
            for (const k of ['melange', 'bornes']) if (garde[k].length) out.push({ tete: AVEC[k], enfants: [{ tete, decls: garde[k] }] });
        }
    }
    return out;
}

const TOUCHE = new Set(['display', 'gap', 'column-gap', 'row-gap', 'flex-direction', 'flex-wrap', 'flex-flow']);

function appliquer(etat, decls) {
    const e = { ...etat };
    for (const [p, brut] of decls) {
        const v = brut.replace(/\s*!important$/, '');
        if (p === 'display') e.flex = /^(inline-)?flex$/.test(v);
        else if (p === 'gap') { const g = decouper(v, ' '); e.ligne = g[0]; e.colonne = g[1] || g[0]; }
        else if (p === 'column-gap') e.colonne = v;
        else if (p === 'row-gap') e.ligne = v;
        else if (p === 'flex-direction') e.sens = v;
        else if (p === 'flex-wrap') e.retour = v !== 'nowrap';
        else if (p === 'flex-flow') { e.sens = (/(row|column)(-reverse)?/.exec(v) || ['row'])[0]; e.retour = /\bwrap/.test(v); }
    }
    return e;
}

const nul = (v) => !v || /^(0|0px|normal)$/.test(v);

// `icone` : « <svg> Filtres ». Le texte nu est un élément flex, mais aucun
// sélecteur ne le voit ; l'icône, seule BALISE du bouton, porte donc la marge.
const QUI = { tous: '*', suite: '* + *', icone: 'svg:only-child' };

/** Les marges qui tiennent lieu de `gap`, pour un conteneur dans un état donné. `avant` : ce qu'une règle plus large a déjà posé. */
function marges(sel, e, avant) {
    const g = e.flex && !(nul(e.colonne) && nul(e.ligne)) ? e : null;
    const out = [];
    const pose = {};
    if (g) {
        const col = /^column/.test(g.sens || 'row'), env = /reverse$/.test(g.sens || '');
        if (g.retour && !col) { if (!nul(g.colonne)) pose['tous:margin-right'] = g.colonne; if (!nul(g.ligne)) pose['tous:margin-bottom'] = g.ligne; }
        else { const v = col ? g.ligne : g.colonne; if (!nul(v)) { pose['suite:' + (col ? (env ? 'margin-bottom' : 'margin-top') : (env ? 'margin-right' : 'margin-left'))] = v; if (!col && !env) pose['icone:margin-right'] = v; } }
    }
    for (const k of Object.keys(avant || {})) if (!(k in pose)) pose[k] = '0';
    for (const [k, v] of Object.entries(pose)) {
        const [qui, prop] = k.split(':');
        out.push({ tete: `${sel} > ${QUI[qui]}`, decls: [[prop, v]] });
    }
    return { regles: out, pose: Object.fromEntries(Object.entries(pose).filter(([, v]) => v !== '0')) };
}

/** Tous les replis de `gap` d'une feuille, dans l'ordre de la feuille. `etats` relie les feuilles entre elles. */
function replierGap(noeuds, etats) {
    const visiter = (liste, media) => {
        const out = [];
        for (const n of liste) {
            if (n.enfants) { if (/^@media/.test(n.tete) && !/print/.test(n.tete)) { const d = visiter(n.enfants, media + n.tete); if (d.length) out.push({ tete: n.tete, enfants: d }); } continue; }
            if (!n.decls || !n.decls.some(([p]) => TOUCHE.has(p))) continue;
            for (const sel of decouper(n.tete, ',')) {
                if (/::|:(before|after)\b/.test(sel) || INCONNU.test(sel)) continue;
                // `.barre.ouverte` hérite de ce qu'on sait de `.barre`.
                const dernier = sel.split(/[\s>+~]+/).pop();
                const connu = (s) => etats.get(media + '|' + s) || etats.get('|' + s);
                const base = connu(sel) || [...dernier.matchAll(/[.#][\w-]+/g)].map((m) => connu(m[0])).filter(Boolean).pop() || { etat: {}, pose: {} };
                const etat = appliquer(base.etat, n.decls);
                const { regles, pose } = marges(sel, etat, base.pose);
                out.push(...regles);
                etats.set(media + '|' + sel, { etat, pose });
            }
        }
        return out;
    };
    return visiter(noeuds, '');
}

/** `style="display:flex;gap:8px"` : même repli, par sélecteur d'attribut. */
function replierAttributs(sources) {
    const vus = new Map();
    for (const texte of sources) for (const m of texte.matchAll(/style="([^"$]*\bgap:[^"$]*)"/g)) {
        const decls = decouper(m[1], ';').map((d) => { const k = d.indexOf(':'); return [d.slice(0, k).trim(), d.slice(k + 1).trim()]; });
        const e = appliquer({}, decls);
        if (!e.flex) continue;
        // Le style tel quel, jusqu'au dernier morceau utile : deux écritures voisines ne se confondent pas.
        const sel = `[style="${m[1].replace(/\r\n/g, '\n').replace(/\\/g, '\\\\').replace(/\n/g, '\\a ')}"]`;
        if (!vus.has(sel)) vus.set(sel, marges(sel, e, {}).regles);
    }
    return [...vus.values()].flat();
}

/** `inset: auto 0 0` : esbuild n'abaisse que les valeurs simples, et Android 8 ignore le raccourci. */
function deplierInset(noeuds) {
    for (const n of noeuds) {
        if (n.enfants) deplierInset(n.enfants);
        if (!n.decls || !n.decls.some(([p]) => p === 'inset')) continue;
        n.decls = n.decls.flatMap(([p, v]) => {
            if (p !== 'inset') return [[p, v]];
            const fort = /\s*!important\s*$/.test(v) ? ' !important' : '';
            const [h, d = h, b = h, g = d] = decouper(v.replace(/\s*!important\s*$/, ''), ' ');
            return [['top', h + fort], ['right', d + fort], ['bottom', b + fort], ['left', g + fort]];
        });
    }
    return noeuds;
}

/** @param {{ jetons?: Map<string,string>, etats?: Map<string, object>, sources?: string[] }} ctx partagé entre les feuilles du paquet */
function replier(css, ctx = {}) {
    const noeuds = deplierSelecteurs(deplierInset(lire(css))), jetons = ctx.jetons || jetonsDe(css);
    const gap = [...replierOu(noeuds), ...replierAttributs(ctx.sources || []), ...replierGap(noeuds, ctx.etats || new Map())];
    const entete = []; const reste = replierValeurs(noeuds, jetons);
    while (reste.length && reste[0].brut && /^@(charset|import)/.test(reste[0].brut)) entete.push(reste.shift());
    if (gap.length) entete.push({ tete: SANS_GAP, enfants: gap });
    return ecrire([...entete, ...reste]) + '\n';
}

/** Les feuilles écrites dans un gabarit JavaScript (`MH.poserStyle('x', \`…\`)`, `style.textContent = \`…\``, `const CSS = \`…\``). */
function replierDansJs(js, ctx) {
    return js.replace(/((?:(?:\.textContent|\b(?:const|let|var)\s+\w*(?:css|style)\w*)\s*=|\bposerStyle\(\s*['"][\w-]+['"]\s*,)\s*`)((?:\\.|[^`\\])*)(`)/gi, (tout, a, css, b) => {
        const trous = [];
        const plein = css.replace(/\$\{[^{}]*\}/g, (t) => `TROU${trous.push(t) - 1}X`);
        // Une feuille commence par un sélecteur et ne contient ni balise ni échappement.
        if (/[<\\]|\$\{/.test(plein) || !/^[.#@*\w[:][^;{}]*\{[^{}]*:/.test(sansCommentaires(plein).trim())) return tout;
        return a + replier(plein, { ...ctx, sources: [] }).replace(/TROU(\d+)X/g, (_, k) => trous[k]) + b;
    });
}

module.exports = { replier, replierDansJs, jetonsDe, lire, ecrire, enPixels, melanger, ecrireEnClair, specificite, decouper };
