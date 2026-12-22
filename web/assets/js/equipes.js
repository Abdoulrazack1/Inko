// ============================================================
// equipes.js — un seul exemplaire par chapitre (FIC-04), et l'équipe de
// traduction qu'on préfère (FIC-03)
// ------------------------------------------------------------
// Une source comme MangaDex propose souvent le même chapitre par plusieurs
// équipes. Elle en rend une par numéro, et les autres dans `versions` ;
// `regrouper` fait de même pour les sources qui rendent tout à la suite.
// L'exemplaire montré suit la langue de lecture, puis, par série :
//   · « Équipe préférée » : pour chaque numéro, la version de cette équipe
//     quand elle existe, la version habituelle sinon ;
//   · « Masquer les autres » : seuls les chapitres de cette équipe restent.
// Le choix est gardé sur l'appareil, série par série. Une source qui ne dit
// rien des équipes ne montre rien de tout ça.
// ============================================================
(function () {
    'use strict';
    const PREFIXE = 'inko_equipe:';

    const equipesDe = (c) => [c, ...(c.versions || [])].map((v) => v.scanlator).filter(Boolean);
    const versionsDe = (c) => (c.versions || []).some((v) => v.id === c.id) ? c.versions : [c, ...(c.versions || [])];
    /** Tous les identifiants sous lesquels ce chapitre a pu être lu. */
    const idsDe = (c) => [...new Set([c.id, ...versionsDe(c).map((v) => v.id)])];
    const contient = (c, id) => idsDe(c).some((x) => String(x) === String(id));

    const numero = (c) => { const n = parseFloat(c.chapter); return Number.isFinite(n) ? n : null; };
    const mot = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
    /**
     * Le même chapitre, publié deux fois ? Une autre langue ou une autre équipe,
     * ou le même titre juste à côté. Le même numéro seul ne suffit pas : deux
     * parties d'un chapitre, ou une numérotation reprise à chaque tome.
     */
    function meme(a, b, voisins) {
        if (a.volume && b.volume && String(a.volume) !== String(b.volume)) return false;
        if (voisins && mot(a.title) && mot(a.title) === mot(b.title)) return true;
        if (numero(a) <= 0) return false;   // zéro tient souvent lieu de « numéro inconnu »
        return (!!a.lang && !!b.lang && a.lang !== b.lang) || (!!a.scanlator && !!b.scanlator && a.scanlator !== b.scanlator);
    }

    /** Une rangée par chapitre, les autres exemplaires dans `versions`. */
    function regrouper(chapitres) {
        const parNumero = new Map(), groupes = [];
        (chapitres || []).forEach((c, i) => {
            const n = numero(c);
            const vus = n === null ? null : parNumero.get(n) || parNumero.set(n, []).get(n);
            const g = vus && vus.find((x) => x.tous.every((v) => meme(v, c, x.fin === i - 1)));
            if (g) { g.tous.push(...versionsDe(c)); g.fin = i; return; }
            const neuf = { tete: c, tous: [...versionsDe(c)], fin: i };
            groupes.push(neuf);
            if (vus) vus.push(neuf);
        });
        if (groupes.length === (chapitres || []).length) return chapitres || [];
        return groupes.map(({ tete, tous }) => (tous.length > versionsDe(tete).length
            ? { ...tete, versions: tous.map(({ id, lang, scanlator, pages, publishedAt, title, volume }) => ({ id, lang, scanlator, pages, publishedAt, title, volume })) }
            : tete));
    }

    const prendre = (c, v) => (v.id === c.id ? c
        : { ...c, id: v.id, lang: v.lang, scanlator: v.scanlator, pages: v.pages, publishedAt: v.publishedAt || c.publishedAt, title: v.title ?? c.title });
    /** Le meilleur exemplaire : la première langue de lecture, puis celui de la source. */
    function meilleur(c, versions, langues) {
        const rang = (v) => { const i = langues.indexOf(v.lang); return (i < 0 ? 99 : i) * 2 + (v.id === c.id ? 0 : 1); };
        return versions.reduce((a, b) => (rang(b) < rang(a) ? b : a));
    }

    /** Les équipes présentes, de la plus fournie à la moins fournie. */
    function lister(chapitres) {
        const n = new Map();
        for (const c of chapitres || []) {
            for (const e of new Set(equipesDe(c))) n.set(e, (n.get(e) || 0) + 1);
        }
        return [...n.entries()].map(([nom, chapitres]) => ({ nom, chapitres }))
            .sort((a, b) => b.chapitres - a.chapitres || a.nom.localeCompare(b.nom));
    }

    /** Les chapitres, dans la version de l'équipe préférée quand elle existe, dans sa langue sinon. */
    function appliquer(chapitres, pref, langues = []) {
        const equipe = pref && pref.equipe;
        if (!equipe && !langues.length) return chapitres;
        const out = [];
        for (const c of chapitres || []) {
            const siennes = equipe ? versionsDe(c).filter((v) => v.scanlator === equipe) : [];
            if (siennes.length) out.push(prendre(c, meilleur(c, siennes, langues)));
            else if (!equipe || !pref.masquer) out.push(c.versions ? prendre(c, meilleur(c, versionsDe(c), langues)) : c);
        }
        return out;
    }

    /**
     * La liste vue du lecteur. Le chapitre ouvert garde l'exemplaire qu'on lit ;
     * les autres prennent l'équipe préférée, sinon celle qu'on est en train de lire.
     */
    function pourLecture(chapitres, id, pref, langues = []) {
        const tous = regrouper(chapitres), ici = tous.find((c) => contient(c, id));
        const lu = ici && versionsDe(ici).find((v) => String(v.id) === String(id));
        const suite = lu && lu.scanlator && String(ici.id) !== String(id) ? lu.scanlator : '';
        const choisis = appliquer(tous, { equipe: (pref && pref.equipe) || suite, masquer: false }, lu && lu.lang ? [lu.lang, ...langues] : langues);
        return choisis.map((c) => (lu && contient(c, id) ? prendre(ici, lu) : c));
    }

    const langues = () => String(window.Storage?.getPref?.('readingLang') || 'fr,en').split(',').filter(Boolean);

    function lire(source, id) {
        try {
            const p = JSON.parse(localStorage.getItem(PREFIXE + source + ':' + id) || 'null');
            return p && typeof p.equipe === 'string' ? { equipe: p.equipe, masquer: !!p.masquer } : null;
        } catch (e) { return null; }
    }
    function ecrire(source, id, pref) {
        try {
            if (pref && pref.equipe) localStorage.setItem(PREFIXE + source + ':' + id, JSON.stringify({ equipe: pref.equipe, masquer: !!pref.masquer }));
            else localStorage.removeItem(PREFIXE + source + ':' + id);
        } catch (e) { /* stockage fermé : le choix vaut pour la visite */ }
    }

    window.MH = window.MH || {};
    window.MH.equipes = { lister, regrouper, versionsDe, appliquer, pourLecture, idsDe, contient, langues, lire, ecrire };
})();
