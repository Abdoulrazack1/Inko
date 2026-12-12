// Saisies qu'aucune route ne doit recevoir (TST-02).
'use strict';

// Un objet JSON qui redéfinit `toString` ou `valueOf` fait lever toute
// conversion en texte (`String(x)`, `${x}`) : neuf routes répondaient 500. Ce
// n'est le nom d'aucune donnée de l'application. `__proto__` et `constructor`
// n'ont rien à y faire non plus (pollution de prototype).
const INTERDITS = ['toString', 'valueOf', '__proto__', 'constructor'];
const PROFONDEUR = 4;   // au-delà, ce sont des réglages libres, jamais convertis

function piege(v, n = 0) {
    if (!v || typeof v !== 'object' || n > PROFONDEUR) return false;
    if (!Array.isArray(v) && INTERDITS.some((c) => Object.prototype.hasOwnProperty.call(v, c))) return true;
    for (const c of Object.keys(v)) if (piege(v[c], n + 1)) return true;
    return false;
}

const refuser = (res) => res.status(400).json({ error: 'Saisie invalide', code: 'SAISIE_INVALIDE' });

/** Refuse les objets piégés, dans le corps comme dans l'adresse. */
function saisieSaine(req, res, next) {
    return piege(req.body) || piege(req.query) ? refuser(res) : next();
}

/** Refuse un champ présent qui n'est pas du texte. */
const champsTexte = (...noms) => (req, res, next) => {
    const b = req.body || {};
    return noms.some((c) => b[c] != null && typeof b[c] !== 'string') ? refuser(res) : next();
};

module.exports = { saisieSaine, champsTexte, piege };
