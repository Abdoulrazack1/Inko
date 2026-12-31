// romans-regles.js — lire le catalogue de LNReader (SRC-14)
//
// Les mêmes règles sur le PC (server/lib/romans) et sur le téléphone sans PC
// (romans-telephone.js) : quelles extensions sont montrées, sous quel
// identifiant, et quels sites chacune pourra joindre.
/* global module */
((api) => {
    if (typeof module === 'object' && module.exports) module.exports = api;
    else window.InkoRomans = api;
})((() => {
    'use strict';
    const BASE = 'https://raw.githubusercontent.com/LNReader/lnreader-plugins/plugins/v3.0.0/';
    const INDEX = '.dist/plugins.min.json';
    const ID = /^lnr-[a-z0-9_-]{1,59}$/;
    const LANGUES = {
        english: 'en', français: 'fr', español: 'es', русский: 'ru', العربية: 'ar', türkçe: 'tr', 'bahasa indonesia': 'id', '中文, 汉语, 漢語': 'zh', português: 'pt',
        'tiếng việt': 'vi', ไทย: 'th', 日本語: 'ja', '조선말, 한국어': 'ko', українська: 'uk', বাংলা: 'bn', polski: 'pl', multi: 'multi',
    };
    const illisible = () => Object.assign(new Error('Le catalogue de LNReader a répondu autre chose que prévu.'), { status: 502 });

    /** Un identifiant d'Inko : assez court pour la base, sans rien qui sorte du dossier. */
    const idDe = (brut) => 'lnr-' + String(brut).toLowerCase().replace(/[^a-z0-9_-]+/g, '-').slice(0, 59);
    /** Les espaces invisibles (sens de lecture) partent avant de reconnaître la langue. */
    const langueDe = (l) => LANGUES[String(l || '').replace(/[\u200e\u200f]/g, '').trim().toLowerCase()] || 'multi';
    /** Une adresse du dépôt, ou null : l'index ne peut envoyer chercher du code ailleurs. */
    function dansDepot(adresse, base = BASE) {
        try {
            const u = new URL(String(adresse)).href, b = new URL(base).href;
            return u.toLowerCase().startsWith(b.toLowerCase()) ? b + u.slice(b.length) : null;
        } catch (e) { return null; }
    }
    /** @returns {Map<string, { id: string, nom: string, site: string, langue: string, version: string, url: string, icone: string }>} */
    function lireIndex(texte, base = BASE) {
        let d;
        try { d = JSON.parse(texte); } catch (e) { d = null; }
        if (!Array.isArray(d)) throw illisible();
        const vues = new Map();
        for (const x of d.slice(0, 2000)) {
            if (!x || typeof x.id !== 'string' || typeof x.name !== 'string') continue;
            let site;
            try { site = new URL(x.site); } catch (e) { continue; }   // « komga » attend l'adresse d'un serveur : Inko a « Mes serveurs »
            const url = dansDepot(x.url, base), id = idDe(x.id);
            if (!url || !/^https?:$/.test(site.protocol) || vues.has(id)) continue;
            vues.set(id, { id, nom: x.name.trim().slice(0, 60) || id, site: site.href, langue: langueDe(x.lang), version: String(x.version || '1.0.0').slice(0, 20), url, icone: dansDepot(x.iconUrl, base) || '' });
        }
        return vues;
    }

    /** Les sites qu'une extension pourra joindre : le sien, et ceux que son code nomme. */
    function sitesDe(site, code) {
        const h = new URL(site).hostname.replace(/^www\./, ''), nommes = [], re = /https?:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)/gi;
        for (let m; (m = re.exec(String(code)));) nommes.push(m[1]);
        return [h, '*.' + h, ...nommes];
    }

    /** Ce que l'écran montre. Sans catalogue, les extensions installées restent gérables. */
    function liste(vues, installees) {
        const extensions = [...vues.values()].map(({ url, ...x }) => {
            const ici = installees[x.id];
            return { ...x, installee: !!ici, maj: !!ici && ici.version !== x.version, ...(ici ? { sites: ici.hotes } : {}) };
        });
        for (const [id, x] of Object.entries(installees)) {
            if (!vues.has(id)) extensions.push({ id, nom: x.nom, site: x.site, langue: x.langue, version: x.version, icone: '', installee: true, maj: false, sites: x.hotes });
        }
        return extensions.sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
    }

    return { BASE, INDEX, ID, idDe, langueDe, dansDepot, lireIndex, sitesDe, liste };
})());
