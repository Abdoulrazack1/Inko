// DEC-11 : Ollama, qui transforme un texte en nombres. Deux textes de sens proche donnent des nombres proches.
'use strict';

// Les modèles faits pour ça, du meilleur en plusieurs langues au plus courant.
const CONNUS = [/^bge-m3/i, /embed/i, /e5/i, /minilm/i, /^bge/i, /gte/i];

/** Certains modèles veulent savoir s'ils lisent une question ou une réponse. */
function consigne(modele, question) {
    if (/nomic/i.test(modele)) return question ? 'search_query: ' : 'search_document: ';
    if (/e5/i.test(modele)) return question ? 'query: ' : 'passage: ';
    return '';
}

async function essayer(c) {
    const l = await c.demander('/api/tags', { delai: 15_000, headers: entetes(c) }).catch((e) => { if (e.reponse === 404) return null; throw e; });
    if (!l || !Array.isArray(l.models)) throw c.erreur('Cette adresse n’est pas celle d’un serveur Ollama.', 502);
    const noms = l.models.map((m) => m && m.name).filter((n) => typeof n === 'string' && /^[\w./:-]{1,120}$/.test(n));
    const modele = CONNUS.map((r) => noms.find((n) => r.test(n))).find(Boolean);
    if (!modele) throw c.erreur('Ce serveur n’a pas de modèle pour comparer des textes. Lance d’abord « ollama pull bge-m3 ».', 502);
    const [v] = await nombres({ ...c, infos: { modele } }, ['essai'], true);
    return { modele, dimensions: v.length };
}
const entetes = (c) => (c.secret ? { Authorization: 'Bearer ' + c.secret } : {});

/** @returns {Promise<number[][]>} un vecteur par texte, dans l'ordre */
async function nombres(c, textes, question) {
    const { modele, dimensions } = c.infos, avant = consigne(modele, question);
    const r = await c.demander('/api/embed', { method: 'POST', data: { model: modele, input: textes.map((t) => avant + t), truncate: true }, headers: entetes(c), delai: 300_000 });
    const v = r && r.embeddings;
    const bons = Array.isArray(v) && v.length === textes.length
        && v.every((x) => Array.isArray(x) && x.length > 8 && x.length <= 8192 && x.length === (dimensions || v[0].length) && x.every(Number.isFinite));
    if (!bons) throw c.erreur('Le moteur a rendu une réponse illisible.', 502);
    return v;
}

const resumer = (infos) => ({ modele: infos.modele });

module.exports = { exemple: 'http://192.168.1.20:11434', essayer, nombres, resumer };
