// Les réglages qu'une extension de Mihon propose pour elle-même (SRC-13) :
// langues, qualité, adresse du site, identifiants. Suwayomi les garde ; Inko les
// montre dans la feuille « Réglages » de la source.
'use strict';

const COMMUN = 'key title summary visible enabled';
// Chaque sorte a ses propres types de valeurs : sans alias, GraphQL les refuse ensemble.
const CHAMPS = `__typename
    ... on SwitchPreference { ${COMMUN} oui: currentValue ouiDefaut: default }
    ... on CheckBoxPreference { ${COMMUN} oui: currentValue ouiDefaut: default }
    ... on EditTextPreference { ${COMMUN} texte: currentValue texteDefaut: default }
    ... on ListPreference { ${COMMUN} texte: currentValue texteDefaut: default entries entryValues }
    ... on MultiSelectListPreference { ${COMMUN} liste: currentValue listeDefaut: default entries entryValues }`;
// Le type montré par Inko, et le nom de la valeur à l'envoi.
const SORTES = {
    SwitchPreference: ['toggle', 'switchState'], CheckBoxPreference: ['toggle', 'checkBoxState'], EditTextPreference: ['texte', 'editTextState'],
    ListPreference: ['select', 'listState'], MultiSelectListPreference: ['multi', 'multiSelectState'],
};
const court = (v, n) => String(v == null ? '' : v).slice(0, n);
const cleDe = (p, i) => 'x:' + (p.key || 'n' + i);

/** Une préférence de Mihon, dans la forme de lib/reglages-sources.js ; `null` si elle ne se règle pas. */
function lireUne(p, i) {
    const sorte = SORTES[p.__typename];
    if (!sorte || p.visible === false || p.enabled === false) return null;
    const type = sorte[0], valeur = type === 'toggle' ? !!p.oui : type === 'multi' ? p.liste || [] : p.texte ?? p.texteDefaut ?? '';
    const defaut = type === 'toggle' ? !!p.ouiDefaut : type === 'multi' ? p.listeDefaut || [] : p.texteDefaut || '';
    const options = (p.entryValues || []).map((v, n) => ({ valeur: String(v), libelle: court((p.entries || [])[n] ?? v, 120) }));
    const choisie = options.find((o) => o.valeur === valeur);
    // Mihon répète souvent la valeur en résumé : le champ la montre déjà.
    const aide = court(p.summary, 400).trim(), redite = /%s/.test(aide) || aide === valeur || (choisie && aide === choisie.libelle);
    return { position: i, envoi: sorte[1], valeur, reglage: { cle: cleDe(p, i), type, libelle: court(p.title || p.key, 120), aide: redite ? '' : aide, defaut, ...(options.length ? { options } : {}) } };
}

const ranger = (liste) => (liste || []).map(lireUne).filter(Boolean);

function admise({ reglage: r }, v) {
    const permises = (r.options || []).map((o) => o.valeur);
    if (r.type === 'toggle') return typeof v === 'boolean';
    if (r.type === 'multi') return Array.isArray(v) && v.every((x) => permises.includes(x));
    return typeof v === 'string' && v.length <= 2000 && (r.type === 'texte' || permises.includes(v));
}

/** @param {any} c @param {string} source @param {() => void} oublier vide les listes gardées de la source */
function reglages(c, source, oublier) {
    const { graphql } = require('./suwayomi');
    const lire = async () => ranger((await graphql(c, `query ($s: LongString!) { source(id: $s) { preferences { ${CHAMPS} } } }`, { s: source })).source?.preferences);
    return {
        async lire() {
            const l = await lire();
            return { reglages: l.map((x) => x.reglage), valeurs: Object.fromEntries(l.map((x) => [x.reglage.cle, x.valeur])) };
        },
        async ecrire(/** @type {Record<string, any>} */ valeurs) {
            let l = await lire();
            const voulues = Object.entries(valeurs).filter(([cle]) => l.some((x) => x.reglage.cle === cle));
            // Tout est vérifié avant le premier envoi : un refus ne laisse rien à moitié.
            for (const [cle, v] of voulues) {
                const x = l.find((y) => y.reglage.cle === cle);
                if (!admise(x, v)) throw c.erreur(`Valeur refusée pour « ${x.reglage.libelle} »`, 400);
            }
            for (const [cle, v] of voulues) {
                // Un réglage peut en montrer ou en cacher d'autres : sa place se relit à chaque fois.
                const x = l.find((y) => y.reglage.cle === cle);
                if (!x || JSON.stringify(x.valeur) === JSON.stringify(v)) continue;
                const d = await graphql(c, `mutation ($i: UpdateSourcePreferenceInput!) { updateSourcePreference(input: $i) { preferences { ${CHAMPS} } } }`, { i: { source, change: { position: x.position, [x.envoi]: v } } });
                l = ranger(d.updateSourcePreference?.preferences);
            }
            oublier();
        },
    };
}

module.exports = { reglages };
