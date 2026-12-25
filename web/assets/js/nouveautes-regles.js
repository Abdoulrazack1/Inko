// ============================================================
// nouveautes-regles.js — ce qui est nouveau, et comment le dire (MOB-28)
// ------------------------------------------------------------
// En un seul exemplaire : le hub s'en sert (server/lib/updates.js), et le
// téléphone sans PC aussi (veille-seule.js). Aucune base, aucun réseau ici :
// on reçoit une série, ses chapitres et ce qui en est lu ; on rend le dernier
// paru, ce qu'il reste à lire, et la phrase qui l'annonce.
// ============================================================
/* global module */
(function (fabrique) {
    const api = fabrique();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else window.InkoNouveautes = api;
})(() => {
    'use strict';
    const JOUR = 86400000;

    // ── Rythme de parution ─────────────────────────────────────
    // À partir des dates des derniers chapitres (au plus dix) :
    //   · « arret »      : rien depuis quatre mois ;
    //   · « irregulier » : moins de 70 % des écarts autour de l'écart médian
    //                      (entre sa moitié et son double), ou un trou de plus
    //                      de six fois la médiane — une série qui sort par
    //                      rafales (deux chapitres, puis deux mois de silence)
    //                      a une médiane courte, mais pas de cadence ;
    //   · « hebdo »      : écart médian ≤ 10 jours ;
    //   · « mensuel »    : ≤ 45 jours ; au-delà, irrégulier.
    // Moins de trois écarts datés : on ne sait pas, on ne dit rien.
    const ARRET_JOURS = 120;
    function rythmeDe(chapitres, maintenant = Date.now()) {
        const dates = (chapitres || [])
            .map((c) => (c && c.publishedAt ? new Date(c.publishedAt).getTime() : NaN))
            .filter(Number.isFinite)
            .sort((a, b) => b - a)
            .slice(0, 10);
        if (!dates.length) return null;
        if ((maintenant - dates[0]) / JOUR > ARRET_JOURS) return { rythme: 'arret', jours: null };
        // Plusieurs chapitres le même jour (sortie groupée) : un seul écart.
        const jours = [...new Set(dates.map((d) => Math.floor(d / JOUR)))];
        const ecarts = jours.slice(1).map((j, i) => jours[i] - j);
        if (ecarts.length < 3) return null;
        const tries = [...ecarts].sort((a, b) => a - b);
        const mediane = tries[Math.floor(tries.length / 2)];
        const reguliers = ecarts.filter((e) => e >= mediane / 2 && e <= mediane * 2).length;
        if (reguliers / ecarts.length < 0.7 || tries[tries.length - 1] > mediane * 6) return { rythme: 'irregulier', jours: mediane };
        if (mediane <= 10) return { rythme: 'hebdo', jours: mediane };
        if (mediane <= 45) return { rythme: 'mensuel', jours: mediane };
        return { rythme: 'irregulier', jours: mediane };
    }

    // ── Plusieurs sources pour une série (BIB-09) ──────────────
    const ID_MAX = 191;   // largeur de chapter_id en base
    const nombre = (c) => { const n = parseFloat(c.chapter); return Number.isFinite(n) ? n : null; };
    const idLie = (source, id) => `@${source}~${id}`;
    /**
     * Les chapitres de la série, plus ceux que seules les autres sources ont.
     * @param {any[]} chapitres  ceux de la source de la série, du plus récent au plus ancien
     * @param {Array<{ source: string, chapitres: any[] }>} autres
     */
    function completer(chapitres, autres) {
        const vus = new Set(chapitres.map(nombre).filter((n) => n !== null)), ajouts = [];
        for (const { source, chapitres: liste } of autres) {
            for (const c of liste) {
                const n = nombre(c), id = idLie(source, c.id);
                if (n === null || vus.has(n) || id.length > ID_MAX) continue;
                vus.add(n);
                ajouts.push({ ...c, id, source });
            }
        }
        if (!ajouts.length) return chapitres;
        return [...chapitres, ...ajouts].sort((a, b) => (nombre(b) ?? -Infinity) - (nombre(a) ?? -Infinity));
    }

    // Au-delà de deux mois sans chapitre, une parution est un RETOUR : c'est
    // souvent ce qui a fait mettre la série en pause, ou l'abandonner.
    const RETOUR_JOURS = 60;

    /**
     * Ce qu'une série a de neuf.
     * @param {{ mangaId: string, source?: string|null, title?: string|null, cover?: string|null, status?: string|null, category?: string|null,
     *           lastChapter?: any, latestAt?: any, groupee?: boolean }} f
     * @param {any[]} chapitres du plus récent au plus ancien, au moins un
     * @param {{ lus: { has(n: any): boolean }, position: any }} ou  les numéros lus, et le chapitre où l'on en est
     */
    function examiner(f, chapitres, { lus, position }) {
        const latest = chapitres[0];
        // « Non lu » = APRÈS l'endroit où l'on en est. Beaucoup de lecteurs
        // reprennent une série au chapitre 1192 sans avoir marqué les 1191
        // précédents : les compter comme non lus annonçait « 1192 nouveaux »
        // sur One Piece, lu à jour. Le plafond est le chapitre de la
        // PROGRESSION, pas le plus haut chapitre marqué lu : lire le 10 et le
        // 12 en sautant le 11 doit laisser le 11 à lire.
        const pc = position == null || position === '' ? NaN : Number(position), plafond = Number.isFinite(pc) ? pc : -Infinity;
        const aLire = chapitres.filter((c) => !lus.has(c.chapter) && !(Number(c.chapter) <= plafond));
        // Audit AMEL-55 : « Lire maintenant » doit ouvrir le PREMIER non lu, pas
        // le dernier paru : trois chapitres en retard en feraient sauter deux.
        const premier = aLire.length ? aLire.reduce((a, b) => (Number(a.chapter) <= Number(b.chapter) ? a : b)) : null;
        const parution = latest.publishedAt ? new Date(latest.publishedAt).getTime() : NaN;
        const avant = f.latestAt ? new Date(f.latestAt).getTime() : NaN;
        const ecart = (parution - avant) / JOUR;
        return {
            mangaId: f.mangaId,
            status: f.status || null,
            groupee: !!f.groupee,
            category: f.category || null,
            retour: Number.isFinite(ecart) && ecart >= RETOUR_JOURS ? { jours: Math.round(ecart) } : null,
            source: f.source || 'mangadex',
            title: f.title || f.mangaId,
            cover: f.cover || null,
            latest: { id: latest.id, chapter: latest.chapter, title: latest.title, publishedAt: latest.publishedAt },
            resume: premier ? { id: premier.id, chapter: premier.chapter } : null,
            // FIC-04 : le même chapitre par deux équipes n'est à lire qu'une fois.
            unreadCount: new Set(aLire.map((c) => String(c.chapter))).size,
            hasNew: f.lastChapter != null && latest.chapter > f.lastChapter,
        };
    }

    // ── L'annonce ──────────────────────────────────────────────
    /** Une série abandonnée ne s'annonce que si elle revient ; une catégorie cachée, jamais (CPT-10). */
    const aAnnoncer = (u, cachees) => !!(u.hasNew && u.latest && (u.status !== 'dropped' || u.retour) && !(u.category && cachees.has(u.category)));

    /** Le premier chapitre non lu (AMEL-55). */
    const lienDe = (u) => `/chapitre.html?manga=${encodeURIComponent(u.mangaId)}&chapter=${encodeURIComponent((u.resume || u.latest).id)}&source=${encodeURIComponent(u.source)}`;

    /** Titre et corps de la notification d'une série qui a du nouveau. */
    function contenu(u) {
        const cible = u.resume || u.latest;
        if (u.retour) {
            const mois = Math.max(2, Math.round(u.retour.jours / 30));
            return {
                title: `De retour après ${mois} mois`,
                body: `${u.title} reprend : chap. ${cible.chapter}`
                    + (u.status === 'paused' || u.status === 'dropped' ? ' — tu l’avais mise de côté' : ''),
            };
        }
        // Audit AMEL-53 : le compte de chapitres en retard est la seule
        // information utile quand on en a plusieurs — « Chap. 14 » ne dit pas
        // qu'il en reste trois à lire avant.
        return u.unreadCount > 1
            ? { title: `${u.unreadCount} nouveaux chapitres`, body: `${u.title} · ${u.unreadCount} chapitres à lire (reprends au ${cible.chapter})` }
            : { title: 'Nouveau chapitre', body: `${u.title} · Chap. ${cible.chapter}` };
    }

    // FON-07 : cinq annonces distinctes, et le reste dans UNE qui les résume.
    const DISTINCTES = 5;
    function resumer(titres) {
        const noms = titres.filter(Boolean);
        return {
            title: titres.length > 1 ? `${titres.length} autres séries ont de nouveaux chapitres` : 'Une autre série a un nouveau chapitre',
            body: noms.slice(0, 6).join(', ') + (noms.length > 6 ? `… (+${noms.length - 6})` : ''),
            link: '/bibliotheque.html',
        };
    }

    return { rythmeDe, idLie, completer, ID_MAX, examiner, aAnnoncer, lienDe, contenu, resumer, DISTINCTES, RETOUR_JOURS };
});
