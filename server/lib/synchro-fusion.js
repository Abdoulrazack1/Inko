// ============================================================
// lib/synchro-fusion.js — réunir deux bibliothèques qui ont vécu chacune de leur côté (SAU-09)
// ------------------------------------------------------------
// Du calcul seulement : ni base, ni réseau. C'est la partie où une erreur
// effacerait une lecture ; elle doit pouvoir se tester entièrement.
//
// ── Trois versions, pas deux ────────────────────────────────
// Une série absente d'un côté : retirée ici, ou ajoutée là-bas ? Deux versions
// ne le disent pas. On garde donc ce que les deux hubs avaient en commun à la
// dernière synchronisation (`base`) : ce qui en diffère a changé depuis.
//   · un seul côté a changé  → l'autre le reprend, suppression comprise ;
//   · les deux ont changé    → conflit, réglé par la règle de la table ;
//   · retiré d'un côté, changé de l'autre → on garde. Perdre est pire que revoir.
// À la première fois il n'y a pas de base : on réunit, on n'efface rien.
// ============================================================
'use strict';

/**
 * Ce qui se synchronise. `cle` désigne la ligne (avec le compte), `suivi` est
 * comparé, `porte` voyage avec elle sans compter comme un changement (une
 * couverture, un dernier chapitre connu : chaque hub les tient seul à jour).
 * Suffixe « @ » : un instant ; « # » : un jour.
 * `horloge` : en cas de conflit, la version la plus récente l'emporte.
 * `parColonne` : deux champs différents de la même fiche ne se disputent pas.
 */
const TABLES = {
    favorites: {
        cle: ['manga_id'], parColonne: true, horlogeDe: { status: 'status_updated_at@' },
        suivi: ['source', 'title', 'category', 'status', 'notify', 'etiquettes', 'perso', 'archived_at@', 'rappel_le@', 'rappel_chapitres', 'saga', 'saga_rang', 'liees'],
        porte: ['cover', 'last_chapter', 'added_at@', 'status_updated_at@'],
    },
    progress: { cle: ['manga_id'], suivi: ['chapter_id', 'chapter_number', 'page', 'source', 'total_pages'], porte: ['updated_at@'], horloge: 'updated_at@' },
    read_chapters: { cle: ['chapter_id'], suivi: ['manga_id', 'chapter_number'], porte: ['read_at@'] },
    ratings: { cle: ['manga_id'], suivi: ['rating', 'review'], porte: ['created_at@', 'updated_at@'], horloge: 'updated_at@' },
    bookmarks: { cle: ['manga_id', 'chapter_id'], suivi: ['source', 'page', 'label', 'note', 'chapter_num'], porte: ['title', 'cover', 'created_at@'] },
    dates_lecture: { cle: ['manga_id'], suivi: ['debut#', 'fin#', 'relectures'], porte: ['updated_at@'], horloge: 'updated_at@' },
    collection_papier: { cle: ['manga_id'], suivi: ['source', 'title', 'total'], porte: ['cover', 'updated_at@'], horloge: 'updated_at@' },
    tomes: { cle: ['manga_id', 'numero'], suivi: ['prix', 'prete_a', 'prete_le#', 'isbn', 'achete_le#'], porte: ['created_at@'] },
    // Une note n'a pas de numéro commun aux deux hubs : elle est ce qu'elle
    // contient. La modifier, c'est en retirer une et en ajouter une ; modifiée
    // des deux côtés, les deux restent.
    reading_notes: {
        cle: ['created_at@', 'manga_id', 'chapter_id', 'page', 'body', 'kind', 'mood', 'couleur', 'pinned', 'image'], numerotee: true, suivi: [],
        porte: ['source', 'manga_title', 'cover', 'chapter_num', 'updated_at@'],
    },
};

// Une base rend « 12.00 », l'autre 12 : c'est le même chapitre. Ces colonnes-là
// seulement : un identifiant « 12.50 » n'est pas « 12.5 ».
const DECIMALES = new Set(['chapter_number', 'chapter_num', 'last_chapter', 'prix']);
function plat(v, colonne) {
    if (v === undefined || v === null) return null;
    if (typeof v === 'boolean') return v ? 1 : 0;
    return DECIMALES.has(colonne) ? Number(v) : v;
}
const lus = (ligne, colonnes) => colonnes.map((c) => plat(ligne[c], c));
const cleDe = (table, ligne) => JSON.stringify(lus(ligne, TABLES[table].cle));
const empreinte = (table, ligne) => (ligne ? JSON.stringify(lus(ligne, TABLES[table].suivi)) : null);

