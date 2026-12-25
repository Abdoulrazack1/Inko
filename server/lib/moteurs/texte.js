// LEC-15 : Tesseract, qui lit le texte d'une image (hertzg/tesseract-server, par le réseau).
'use strict';

// Une image blanche : la lire ne rend rien, mais dit si la langue est installée.
const BLANCHE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAGAAAAAoCAAAAAAk+KDlAAAAKUlEQVR42u3NMQ0AAAwDoPo33arYsQQMkB6LQCAQCAQCgUAgEAgEf4IBBffx08fFnAwAAAAASUVORK5CYII=', 'base64');
/** Nos langues, et le nom de leur modèle chez Tesseract. Le japonais des bulles s'écrit de haut en bas. */
const MODELES = {
    fr: ['fra'], en: ['eng'], es: ['spa'], de: ['deu'], it: ['ita'], pt: ['por'], pl: ['pol'], ru: ['rus'],
    ja: ['jpn_vert', 'jpn'], ko: ['kor'], zh: ['chi_sim'],
};
const SANS_ESPACES = new Set(['ja', 'zh']);
const BLOC = 6, BLOC_VERTICAL = 5, EPARS = 11;

/** @returns {Promise<string|null>} le texte brut, ou null quand Tesseract s'est arrêté (langue absente) */
async function lireAvec(c, octets, modele, mode) {
    const corps = new FormData();
    corps.append('options', JSON.stringify({ languages: [modele], pageSegmentationMethod: mode, dpi: 300 }));
    corps.append('file', new Blob([octets]), 'bulle');
    const r = await c.demander('/tesseract', { method: 'POST', data: corps, headers: c.secret ? { Authorization: 'Bearer ' + c.secret } : {}, delai: 60_000, max: 2 * 1024 * 1024 });
    const d = (r && r.data) || r;
    if (!d || typeof d.stdout !== 'string') throw c.erreur('Cette adresse n’est pas celle d’un serveur Tesseract.', 502);
    return d.exit && d.exit.code ? null : d.stdout;
}

/** Le serveur ne liste pas ses langues : on lui en fait lire une image blanche dans chacune. */
async function essayer(c) {
    const langues = [];
    for (const [code, modeles] of Object.entries(MODELES)) {
        const presents = [];
        for (const m of modeles) {
            const t = await lireAvec(c, BLANCHE, m, BLOC).catch((e) => {
                if (e.reponse === 404) throw c.erreur('Cette adresse n’est pas celle d’un serveur Tesseract.', 502);
                if (e.reponse) return null;      // une langue absente peut aussi être une erreur du serveur
                throw e;
            });
            if (t !== null) presents.push(m);
        }
        if (presents.length) langues.push({ code, modeles: presents });
    }
    if (!langues.length) throw c.erreur('Ce serveur ne sait lire aucune langue.', 502);
    return { langues };
}

/** Une bulle est une phrase coupée en lignes : on la recolle. Un blanc entre deux lignes sépare deux bulles. */
function recoller(texte, code) {
    return texte.replace(/\r|\f/g, '').split(/\n\s*\n/).map((p) => {
        const lignes = p.split('\n').map((l) => l.trim()).filter(Boolean);
        if (SANS_ESPACES.has(code)) return lignes.join('').replace(/\s+/g, '');
        return lignes.join('\n').replace(/([\p{L}])-\n(?=\p{Ll})/gu, '$1').replace(/\s+/g, ' ');
    }).filter(Boolean).join('\n').slice(0, 8000);
}

/**
 * A11-07 : une case entière. Tesseract cherche le texte partout, et prend aussi
 * des traits pour des lettres : une ligne sans vrai mot est jetée. Les lignes
 * d'une même phrase se recollent, une fin de phrase passe à la ligne.
 */
function recollerEpars(texte, code) {
    const cjc = SANS_ESPACES.has(code) || code === 'ko';
    const vraie = (l) => {
        const nu = l.replace(/\s/g, ''), lettres = (nu.match(/\p{L}/gu) || []).length;
        return cjc ? lettres >= 2 && lettres / nu.length >= .5 : /\p{L}{2,}/u.test(l) && lettres / nu.length >= .6;
    };
    const lignes = texte.replace(/\r|\f/g, '').split('\n').map((l) => l.trim()).filter((l) => l && vraie(l));
    if (SANS_ESPACES.has(code)) return lignes.map((l) => l.replace(/\s+/g, '')).join('\n').slice(0, 8000);
    return lignes.join('\n').replace(/([^.!?…»"”])\n/g, '$1 ').replace(/(\p{L})- (?=\p{Ll})/gu, '$1').slice(0, 8000);
}

async function lire(c, { octets, langue, vertical, epars }) {
    const l = (c.infos.langues || []).find((x) => x.code === langue);
    if (!l) throw c.erreur('Le moteur ne connaît pas cette langue.', 422);
    const debout = l.modeles.find((m) => m.endsWith('_vert')), droit = l.modeles.find((m) => !m.endsWith('_vert'));
    const modele = (vertical && debout) || droit || debout;
    const brut = await lireAvec(c, octets, modele, epars ? EPARS : modele === debout ? BLOC_VERTICAL : BLOC);
    if (brut === null) throw c.erreur('Le moteur n’a pas pu lire cette image.', 502);
    return (epars ? recollerEpars : recoller)(brut, langue);
}

const resumer = (infos) => ({ langues: (infos.langues || []).map((l) => l.code) });

module.exports = { exemple: 'http://192.168.1.20:8884', essayer, lire, resumer, recoller, recollerEpars };
