// ============================================================
// genres.js — un signe au pinceau et une teinte par genre (UXD-85)
// ------------------------------------------------------------
// La recherche alignait dix-huit mots les uns sous les autres, et la page
// d'un genre s'ouvrait sur un titre nu. Chaque genre a maintenant son
// caractère, tracé au pinceau, et sa couleur : on le reconnaît avant de le
// lire, et la tuile annonce la page qu'elle ouvre.
//
// Les sources n'écrivent pas les genres pareil (« Sci-fi », « Science-fiction »,
// « SF ») : le nom est ramené à des minuscules sans accents ni ponctuation.
// Un genre inconnu reçoit 読, « lire », et une teinte tirée de son nom : la
// même à chaque visite.
//
// La police ne contient QUE les caractères ci-dessous (moins de 30 Ko). En
// ajouter un demande de la refaire : scripts/build/gen-signes.js.
// ============================================================
(function () {
    'use strict';

    // Du plus demandé au moins demandé : la recherche s'en sert pour choisir
    // lesquels montrer d'abord. Teinte : l'angle OKLCH, la clarté vient du thème.
    const TABLE = [
        ['戦', 28, 'action|combat|combats'],
        ['旅', 150, 'adventure|aventure|aventures|travel|voyage'],
        ['笑', 88, 'comedy|comedie|humour|humor|parody|parodie|satire'],
        ['恋', 356, 'romance|amour|love'],
        ['魔', 298, 'fantasy|fantastique|fantaisie|magic|magie|high fantasy|dark fantasy|urban fantasy|heroic fantasy'],
        ['涙', 252, 'drama|drame'],
        ['日', 72, 'slice of life|tranche de vie|quotidien'],
        ['霊', 278, 'supernatural|surnaturel|ghosts|fantomes|paranormal'],
        ['謎', 262, 'mystery|mystere|policier|enquete|detective|roman policier'],
        ['怖', 18, 'horror|horreur|epouvante'],
        ['宙', 232, 'sci fi|science fiction|sf|space|espace'],
        ['走', 135, 'sports|sport'],
        ['心', 326, 'psychological|psychologique|psychologie'],
        ['史', 58, 'historical|historique|histoire|history|historical fiction|roman historique'],
        ['学', 205, 'school life|vie scolaire|ecole|school'],
        ['異', 170, 'isekai|portal fantasy isekai|autre monde'],
        ['武', 40, 'martial arts|arts martiaux'],
        ['影', 285, 'thriller|suspense'],
        ['機', 242, 'mecha|robots'],
        ['悲', 268, 'tragedy|tragedie'],
        ['熱', 45, 'shounen|shonen'],
        ['花', 345, 'shoujo|shojo|girls love|yuri|shoujo ai'],
        ['青', 238, 'seinen'],
        ['女', 6, 'josei'],
        ['蒼', 220, 'boys love|yaoi|shounen ai'],
        ['転', 182, 'reincarnation|loop|time loop'],
        ['侠', 160, 'wuxia'],
        ['仙', 192, 'xianxia|cultivation'],
        ['玄', 292, 'xuanhuan'],
        ['東', 52, 'eastern'],
        ['遊', 142, 'game|games|jeu|jeux|jeux video|video games|litrpg|gamelit|jeu de societe'],
        ['宮', 336, 'harem|reverse harem'],
        ['変', 312, 'gender bender|crossdressing|travestissement'],
        ['街', 222, 'urban|urban life|contemporary|contemporain'],
        ['星', 332, 'magical girls|magical girl'],
        ['医', 195, 'medical|medecine'],
        ['音', 316, 'music|musique'],
        ['味', 62, 'cooking|cuisine|gourmet'],
        ['罪', 12, 'crime|mafia|delinquents'],
        ['軍', 122, 'military|militaire|guerre|war'],
        ['力', 32, 'superhero|super heros|superheros|super power'],
        ['獣', 112, 'animals|animaux|monster girls'],
        ['怪', 305, 'monsters|monstres'],
        ['鬼', 22, 'demons'],
        ['血', 16, 'vampires|vampire|gore'],
        ['忍', 260, 'ninja'],
        ['侍', 48, 'samurai'],
        ['時', 212, 'time travel|voyage dans le temps'],
        ['生', 128, 'survival|survie|post apocalyptic|post apocalyptique'],
        ['思', 210, 'philosophical|philosophie|philosophique|philosophy'],
        ['詩', 330, 'poetry|poesie'],
        ['劇', 20, 'theatre|theater|plays'],
        ['童', 92, 'children|enfants|jeunesse|kids|contes|conte|fairy tales'],
        ['伝', 78, 'biography|biographie|memoires'],
        ['森', 145, 'nature'],
        ['書', 65, 'essay|essays|essai|essais|litterature|literature|roman|romans|classiques'],
    ];
    const REPLI = '読';

    const parNom = new Map();
    TABLE.forEach(([signe, teinte, noms], rang) => noms.split('|').forEach((n) => parNom.set(n, { signe, teinte, rang })));

    const simple = (nom) => String(nom || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

    /**
     * Le signe d'un genre, sa teinte et son rang.
     * @param {string} nom  tel que la source l'écrit
     * @returns {{ signe: string, teinte: number, rang: number }}
     */
    function de(nom) {
        const cle = simple(nom), connu = parNom.get(cle);
        if (connu) return connu;
        let somme = 0;
        for (const c of cle) somme = (somme * 31 + c.charCodeAt(0)) % 3600;
        return { signe: REPLI, teinte: somme % 360, rang: TABLE.length };
    }

    // Les sources anglaises écrivent « Slice of Life » ou « Comedy » au milieu
    // d'une page en français. Seuls les genres qui ont un nom français courant
    // sont ici ; « Isekai », « Thriller » ou « Seinen » se disent tels quels.
    const EN_FRANCAIS = new Map(('adventure=aventure|comedy=comédie|drama=drame|slice of life=tranche de vie|supernatural=surnaturel|'
        + 'ghosts=fantômes|mystery=mystère|horror=horreur|sci fi=science-fiction|science fiction=science-fiction|sports=sport|'
        + 'psychological=psychologique|historical=historique|history=histoire|historical fiction=roman historique|'
        + 'school life=vie scolaire|martial arts=arts martiaux|tragedy=tragédie|reincarnation=réincarnation|'
        + 'video games=jeux vidéo|crossdressing=travestissement|medical=médical|music=musique|cooking=cuisine|'
        + 'delinquents=délinquants|military=militaire|war=guerre|superhero=super-héros|animals=animaux|monsters=monstres|'
        + 'demons=démons|samurai=samouraï|time travel=voyage dans le temps|survival=survie|post apocalyptic=post-apocalyptique|'
        + 'philosophical=philosophique|philosophy=philosophie|poetry=poésie|theater=théâtre|plays=théâtre|children=enfants|'
        + 'fairy tales=contes|biography=biographie|essays=essais|essay=essai|literature=littérature|magic=magie|parody=parodie|'
        + 'contemporary=contemporain|space=espace|travel=voyage|police=policier|family=famille|office workers=vie de bureau|'
        + 'villainess=méchante|aliens=extraterrestres|zombies=zombies|virtual reality=réalité virtuelle|'
        + 'traditional games=jeux traditionnels|vampires=vampires|crime=crime').split('|').map((x) => /** @type {[string, string]} */ (x.split('='))));

    /**
     * Le nom à MONTRER d'un genre, dans la langue de l'interface. Pour chercher
     * ou filtrer, garder celui de la source : elle ne connaît que le sien.
     * @param {string} nom
     */
    function nomDe(nom) {
        const langue = window.MH?.lang || 'fr';
        const francais = langue === 'fr' && EN_FRANCAIS.get(simple(nom));
        return francais ? francais[0].toUpperCase() + francais.slice(1) : String(nom || '');
    }

    /** Les `n` genres les plus courants d'une liste, sans changer leur ordre. */
    function choisir(liste, n) {
        const rang = new Map(liste.map((g, i) => [g, de(g.name).rang * 1000 + i]));
        const gardes = new Set([...liste].sort((a, b) => rang.get(a) - rang.get(b)).slice(0, n));
        return liste.filter((g) => gardes.has(g));
    }

    /** Pose le signe et la teinte sur un élément de famille `.signe-genre`. */
    function poser(el, nom) {
        const g = de(nom);
        el.dataset.signe = g.signe;
        el.style.setProperty('--genre-h', String(g.teinte));
    }

    window.MHGenres = { de, nom: nomDe, choisir, poser, SIGNES: [...new Set(TABLE.map((l) => l[0])), REPLI].join('') };
})();
