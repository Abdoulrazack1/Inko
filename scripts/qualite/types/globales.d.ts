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

interface ParentNode {
    // `any` : la page est écrite en HTML, TypeScript ne sait pas quel élément porte cet identifiant.
    querySelector(selectors: string): any;
    querySelectorAll(selectors: string): NodeListOf<any>;
}
interface NonElementParentNode { getElementById(elementId: string): any; }
interface Document { getElementById(elementId: string): any; }
interface Element { closest(selectors: string): any; }
interface EventTarget { closest?(selectors: string): any; dataset?: any; value?: any; checked?: any; disabled?: any; files?: any; textContent?: any; tagName?: any; id?: any; classList?: any; src?: any; hidden?: any; style?: any; parentNode?: any;
    isContentEditable?: boolean; matches?(selectors: string): boolean; blur?(): void; pause?(): void; error?: any; naturalWidth?: any; open?: any; name?: any; }
// Nos événements portent leurs données dans `detail`.
interface Event { detail?: any; key?: any; }
interface HTMLFormControlsCollection { [nom: string]: any; }
// En JavaScript, deux dates se soustraient ; TypeScript le refuse.
interface DateConstructor { new (...a: any[]): any; }
interface Navigator { connection?: any; getBattery?: any; deviceMemory?: number; userAgentData?: any; wakeLock?: any; standalone?: boolean; }

declare var MH: any;
declare var API: any;
declare var AniList: any;
declare var UserData: any;
declare var THREE: any;
declare var JSZip: any;
declare var YT: any;

interface Window {
    [nom: `MH${string}`]: any;
    MH: any;
    API: any;
    Storage: any;
    UserData: any;
    // Posés par hub.js et les modules « autonomes » de l'app Android.
    INKO_HUB?: string;
    INKO_TOKEN?: string;
    INKO_AUTONOME?: boolean;
    INKO_NATIF?: any;
    INKO_ANIME4K_X2?: string;
    INKO_HORS_LIGNE?: any;
    INKO_MIHON?: any;
    INKO_ROMANS?: any;
    InkoLivresAudio?: any;
    INKO_SOURCES_EMBARQUEES?: any;
    INKO_FICHIERS_LOCAUX?: any;
    INKO_LIBARCHIVE?: any;
    INKO_MOI_LOCAL?: any;
    Capacitor?: any;
    INKO_SYNCHRO?: any;
    INKO_FOND?: any;
    INKO_EXTENSIONS?: any;
    INKO_CHEERIO?: any;
    INKO_changerHub?: any;
    INKO_toucheVolume?: any;
    __TAURI__?: any;
    // Les objets des pages.
    Theme: any;
    Downloads?: any;
    DlFile?: any;
    AniList?: any;
    NotesUI?: any;
    Music?: any;
    InkoTour?: any;
    InkoConditions?: any;
    InkoMigrationSeul?: any;
    InkoSauvegardesSeules?: any;
    InkoAnilistSeul?: any;
    InkoImportAdresse?: any;
    InkoLivreDistant?: any;
    InkoCopie?: any;
    InkoSuiviRegles?: any;
    InkoNouveautes?: any;
    InkoRomans?: any;
    InkoVeilleSeule?: any;
    InkoVeilleRetour?: any;
    InkoKoreader?: any;
    InkoKoreaderSeul?: any;
    InkoCanaux?: any;
    InkoLecteurSeul?: any;
    InkoListesSeul?: any;
    InkoParental?: any;
    InkoProfilsSeul?: any;
    InkoCanauxSeul?: any;
    INKO_FOND_SEUL?: boolean;
    InkoSuiviSeul?: any;
    imgFail?: any;
    // Le lecteur, commandé par la manette, la télécommande et les touches de volume.
    goToPage?: any;
    navStep?: any;
    changeZoom?: any;
    zoomNormal?: any;
    toggleFullscreen?: any;
    // Bibliothèques copiées dans assets/vendor.
    qrcode?: any;
    JSZip?: any;
    pdfjsLib?: any;
    YT?: any;
    onYouTubeIframeAPIReady?: any;
    // Capacités que TypeScript ne connaît pas encore.
    Translator?: any;
    SpeechRecognition?: any;
    navigation?: any;
    showDirectoryPicker?: any;
    showOpenFilePicker?: any;
    showSaveFilePicker?: any;
}

/** Ce que api.js attache aux erreurs qu'il lève. */
interface Error {
    /** Code du système ou de MariaDB : ECONNREFUSED, ER_DUP_ENTRY… */
    code?: string;
    /** Code HTTP à rendre au client. */
    httpCode?: number;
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
    /** Panne passagère : on peut réessayer, après ce délai s'il est donné. */
    transitoire?: boolean;
    retryAfter?: any;
    /** Réponse d'axios, quand l'erreur vient de lui. */
    response?: any;
    /** Côté serveur : la source en cause (lib/source-health.js). */
    upstream?: string | boolean;
}
