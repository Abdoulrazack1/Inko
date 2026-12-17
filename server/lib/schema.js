// ============================================================
// lib/schema.js — chaque entrée validée par un schéma déclaré (ING-06)
// ------------------------------------------------------------
// Une route d'écriture déclare, à côté de son chemin, la forme de ce qu'elle
// accepte. Un champ présent du mauvais type est refusé par un 400 qui le
// nomme, AVANT le contrôleur : celui-ci n'a plus à se défendre contre un
// tableau à la place d'un texte, et l'erreur dit quoi corriger.
//
// Les champs non déclarés passent tels quels (compatibilité avec les clients
// existants). `null` vaut « absent », sauf pour un champ requis.
//
//   router.post('/me/favorites', auth.authRequired,
//       schema({ mangaId: T.id().requis(), title: T.texte(512) }), User.addFavorite);
//
// Un test (schema-routes.test.js) interdit toute NOUVELLE route d'écriture
// sans schéma ; la liste des anciennes qui n'en ont pas encore ne peut que
// raccourcir.
// ============================================================
'use strict';

function type(nom, verifier, extra = {}) {
    const t = {
        nom, verifier, estRequis: false, ...extra,
        requis() { return { ...t, estRequis: true, requis: t.requis }; },
    };
    return t;
}

const entierDans = (min, max) => (v) => {
    const n = typeof v === 'string' && /^-?\d+$/.test(v.trim()) ? Number(v) : v;
    return Number.isSafeInteger(n) && n >= min && n <= max;
};

const T = {
    /** Texte d'au plus `max` caractères. */
    texte: (max = 1000) => type(`texte (${max} caractères au plus)`, (v) => typeof v === 'string' && v.length <= max, { max }),
    /** Identifiant d'œuvre, de chapitre ou de source : texte court, non vide. */
    id: (max = 191) => type('identifiant', (v) => (typeof v === 'string' && v.length > 0 && v.length <= max) || (Number.isSafeInteger(v) && v >= 0), { max }),
    /** Entier, éventuellement écrit en texte (« 12 »). */
    entier: (min = 0, max = Number.MAX_SAFE_INTEGER) => type(`entier entre ${min} et ${max}`, entierDans(min, max), { min, max }),
    /** Nombre fini (numéro de chapitre « 12.5 » compris), ou texte qui en est un. */
    nombre: () => type('nombre', (v) => (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.length <= 32 && v.trim() !== '' && Number.isFinite(Number(v)))),
    /** Numéro de chapitre : nombre, ou court texte (« 12.5 », « Extra »). */
    numero: () => type('numéro', (v) => (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.length <= 32)),
    booleen: () => type('booléen', (v) => typeof v === 'boolean'),
    /** Une valeur parmi une liste fermée. */
    parmi: (valeurs) => type(`une valeur parmi ${valeurs.join(', ')}`, (v) => valeurs.includes(v), { valeurs }),
    /** Liste d'au plus `max` éléments, chacun du type donné. */
    liste: (element, max = 1000) => type(`liste (${max} éléments au plus) de ${element.nom}`,
        (v) => Array.isArray(v) && v.length <= max && v.every((x) => x != null && element.verifier(x)), { element, max }),
    /** Objet (pas un tableau), sans regard sur son contenu. */
    objet: () => type('objet', (v) => !!v && typeof v === 'object' && !Array.isArray(v)),
    /** Accepte l'un des types donnés. */
    ou: (...types) => type(types.map((t) => t.nom).join(' ou '), (v) => types.some((t) => t.verifier(v)), { types }),
};

/** Vérifie `corps` ; renvoie null, ou { champ, attendu } pour la première faute. */
function verifier(def, corps) {
    if (corps != null && (typeof corps !== 'object' || Array.isArray(corps))) return { champ: null, attendu: 'un objet JSON' };
    const b = corps || {};
    for (const [champ, t] of Object.entries(def)) {
        const v = b[champ];
        if (v === undefined || v === null) {
            if (t.estRequis) return { champ, attendu: t.nom, manquant: true };
            continue;
        }
        if (!t.verifier(v)) return { champ, attendu: t.nom };
    }
    return null;
}

/** Middleware Express : 400 { error, code: 'SCHEMA', champ } si le corps ne convient pas. */
function schema(def) {
    const mw = (req, res, next) => {
        const faute = verifier(def, req.body);
        if (!faute) return next();
        const error = faute.champ === null ? `Le corps de la requête doit être ${faute.attendu}.`
            : faute.manquant ? `Champ « ${faute.champ} » manquant : ${faute.attendu} attendu.`
                : `Champ « ${faute.champ} » invalide : ${faute.attendu} attendu.`;
        return res.status(400).json({ error, code: 'SCHEMA', champ: faute.champ });
    };
    mw.schema = def;
    return mw;
}

module.exports = { T, schema, verifier };
