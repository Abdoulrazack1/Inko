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

/** getChapters : un tableau, `{ results }` ou `{ chapters }` sont acceptés. `enFichiers: true`, sans chapitre : le livre ne se lit qu'en téléchargeant son fichier (getFiles). */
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

export type FormatFichier = 'epub' | 'pdf' | 'cbz' | 'mobi' | 'azw3' | 'fb2' | 'm4b' | 'mp3';

/** Un fichier que la bibliothèque donne à télécharger. */
export interface Fichier {
    /** Unique dans l'œuvre, 64 caractères au plus : lettres, chiffres, « . », « _ » et « - ». */
    id: string;
    format: FormatFichier;
    /** Adresse https du fichier. Une extension isolée ne peut désigner que ses propres hôtes. */
    url: string;
    /** Ce qui distingue deux fichiers du même format : « avec images », « grand format ». */
    label?: string;
    /** Poids en octets, si la bibliothèque l'annonce. */
    size?: number;
    lang?: string;
    /**
     * Pourquoi ce fichier peut être distribué. Obligatoire : sans cette mention,
     * le hub refuse la réponse. Ne la remplis que d'après ce que dit la bibliothèque.
     * 'domaine-public' ; 'libre' : licence libre ou diffusion autorisée par l'auteur ;
     * 'catalogue' : proposé par le catalogue que le lecteur a lui-même connecté.
     */
    droits: 'domaine-public' | 'libre' | 'catalogue';
}

export interface FichiersPage {
    files: Fichier[];
}

/** Ce que la recherche peut viser : titre, auteur, ISBN ou catégorie. */
export type Critere = 'title' | 'author' | 'isbn' | 'subject';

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
    capabilities?: Array<'popular' | 'latest' | 'search' | 'manga' | 'chapters' | 'pages' | 'text' | 'tags' | 'files'>;
    /** Tris réellement honorés ; absent = la source ne se prononce pas. */
    sorts?: string[];
    /** Filtres réellement honorés ; même contrat. */
    filters?: string[];
    /**
     * Critères que la source sait chercher elle-même : `search` reçoit alors `by`.
     * Pour les autres, Inko cherche normalement puis trie titre et auteur, et
     * retrouve un ISBN par le titre du livre. Une catégorie non déclarée n'est pas cherchée.
     */
    searchBy?: Critere[];
    /** 'en' si le catalogue classe ses livres en anglais : Inko traduit les catégories courantes. */
    subjectLang?: string;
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
    search(opts: Pagination & { q?: string; by?: Critere; filters?: Record<string, unknown> }): Promise<MangasPage>;
    getManga(id: string): Promise<Manga>;
    getChapters(mangaId: string, opts?: Pagination & { lang?: string }): Promise<ChaptersPage>;
    getPages?(chapterId: string, mangaId?: string): Promise<PagesPayload>;
    getText?(chapterId: string, mangaId?: string): Promise<TextPayload>;
    /** Les fichiers à télécharger d'une œuvre. Demande la capacité 'files'. */
    getFiles?(id: string): Promise<FichiersPage>;
    getTags?(): Promise<Tag[]>;
    warmup?(): Promise<unknown>;
}
