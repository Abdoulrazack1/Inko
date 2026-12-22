// scripts/qualite/types/globales.d.ts — ce que les scripts posent sur `window` (ARC-05)
//
// Le front n'a pas d'imports : chaque fichier pose son objet sur `window`.
// Ceci est la liste de ces objets, pour `npm run types`. `any` là où le
// module n'est pas typé : mieux vaut ne rien affirmer que de se tromper.
// Que chaque PAGE charge bien ce qu'elle lit est vérifié ailleurs
// (scripts/qualite/verifier-globales.js).

/** Un favori, tel que `GET /api/me/favorites` le rend (compte/favoris.js). */
interface Favori {
    mangaId: string;
    source: string;
    title: string | null;
    cover: string | null;
    lastChapter: number | string | null;
    category: string | null;
    status: 'reading' | 'completed' | 'planned' | 'paused' | 'dropped' | null;
    /** Surveillée pour les nouveaux chapitres, ou en sourdine. */
    notify: boolean;
    addedAt: string;
    /** null tant que la série n'a pas été vérifiée. */
    unreadCount: number | null;
    rythme: 'hebdo' | 'mensuel' | 'irregulier' | 'arret' | null;
    rythmeJours: number | null;
    etiquettes: string[];
    /** Nouveaux chapitres annoncés dans le résumé du jour (MAJ-03). */
    groupee: boolean;
    /** Fiche personnelle (BIB-07) ; null : celle de la source. */
    perso: { title?: string, titleAlt?: string, author?: string, description?: string, tags?: string[], cover?: string } | null;
    latestAt: string | null;
    checkedAt: string | null;
    /** Archivée (BIB-20) : hors des vues et des vérifications. */
    archivedAt: string | null;
    /** BIB-21 : « reprends dans deux semaines » (`le`) ou « attends dix chapitres » (`chapitres`). */
    rappel: { le: string | null; chapitres: number | null } | null;
    /** Saga ou univers (BIB-15) et rang de la série dedans. */
    saga: string | null;
    sagaRang: number | null;
    /** La même série ailleurs (BIB-09) : complète ses chapitres, et prend le relais. */
    liees: Array<{ source: string; id: string }>;
}

interface Window {
    MH: any;
    API: any;
    Storage: any;
    UserData: any;
    // Posés par hub.js et les modules « autonomes » de l'app Android.
    INKO_HUB?: string;
    INKO_TOKEN?: string;
    INKO_AUTONOME?: boolean;
    INKO_NATIF?: any;
    INKO_HORS_LIGNE?: any;
    INKO_SOURCES_EMBARQUEES?: any;
    INKO_FICHIERS_LOCAUX?: any;
    INKO_MOI_LOCAL?: any;
    Capacitor?: any;
    __TAURI__?: any;
}

/** Ce que api.js attache aux erreurs qu'il lève. */
interface Error {
    /** Code HTTP de la réponse, s'il y en a eu une. */
    status?: number;
    /** Corps JSON de la réponse. */
    data?: any;
    /** Identifiant de requête du hub, à citer dans un rapport. */
    rid?: string;
    /** Le hub n'a pas répondu du tout. */
    network?: boolean;
    horsLigne?: boolean;
    autonome?: boolean;
    portail?: boolean;
    /** Délai dépassé : déjà attendu, on ne rejoue pas. */
    delai?: boolean;
    /** Côté serveur : la source en cause (lib/source-health.js). */
    upstream?: string | boolean;
}
