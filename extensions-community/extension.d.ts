// ============================================================
// extension.d.ts — le contrat d'une source Inko, pour l'autocomplétion (EXT-14)
// ------------------------------------------------------------
// Aucune étape de build : ce fichier ne sert qu'à l'éditeur. En tête de
// l'index.js d'une extension :
//
//     // @ts-check
//     /** @type {import('../extension').Source} */
//     module.exports = { id: 'ma-source', … };
//
// VS Code (et tout éditeur qui parle TypeScript) complète alors les méthodes
// et signale une forme de réponse fausse avant même de lancer le hub.
//
// La référence reste server/lib/source-interface.js (contrat commenté) et
// server/lib/formes-extensions.js (ce que le hub refuse à l'exécution).
// server/test/contrat-types-extensions.test.js vérifie que ce fichier ne
// s'en écarte pas.
// ============================================================

export type Statut = 'ongoing' | 'completed' | 'hiatus' | 'cancelled' | null;

export interface Manga {
    id: string;
    title: string;
    titleAlt?: string;
    author?: string;
    description?: string;
    status?: Statut;
    year?: number;
    demographic?: string;
    tags?: string[];
    cover?: string;
    coverLarge?: string;
    coverThumb?: string;
    contentRating?: string;
    lastChapter?: string;
    langs?: string[];
}

/** popular, latest et search rendent TOUJOURS cet objet (jamais un tableau nu). */
export interface MangasPage {
    total?: number;
    results: Manga[];
}

export interface Chapter {
    id: string;
    chapter: number | null;
    volume?: string;
    title?: string | null;
    lang?: string;
    pages?: number;
    publishedAt?: string | null;
}

/** getChapters : un tableau, `{ results }` ou `{ chapters }` sont acceptés. */
export type ChaptersPage = Chapter[] | { total?: number; results: Chapter[] } | { total?: number; chapters: Chapter[] };

export interface Page {
    page?: number;
    url: string;
    urlSaver?: string;
}

/** getPages : `{ pages }`, chaque page étant une adresse ou un objet `{ url }`. */
export interface PagesPayload {
    baseUrl?: string;
    hash?: string;
    pages: Array<string | Page>;
}

/** getText : `content` est du HTML, assaini par le hub avant affichage. */
export interface TextPayload {
    title?: string | null;
    content: string;
}

export interface Tag {
    id: string;
    name: string;
    group?: string;
}

export interface Pagination {
    limit?: number;
    offset?: number;
}

export interface Source {
    /** Identifiant unique, en minuscules : c'est aussi le nom du dossier. */
    id: string;
    name: string;
    version: string;
    lang?: string;
    baseUrl?: string;
    description?: string;
    nsfw?: boolean;
    /** Ce que la source montre (SRC-03) : 'sur', 'mixte' (titres pour adultes à part, servis dans l'espace +18 seulement) ou 'adulte'. Absent : 'adulte' si `nsfw`, sinon 'sur'. */
    contenu?: 'sur' | 'mixte' | 'adulte';
    /** 'manga' lit des planches (getPages) ; 'novel' et 'book' lisent du texte (getText). */
    type?: 'manga' | 'novel' | 'book';
    unit?: 'chapter' | 'volume';
    capabilities?: Array<'popular' | 'latest' | 'search' | 'manga' | 'chapters' | 'pages' | 'text' | 'tags'>;
    /** Tris réellement honorés ; absent = la source ne se prononce pas. */
    sorts?: string[];
    /** Filtres réellement honorés ; même contrat. */
    filters?: string[];
    /** Hôtes d'images servis par le proxy en plus du domaine de baseUrl (PERF-08). */
    imageHosts?: string[];
    /** Durée de cache des fiches, en secondes (bornée de 10 s à 24 h). */
    cacheTtl?: number;
    /**
     * SRC-04 : réglages propres à la source, montrés sur la page Sources.
     * Le hub valide les valeurs contre cette déclaration, les garde, et les
     * rend par `configure` au chargement puis à chaque changement.
     */
    settings?: Array<
        | { key: string; type: 'select'; label: string; help?: string; default?: string; options: Array<{ value: string; label: string }> }
        | { key: string; type: 'toggle'; label: string; help?: string; default?: boolean }
    >;
    configure?(valeurs: Record<string, string | boolean>): void;

    popular(opts?: Pagination & Record<string, unknown>): Promise<MangasPage>;
    latest(opts?: Pagination & Record<string, unknown>): Promise<MangasPage>;
    search(opts: Pagination & { q?: string; filters?: Record<string, unknown> }): Promise<MangasPage>;
    getManga(id: string): Promise<Manga>;
    getChapters(mangaId: string, opts?: Pagination & { lang?: string }): Promise<ChaptersPage>;
    getPages?(chapterId: string, mangaId?: string): Promise<PagesPayload>;
    getText?(chapterId: string, mangaId?: string): Promise<TextPayload>;
    getTags?(): Promise<Tag[]>;
    warmup?(): Promise<unknown>;
}
