// ============================================================
// parental-regles.js — ce qu'un profil enfant peut ouvrir (CPT-11)
// ------------------------------------------------------------
// En un seul exemplaire : le hub l'applique sur ses routes
// (server/lib/controle-parental.js), le téléphone sans PC sur ses sources
// (parental-seul.js). Aucune base, aucun réseau, aucune horloge ici.
//
// Les sources ne classent pas toutes leurs œuvres. Une œuvre sans
// classification passe, sauf si sa source se déclare elle-même pour adultes :
// la liste des sources permises est donc le vrai garde-fou.
// ============================================================
/* global module */
(function (fabrique) {
    const api = fabrique();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else window.InkoParental = api;
})(() => {
    'use strict';
    const NIVEAUX = ['enfant', 'ado', 'tous'];
    const ADULTE = /^(erotica|pornographic|adult|hentai|nsfw|smut)$/i;
    const SUGGESTIF = /^(suggestive|ecchi|mature)$/i;
    const TAGS_ADULTES = /^(hentai|smut|adult|pornographic|erotica)$/i;
    const TAGS_SUGGESTIFS = /^(ecchi|mature|suggestive|gore)$/i;
    const CODE = /^\d{4,8}$/;
    const plageValide = (p) => (/^([01]?\d|2[0-3])-([01]?\d|2[0-4])$/.test(p || '') ? p : null);

    /** La plage « 8-20 » ouvre de 8 h à 20 h ; « 20-8 » passe la nuit. */
    function ouvertA(c, heure) {
        if (!c || !c.plage) return true;
        const [d, f] = c.plage.split('-').map(Number), fin = f % 24;
        return d === fin || (d < fin ? heure >= d && heure < fin : heure >= d || heure < fin);
    }

    function sourcePermise(c, src) {
        if (!c) return true;
        if (!src) return false;
        if (c.classification !== 'tous' && src.nsfw) return false;
        return !c.sources || c.sources.includes(String(src.id));
    }

    /** Une œuvre (carte de liste ou fiche) que ce profil peut voir. */
    function oeuvrePermise(c, m) {
        if (!c || c.classification === 'tous') return true;
        if (!m || typeof m !== 'object') return true;
        const note = String(m.contentRating || '').trim();
        const tags = (Array.isArray(m.tags) ? m.tags : []).map((t) => String(t && t.name ? t.name : t).trim());
        if (ADULTE.test(note) || tags.some((t) => TAGS_ADULTES.test(t))) return false;
        if (c.classification === 'enfant' && (SUGGESTIF.test(note) || tags.some((t) => TAGS_SUGGESTIFS.test(t)))) return false;
        return true;
    }

    /** Une réponse de liste ou de recherche, sans ce que ce profil ne peut pas voir. */
    function filtrerListe(c, corps, sourceDe) {
        if (!corps || typeof corps !== 'object') return corps;
        if (Array.isArray(corps.results)) {
            const gardes = corps.results.filter((m) => oeuvrePermise(c, m));
            return gardes.length === corps.results.length ? corps
                : { ...corps, results: gardes, filteredOut: (corps.filteredOut || 0) + corps.results.length - gardes.length };
        }
        if (Array.isArray(corps.groups)) {
            return {
                ...corps,
                groups: corps.groups
                    .filter((g) => sourcePermise(c, sourceDe(g.source)))
                    .map((g) => (Array.isArray(g.items) ? { ...g, items: g.items.filter((m) => oeuvrePermise(c, m)) } : g)),
            };
        }
        return corps;
    }

    function messageFerme(c) {
        const [d, f] = c.plage.split('-').map(Number);
        return `La lecture est ouverte de ${d % 24} h à ${f % 24} h sur ce profil.`;
    }
    const SOURCE_FERMEE = 'Cette source n’est pas ouverte sur ce profil.';
    const OEUVRE_FERMEE = 'Cette œuvre n’est pas ouverte sur ce profil.';

    /**
     * Ce que l'écran de réglage envoie → ce qui est gardé, ou la première faute.
     * `dejaRegle` : un code existe, il peut être laissé.
     * @returns {{ faute?: { error: string, champ: string }, reglage?: any, code?: string|null }}
     */
    function lireReglage(b, dejaRegle) {
        if (!NIVEAUX.includes(b.classification)) return { faute: { error: 'Classification invalide', champ: 'classification' } };
        let sources = null;
        if (b.sources != null) {
            if (!Array.isArray(b.sources) || b.sources.length > 200 || b.sources.some((s) => typeof s !== 'string' || s.length > 64)) {
                return { faute: { error: 'Liste de sources invalide', champ: 'sources' } };
            }
            sources = [...new Set(b.sources)];
        }
        const plage = b.plage ? plageValide(b.plage) : null;
        if (b.plage && !plage) return { faute: { error: 'Horaires invalides', champ: 'plage' } };
        const code = b.code == null || b.code === '' ? null : String(b.code);
        if (code && !CODE.test(code)) return { faute: { error: 'Le code fait de 4 à 8 chiffres.', champ: 'code' } };
        if (!dejaRegle && !code) return { faute: { error: 'Choisis un code pour quitter ce profil.', champ: 'code' } };
        return { reglage: { classification: b.classification, sources, plage }, code };
    }

    return { NIVEAUX, plageValide, ouvertA, sourcePermise, oeuvrePermise, filtrerListe, messageFerme, lireReglage, SOURCE_FERMEE, OEUVRE_FERMEE };
});