const plusRecent = (a, b, decalage) => (Number(a) || 0) >= (Number(b) || 0) - decalage;

/**
 * Règle un conflit. Rend la ligne à garder partout.
 * @param {string} table @param {any[]|null} base @param {any} ici @param {any} labas @param {number} decalage  horloge de là-bas moins la nôtre, en secondes
 */
function trancher(table, base, ici, labas, decalage) {
    const def = TABLES[table];
    if (!def.parColonne) {
        const nous = def.horloge ? plusRecent(ici[def.horloge], labas[def.horloge], decalage) : true;
        return { ligne: nous ? ici : labas, garde: nous ? 'ici' : 'labas', dispute: true };
    }
    const ligne = { ...ici }, camps = new Set();
    def.suivi.forEach((c, i) => {
        const a = plat(ici[c], c), b = plat(labas[c], c), o = base ? plat(base[i], c) : null;
        if (a === b) return;
        let nous;
        // Sans base, un champ vide n'est pas un choix : on prend celui qui est rempli.
        if (base ? b === o : b === null) nous = true;
        else if (base ? a === o : a === null) nous = false;
        else {
            const h = def.horlogeDe[c];
            nous = h ? plusRecent(ici[h], labas[h], decalage) : true;
            camps.add(nous ? 'ici' : 'labas');
        }
        if (!nous) { ligne[c] = labas[c]; if (def.horlogeDe[c]) ligne[def.horlogeDe[c]] = labas[def.horlogeDe[c]]; }
    });
    return { ligne, garde: camps.size === 2 ? 'deux' : [...camps][0] || null, dispute: camps.size > 0 };
}

/**
 * @param {string} table
 * @param {Object<string, any[]>|null} base  clé → valeurs suivies, à la dernière synchronisation
 * @param {any[]} ici @param {any[]} labas  les lignes des deux hubs
 */
function fusionner(table, base, ici, labas, decalage = 0) {
    const def = TABLES[table];
    const L = new Map(ici.map((l) => [cleDe(table, l), l])), R = new Map(labas.map((l) => [cleDe(table, l), l]));
    const B = base ? new Map(Object.entries(base)) : new Map();
    const r = { ici: { ecrire: [], effacer: [] }, labas: { ecrire: [], effacer: [] }, conflits: [], base: {}, connues: B.size };
    const poser = (cote, ligne, avant) => r[cote].ecrire.push({ ligne, avant });
    for (const cle of new Set([...L.keys(), ...R.keys()])) {
        const l = L.get(cle) || null, d = R.get(cle) || null, b = B.get(cle) || null;
        const el = empreinte(table, l), ed = empreinte(table, d), eb = b ? JSON.stringify(b.map((v, i) => plat(v, def.suivi[i]))) : null;
        let garde = l || d;
        if (l && d) {
            if (el === ed) { /* d'accord */ }
            else if (b && ed === eb) poser('labas', l, ed);
            else if (b && el === eb) { garde = d; poser('ici', d, el); }
            else {
                const t = trancher(table, b, l, d, decalage);
                garde = t.ligne;
                const em = empreinte(table, garde);
                if (em !== el) poser('ici', garde, el);
                if (em !== ed) poser('labas', garde, ed);
                if (t.dispute) r.conflits.push({ table, cle: l[def.cle[0]], garde: t.garde });
            }
        } else if (l) {
            if (b && el === eb) { r.ici.effacer.push({ cle, avant: el }); garde = null; } else poser('labas', l, null);
        } else if (b && ed === eb) { r.labas.effacer.push({ cle, avant: ed }); garde = null; } else poser('ici', d, null);
        if (garde) r.base[cle] = lus(garde, def.suivi);
    }
    return r;
}

/** Une bibliothèque vidée par accident ne doit pas vider l'autre. */
const EFFACER_SANS_DEMANDER = 20, PART_SANS_DEMANDER = 0.25;
const tropEffacer = (r) => ['ici', 'labas'].some((c) => r[c].effacer.length > EFFACER_SANS_DEMANDER && r[c].effacer.length > r.connues * PART_SANS_DEMANDER);

module.exports = { TABLES, FORMAT: 1, plat, cleDe, empreinte, fusionner, tropEffacer };
