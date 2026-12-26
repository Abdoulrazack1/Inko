// ============================================================
// lib/kobo.js — INT-05 : les formes que lit une liseuse Kobo
// ------------------------------------------------------------
// Une Kobo demande sa bibliothèque à l'adresse écrite dans son fichier
// « Kobo eReader.conf » (api_endpoint). On y met celle d'Inko, et elle y trouve
// les EPUB importés, avec leur couverture et la page où l'on en est.
//
// ── Ne rien perdre quand le Wi-Fi coupe ─────────────────────
// La liseuse renvoie à chaque demande le jeton de synchronisation reçu à la
// précédente (x-kobo-synctoken). Chaque envoi porte un numéro de lot, gardé
// avec les livres : un lot plus récent que le jeton n'est jamais arrivé, donc
// il repart. Une liseuse remise à zéro n'a plus de jeton : tout repart.
//
// Fonctions pures, testées par server/test/kobo.test.js.
// ============================================================
'use strict';
const crypto = require('crypto');

const PAR_LOT = 100;
const ZERO = '00000000-0000-0000-0000-000000000001';
const instant = (ms) => new Date(Number(ms) || 0).toISOString().replace(/\.\d+Z$/, 'Z');

/** L'identifiant d'un livre sur la liseuse : le même à chaque fois, pour ne pas l'y mettre en double. */
function uuidDe(userId, livre) {
    const h = crypto.createHash('sha256').update(`inko-kobo:${userId}:${livre.id}:${+new Date(livre.created_at)}`).digest('hex');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// ── Le jeton de synchronisation ──
const ecrireJeton = (acces, lot) => Buffer.from(JSON.stringify({ inko: 1, acces, lot })).toString('base64');
/** Le dernier lot reçu par la liseuse ; 0 sans jeton, ou avec celui d'un autre serveur. */
function lireJeton(brut, acces, max) {
    try {
        const j = JSON.parse(Buffer.from(String(brut || ''), 'base64').toString('utf8'));
        return j && j.inko === 1 && j.acces === acces && Number.isInteger(j.lot) && j.lot > 0 && j.lot <= max ? j.lot : 0;
    } catch (e) { return 0; }
}

function lireMeta(livre) {
    if (livre.meta && typeof livre.meta === 'object') return livre.meta;
    try { return JSON.parse(livre.meta || '{}') || {}; } catch (e) { return {}; }
}
/** Ce qui change la fiche sur la liseuse. La couverture compte : elle se corrige dans Inko. */
const empreinte = (livre) => crypto.createHash('sha256')
    .update(JSON.stringify([livre.title, livre.size, livre.meta || '', livre.couverture || ''])).digest('hex');

// ── Ce qu'il faut envoyer ──
/**
 * @param {any[]} livres  les EPUB du compte : { id, uuid, empreinte, etatLe }
 * @param {any[]} envoyes ce qui a déjà été envoyé : { uuid, empreinte, lot, retire, etat_le }
 * @param {number} recu   le dernier lot arrivé
 * @returns {{ envois: { quoi: string, uuid: string, livre?: any }[], oublier: string[] }}
 */
function comparer(livres, envoyes, recu) {
    const avant = new Map(envoyes.map((e) => [e.uuid, e])), la = new Set(livres.map((l) => l.uuid));
    const envois = [], oublier = [];
    for (const livre of livres) {
        const e = avant.get(livre.uuid);
        // Supprimé sur la liseuse (2) : il n'y revient pas, sauf si elle repart de zéro.
        if (e && e.retire === 2 && recu) continue;
        if (!e || e.retire || e.lot > recu) envois.push({ quoi: 'nouveau', uuid: livre.uuid, livre });
        else if (e.empreinte !== livre.empreinte) envois.push({ quoi: 'change', uuid: livre.uuid, livre });
        else if (livre.etatLe > Number(e.etat_le)) envois.push({ quoi: 'lecture', uuid: livre.uuid, livre });
    }
    for (const e of envoyes) {
        if (la.has(e.uuid)) continue;
        if (e.retire && e.lot <= recu) oublier.push(e.uuid);
        else envois.push({ quoi: 'retire', uuid: e.uuid });
    }
    return { envois, oublier };
}

// ── Les formes ──
function droit(uuid, { cree, modifie, retire = false }) {
    return {
        Accessibility: 'Full', ActivePeriod: { From: instant(cree) }, Created: instant(cree), CrossRevisionId: uuid, Id: uuid,
        IsHiddenFromArchive: false, IsLocked: false, IsRemoved: retire, LastModified: instant(modifie), OriginCategory: 'Imported', RevisionId: uuid, Status: 'Active',
    };
}
function fiche(livre, base) {
    const m = lireMeta(livre), auteurs = (Array.isArray(m.auteurs) ? m.auteurs : []).filter(Boolean).map(String);
    const numero = parseFloat(String(m.tome || m.numero || '').replace(',', '.'));
    const f = {
        Categories: [ZERO], Genre: ZERO, ContributorRoles: auteurs.map((Name) => ({ Name })), Contributors: auteurs,
        CoverImageId: livre.uuid, CrossRevisionId: livre.uuid, EntitlementId: livre.uuid, RevisionId: livre.uuid, WorkId: livre.uuid,
        CurrentDisplayPrice: { CurrencyCode: 'USD', TotalAmount: 0 }, CurrentLoveDisplayPrice: { TotalAmount: 0 },
        Description: m.resume || '', ExternalIds: [], IsEligibleForKoboLove: false, IsInternetArchive: false, IsPreOrder: false, IsSocialEnabled: true,
        Language: /^[a-z]{2}/i.test(m.langue || '') ? m.langue.slice(0, 2).toLowerCase() : 'fr', PhoneticPronunciations: {},
        PublicationDate: instant(livre.created_at), Title: livre.title,
        DownloadUrls: ['EPUB3', 'EPUB'].map((Format) => ({ Format, Size: Number(livre.size) || 0, Url: `${base}/livre/${livre.uuid}.epub`, Platform: 'Generic' })),
    };
    if (m.editeur) f.Publisher = { Imprint: '', Name: m.editeur };
    if (m.serie) f.Series = { Id: crypto.createHash('md5').update(String(m.serie)).digest('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5'), Name: m.serie, Number: numero || 0, NumberFloat: numero || 0 };
    return f;
}
/** @param {string} uuid @param {{ part: number, partie: string|null, le: number }|null} ou  la page, ou null si le livre n'est pas commencé */
function etatDeLecture(uuid, ou, cree) {
    const quand = instant(ou ? ou.le : cree);
    const pct = ou ? Math.round(Math.max(0, Math.min(1, ou.part)) * 100) : 0;
    const marque = { LastModified: quand };
    if (ou) {
        Object.assign(marque, { ProgressPercent: pct, ContentSourceProgressPercent: 0 });
        if (ou.partie) Object.assign(marque, { Location: { Value: 'kobo.1.1', Type: 'KoboSpan', Source: ou.partie } });
    }
    return {
        EntitlementId: uuid, Created: instant(cree), LastModified: quand, PriorityTimestamp: quand,
        StatusInfo: { LastModified: quand, Status: !ou ? 'ReadyToRead' : pct >= 99 ? 'Finished' : 'Reading', TimesStartedReading: ou ? 1 : 0 },
        Statistics: { LastModified: quand }, CurrentBookmark: marque,
    };
}

/** Le rang de la partie du livre que la liseuse nomme ; -1 si on ne la reconnaît pas. */
function rangDe(source, parties) {
    let s = String(source || '').split('#')[0];
    try { s = decodeURIComponent(s); } catch (e) { /* laissé tel quel */ }
    s = s.replace(/!/g, '/').replace(/\/{2,}/g, '/').replace(/^\//, '');
    if (!s) return -1;
    const exact = parties.indexOf(s);
    return exact >= 0 ? exact : parties.findIndex((p) => p.endsWith('/' + s) || s.endsWith('/' + p));
}
/**
 * Un état reçu de la liseuse, prêt à garder ; null s'il ne dit rien.
 * @param {any} etat @param {string[]} parties @param {number} maintenant
 */
function lireEtat(etat, parties, maintenant) {
    const m = (etat && etat.CurrentBookmark) || {}, statut = etat && etat.StatusInfo && etat.StatusInfo.Status;
    const fini = statut === 'Finished';
    let part = Number(m.ProgressPercent) / 100;
    if (!Number.isFinite(part)) part = fini ? 1 : NaN;
    let rang = rangDe(m.Location && m.Location.Source, parties);
    if (Number.isNaN(part) && rang < 0) return null;
    if (Number.isNaN(part)) part = rang / parties.length;
    part = fini ? 1 : Math.max(0, Math.min(1, part));
    if (rang < 0) rang = Math.min(parties.length - 1, Math.floor(part * parties.length));
    if (!fini && !part && rang <= 0) return null;   // pas encore commencé
    const dit = Date.parse(m.LastModified || (etat && etat.LastModified) || '');
    return { part, rang: Math.max(0, rang), le: Number.isFinite(dit) && dit > 0 ? Math.min(dit, maintenant) : maintenant };
}

/** Les adresses que la liseuse demande au démarrage. Tout reste chez Inko : rien ne part chez Kobo. */
function ressources(base) {
    const v1 = {
        affiliaterequest: 'affiliate', assets: 'assets', configuration_data: 'configuration', deals: 'deals',
        content_access_book: 'products/books/{ProductId}/access', delete_entitlement: 'library/{Ids}', delete_tag: 'library/tags/{TagId}',
        device_auth: 'auth/device', device_refresh: 'auth/refresh', featured_lists: 'products/featured', get_tests_request: 'analytics/gettests',
        library_book: 'user/library/books/{LibraryItemId}', library_items: 'user/library', library_metadata: 'library/{Ids}/metadata', library_sync: 'library/sync',
        post_analytics_event: 'analytics/event', products: 'products', reading_state: 'library/{Ids}/state', tag_items: 'library/tags/{TagId}/Items', tags: 'library/tags',
        user_loyalty_benefits: 'user/loyalty/benefits', user_profile: 'user/profile', user_recommendations: 'user/recommendations', user_wishlist: 'user/wishlist',
    };
    return {
        ...Object.fromEntries(Object.entries(v1).map(([k, c]) => [k, `${base}/v1/${c}`])),
        image_host: new URL(base).origin,
        image_url_template: `${base}/couverture/{ImageId}/{Width}/{Height}/false/image.jpg`,
        image_url_quality_template: `${base}/couverture/{ImageId}/{Width}/{Height}/{Quality}/{IsGreyscale}/image.jpg`,
        kobo_audiobooks_enabled: 'False', kobo_nativeborrow_enabled: 'False', kobo_onestorelibrary_enabled: 'False', kobo_subscriptions_enabled: 'False',
        kobo_superpoints_enabled: 'False', kobo_wishlist_enabled: 'False',
    };
}

module.exports = { PAR_LOT, UUID, instant, uuidDe, ecrireJeton, lireJeton, empreinte, comparer, droit, fiche, etatDeLecture, rangDe, lireEtat, ressources };
