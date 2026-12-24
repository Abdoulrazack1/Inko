// ROM-15 : un moteur de voix qui tourne chez soi, par l'interface qu'ont adoptée
// Kokoro-FastAPI et ses semblables : /v1/audio/voices et /v1/audio/speech.
'use strict';

// Kokoro range ses voix par une lettre de langue, puis « f » ou « m » : ff_siwis est française.
const LANGUES = { a: 'en-US', b: 'en-GB', e: 'es', f: 'fr', h: 'hi', i: 'it', j: 'ja', p: 'pt-BR', z: 'zh' };
/** @type {[RegExp, string][]} */
const SORTES = [[/^ID3/, 'audio/mpeg'], [/^\xff[\xe0-\xff]/, 'audio/mpeg'], [/^RIFF/, 'audio/wav'], [/^OggS/, 'audio/ogg']];

/** Le type d'un son d'après ses premiers octets, ou null si ce n'en est pas un. */
const sorte = (octets) => (SORTES.find(([motif]) => motif.test(octets.subarray(0, 4).toString('latin1'))) || [])[1] || null;

function lireVoix(v) {
    const id = String((typeof v === 'string' ? v : v && (v.id || v.voice_id || v.name)) || '');
    if (!/^[\w .+()-]{1,80}$/.test(id)) return null;
    const k = /^([abefhijpz])([fm])_([a-z0-9]+)$/.exec(id), langue = v && (v.language || v.lang);
    const nom = k ? k[3][0].toUpperCase() + k[3].slice(1) : String((v && v.name) || id).slice(0, 80);
    return { id, nom, lang: k ? LANGUES[k[1]] : /^[a-z]{2,3}([-_]\w{2,4})?$/i.test(langue || '') ? langue.replace('_', '-') : '' };
}

// Une page introuvable : l'adresse mène à un autre programme.
const absente = (e) => { if (e.reponse === 404) return null; throw e; };
const entetes = (c) => (c.secret ? { Authorization: 'Bearer ' + c.secret } : {});

/** Les voix du moteur, et une phrase dite pour de vrai : une liste ne prouve pas qu'il parle. */
async function essayer(c) {
    const l = await c.demander('/v1/audio/voices', { delai: 15_000, headers: entetes(c) }).catch(absente);
    const brutes = Array.isArray(l) ? l : (l && (l.voices || l.data)) || [];
    const voix = (Array.isArray(brutes) ? brutes : []).map(lireVoix).filter(Boolean).slice(0, 400);
    if (!voix.length) throw c.erreur('Cette adresse n’est pas celle d’un moteur de voix.', 502);
    const m = await c.demander('/v1/models', { delai: 15_000, headers: entetes(c) }).catch(() => null);
    const modeles = ((m && Array.isArray(m.data) && m.data) || []).map((x) => String((x && x.id) || '')).filter((x) => x && x.length <= 100);
    const infos = { modele: modeles.find((x) => x === 'kokoro') || modeles.find((x) => /kokoro|tts|piper|voice/i.test(x)) || modeles[0] || 'kokoro', voix };
    await parler({ ...c, infos }, { texte: '1, 2, 3.', voix: voix[0].id });
    return infos;
}

async function parler(c, { texte, voix }) {
    const octets = Buffer.from(await c.demander('/v1/audio/speech', {
        method: 'POST', type: 'arraybuffer', headers: entetes(c),
        data: { model: c.infos.modele, input: texte, voice: voix, response_format: 'mp3', speed: 1 },
    }));
    if (!sorte(octets)) throw c.erreur('Le moteur a rendu une réponse illisible.', 502);
    return octets;
}

const resumer = (infos) => ({ voix: (infos.voix || []).length, langues: [...new Set((infos.voix || []).map((v) => v.lang.split('-')[0]).filter(Boolean))] });

module.exports = { exemple: 'http://192.168.1.20:8880', essayer, parler, resumer, sorte };
