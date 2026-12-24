// ROM-16 : LibreTranslate, un traducteur libre qui tourne chez soi (AGPL, par le réseau seulement).
'use strict';
const crypto = require('crypto');
const BoundedCache = require('../bounded-cache');

// Un paragraphe déjà traduit ne l'est pas deux fois : on rouvre un chapitre, un autre compte le lit.
const memoire = new BoundedCache({ max: 6000, ttl: 7 * 24 * 3600 * 1000 });
const cleDe = (de, vers, t) => crypto.createHash('sha1').update(`${de}\n${vers}\n${t}`).digest('base64');

/** Le code du moteur pour une langue : « zh » y est parfois « zh-Hans ». */
const code = (langues, l) => (langues.find((x) => x.code === l) || langues.find((x) => x.code.split('-')[0] === l) || {}).code;

/** Les langues que le moteur connaît, et vers lesquelles il sait aller. */
async function essayer(c) {
    const l = await c.demander('/languages', { delai: 15_000 }).catch((e) => { if (e.reponse === 404) return null; throw e; });
    const langues = (Array.isArray(l) ? l : []).filter((x) => x && typeof x.code === 'string' && /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(x.code)).slice(0, 200)
        .map((x) => ({ code: x.code, vers: Array.isArray(x.targets) ? x.targets.filter((t) => typeof t === 'string').slice(0, 200) : null }));
    if (langues.length < 2) throw c.erreur('Cette adresse n’est pas celle d’un serveur LibreTranslate.', 502);
    // Sans clé quand il en faut une, /languages répond quand même : une phrase d'essai le dit.
    const { code: de, vers } = langues[0];
    await envoyer(c, de, (vers || langues.map((x) => x.code)).find((x) => x !== de), ['1']);
    return { langues };
}

async function envoyer(c, de, vers, textes) {
    const corps = (q) => ({ q, source: de, target: vers, format: 'text', ...(c.secret ? { api_key: c.secret } : {}) });
    const un = async (q) => {
        const r = await c.demander('/translate', { method: 'POST', data: corps(q) });
        const t = r && r.translatedText;
        if (Array.isArray(q) ? !(Array.isArray(t) && t.length === q.length && t.every((x) => typeof x === 'string')) : typeof t !== 'string') throw c.erreur('Le moteur a rendu une réponse illisible.', 502);
        return t;
    };
    if (textes.length === 1) return [await un(textes[0])];
    try { return await un(textes); }
    catch (e) {
        // Un serveur peut refuser les lots (LT_BATCH_LIMIT) : un paragraphe à la fois.
        if (e.reponse !== 400 && !/illisible/.test(e.message)) throw e;
        const l = [];
        for (const t of textes) l.push(await un(t));
        return l;
    }
}

async function traduire(c, { de, vers, textes }) {
    const langues = c.infos.langues || [], source = de === 'auto' ? 'auto' : code(langues, de), cible = code(langues, vers);
    const paire = langues.find((x) => x.code === source);
    if (!source || !cible || (paire && paire.vers && !paire.vers.includes(cible))) throw c.erreur('Le moteur ne connaît pas cette langue.', 422);
    const sortie = textes.map((t) => memoire.get(cleDe(source, cible, t)));
    const manquants = textes.map((_, i) => i).filter((i) => sortie[i] === undefined);
    if (manquants.length) {
        const neufs = await envoyer(c, source, cible, manquants.map((i) => textes[i]));
        manquants.forEach((i, k) => { sortie[i] = neufs[k]; memoire.set(cleDe(source, cible, textes[i]), neufs[k]); });
    }
    return sortie;
}

const resumer = (infos) => ({ langues: (infos.langues || []).map((l) => l.code) });

module.exports = { exemple: 'http://192.168.1.20:5000', essayer, traduire, resumer };
