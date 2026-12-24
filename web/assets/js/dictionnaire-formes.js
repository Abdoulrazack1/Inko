// dictionnaire-formes.js — d'un mot tel qu'il est écrit à sa forme du dictionnaire (LEC-17)
// ------------------------------------------------------------
// 食べませんでした n'est dans aucun dictionnaire : 食べる y est. On retire les
// terminaisons une à une, en gardant la trace de ce que chacune voulait dire
// (« poli · négatif · passé »), et le dictionnaire tranche : une forme n'est
// retenue que s'il connaît le mot, et que ce mot se conjugue bien ainsi.
//
// Le japonais et le chinois n'ont pas d'espaces : `morceau` dit où commence le
// mot touché et jusqu'où il peut aller ; le plus long que le dictionnaire
// connaisse gagne.
//
// Tout est pur, sans page ni réseau : chargé avec dictionnaires.js, à la demande.
(function () {
    'use strict';

    // ── Japonais ─────────────────────────────────────────────
    // Une règle : [terminaison, ce qu'elle remplace, type de la forme, types possibles du mot, sens].
    // Types : v5 et v1 (les deux familles de verbes), vs (する), vk (来る), adj (adjectifs en い),
    // et des étapes qui n'existent que conjuguées : masu, masen, te, ta.
    const REGLES = [];
    const regle = (fin, base, forme, mots, sens) => REGLES.push({ fin, base, forme, mots: mots.split(' '), sens });

    // Les neuf lignes des verbes en -u : [u, a, i, e, o, te, ta].
    const LIGNES = [
        ['う', 'わ', 'い', 'え', 'お', 'って', 'った'], ['く', 'か', 'き', 'け', 'こ', 'いて', 'いた'], ['ぐ', 'が', 'ぎ', 'げ', 'ご', 'いで', 'いだ'],
        ['す', 'さ', 'し', 'せ', 'そ', 'して', 'した'], ['つ', 'た', 'ち', 'て', 'と', 'って', 'った'], ['ぬ', 'な', 'に', 'ね', 'の', 'んで', 'んだ'],
        ['ぶ', 'ば', 'び', 'べ', 'ぼ', 'んで', 'んだ'], ['む', 'ま', 'み', 'め', 'も', 'んで', 'んだ'], ['る', 'ら', 'り', 'れ', 'ろ', 'って', 'った'],
    ];
    // Ce qui s'attache au radical en -i des verbes (et au radical nu des verbes en -ru).
    const SUR_RADICAL = [['ます', 'masu', 'poli'], ['たい', 'adj', 'envie de'], ['なさい', '', 'ordre'], ['ながら', '', 'en même temps'], ['すぎる', 'v1', 'trop'],
        ['やすい', 'adj', 'facile à'], ['にくい', 'adj', 'difficile à'], ['そう', '', 'on dirait'], ['', '', 'radical']];
    for (const [u, a, i, e, o, te, ta] of LIGNES) {
        regle(a + 'ない', u, 'adj', 'v5', 'négatif');
        regle(a + 'ず', u, '', 'v5', 'négatif'); regle(a + 'ぬ', u, '', 'v5', 'négatif');
        regle(a + 'れる', u, 'v1', 'v5', 'passif');
        regle(a + 'せる', u, 'v1', 'v5', 'faire faire');
        for (const [fin, forme, sens] of SUR_RADICAL) regle(i + fin, u, forme, 'v5', sens);
        regle(e + 'る', u, 'v1', 'v5', 'pouvoir');
        regle(e + 'ば', u, '', 'v5', 'si');
        regle(e, u, '', 'v5', 'ordre');
        regle(o + 'う', u, '', 'v5', 'volonté');
        regle(te, u, 'te', 'v5', 'forme en -te');
        regle(ta, u, 'ta', 'v5', 'passé');
    }
    for (const [fin, forme, sens] of SUR_RADICAL) regle(fin, 'る', forme, 'v1', sens);
    for (const [fin, forme, sens] of [['ない', 'adj', 'négatif'], ['ず', '', 'négatif'], ['ぬ', '', 'négatif'], ['られる', 'v1', 'passif ou pouvoir'], ['させる', 'v1', 'faire faire'],
        ['れば', '', 'si'], ['ろ', '', 'ordre'], ['よ', '', 'ordre'], ['よう', '', 'volonté'], ['て', 'te', 'forme en -te'], ['た', 'ta', 'passé']]) regle(fin, 'る', forme, 'v1', sens);
    // する et 来る, irréguliers.
    for (const [fin, forme, sens] of [['しない', 'adj', 'négatif'], ['せず', '', 'négatif'], ['します', 'masu', 'poli'], ['したい', 'adj', 'envie de'], ['しなさい', '', 'ordre'], ['しながら', '', 'en même temps'],
        ['しすぎる', 'v1', 'trop'], ['しやすい', 'adj', 'facile à'], ['しにくい', 'adj', 'difficile à'], ['しそう', '', 'on dirait'], ['される', 'v1', 'passif'], ['させる', 'v1', 'faire faire'], ['すれば', '', 'si'], ['しろ', '', 'ordre'],
        ['せよ', '', 'ordre'], ['しよう', '', 'volonté'], ['して', 'te', 'forme en -te'], ['した', 'ta', 'passé'], ['できる', 'v1', 'pouvoir']]) { regle(fin, 'する', forme, 'vs', sens); regle(fin, '', forme, 'vs', sens); }
    regle('する', '', 'vs', 'vs', '');   // 勉強する : le dictionnaire range 勉強
    for (const [k, radicaux] of [['来る', ['来', '来', '来']], ['くる', ['き', 'こ', 'く']]]) {
        const [i, o, u] = radicaux;
        for (const [fin, forme, sens] of [[o + 'ない', 'adj', 'négatif'], [i + 'ます', 'masu', 'poli'], [i + 'たい', 'adj', 'envie de'], [i + 'て', 'te', 'forme en -te'], [i + 'た', 'ta', 'passé'], [o + 'られる', 'v1', 'passif ou pouvoir'],
            [o + 'させる', 'v1', 'faire faire'], [u + 'れば', '', 'si'], [o + 'い', '', 'ordre'], [o + 'よう', '', 'volonté'], [i + 'なさい', '', 'ordre']]) regle(fin, k, forme, 'vk', sens);
    }
    for (const [fin, base] of [['行って', '行く'], ['いって', 'いく']]) { regle(fin, base, 'te', 'v5', 'forme en -te'); regle(fin.slice(0, -1) + 'た', base, 'ta', 'v5', 'passé'); }
    // Adjectifs en い.
    for (const [fin, forme, sens] of [['くない', 'adj', 'négatif'], ['かった', '', 'passé'], ['くて', '', 'forme en -te'], ['く', '', 'adverbe'], ['ければ', '', 'si'], ['さ', '', 'nom'], ['すぎる', 'v1', 'trop'], ['そう', '', 'on dirait'], ['かったら', '', 'si']]) regle(fin, 'い', forme, 'adj', sens);
    // Ce qui suit une forme polie, en -te ou au passé.
    for (const [fin, sens] of [['ました', 'passé'], ['ましょう', 'volonté'], ['まして', 'forme en -te']]) regle(fin, 'ます', '', 'masu', sens);
    regle('ません', 'ます', 'masen', 'masu', 'négatif'); regle('ませんでした', 'ません', '', 'masen', 'passé');
    for (const v of ['て', 'で']) {
        for (const [fin, forme, sens] of [['いる', 'v1', 'en train de'], ['る', 'v1', 'en train de'], ['しまう', 'v5', 'fini'], ['おく', 'v5', 'à l’avance'], ['みる', 'v1', 'essayer'], ['くる', 'vk', 'jusqu’ici'], ['いく', 'v5', 'à partir d’ici'], ['ください', '', 'demande']]) regle(v + fin, v, forme, 'te', sens);
        regle(v === 'て' ? 'ちゃう' : 'じゃう', v, 'v5', 'te', 'fini');
    }
    for (const v of ['た', 'だ']) { regle(v + 'ら', v, '', 'ta', 'si'); regle(v + 'り', v, '', 'ta', 'entre autres'); }

    const enHiragana = (s) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

    /** Toutes les formes de dictionnaire possibles d'un mot japonais, la plus simple d'abord. */
    function japonais(mot) {
        const sorties = [{ mot, types: null, sens: [] }], vues = new Set([mot + '|']);
        for (let i = 0; i < sorties.length && sorties.length < 400; i++) {
            const s = sorties[i];
            if (s.sens.length > 5) continue;
            for (const r of REGLES) {
                if (!s.mot.endsWith(r.fin) || s.mot.length + r.base.length === r.fin.length) continue;
                // La forme d'où l'on vient doit accepter cette terminaison.
                if (s.types && !s.types.includes(r.forme)) continue;
                if (r.sens === 'radical' && s.types) continue;
                const base = s.mot.slice(0, s.mot.length - r.fin.length) + r.base, cle = base + '|' + r.mots.join(' ');
                if (vues.has(cle)) continue;
                vues.add(cle);
                sorties.push({ mot: base, types: r.mots, sens: r.sens ? [r.sens, ...s.sens] : s.sens });
            }
        }
        // Une étape (masu, te, ta) n'est pas un mot.
        const mots = sorties.filter((s) => !s.types || s.types.some((t) => /^(?:v|adj)/.test(t)));
        const kana = enHiragana(mot);
        return kana === mot ? mots : [mots[0], { mot: kana, types: null, sens: [] }, ...mots.slice(1)];
    }

    // ── Coréen ───────────────────────────────────────────────
    const INIT = 0xac00;
    const decomposer = (c) => { const n = c.charCodeAt(0) - INIT; return n < 0 || n > 11171 ? null : [Math.floor(n / 588), Math.floor((n % 588) / 28), n % 28]; };
    const composer = (i, v, f) => String.fromCharCode(INIT + i * 588 + v * 28 + f);
    // Voyelles contractées par une terminaison : 봐 → 보, 배워 → 배우, 마셔 → 마시, 해 → 하, 돼 → 되.
    const CONTRACTIONS = { 9: 8, 14: 13, 6: 20, 1: 0, 10: 11 };
    const VERBALE = /^(?:[었았였어아여고지던게네습면며니요]|$)/;
    /**
     * Un nom se lit sans sa particule (학교에서 → 학교), un verbe se range en -다
     * (먹었어요 → 먹다, 공부했어요 → 공부하다). Le radical le plus long d'abord : une
     * piste par longueur, le verbe devant quand ce qui suit est une terminaison.
     */
    function coreen(mot) {
        const pistes = [];
        for (let n = mot.length; n > 0; n--) {
            const debut = mot.slice(0, n - 1), d = decomposer(mot[n - 1]), nom = { mot: mot.slice(0, n), types: null, sens: [] };
            if (!d) { pistes.push([nom]); continue; }
            const verbes = [mot.slice(0, n) + '다'];
            // ㅆ, ㄴ, ㄹ, ㅁ et ㅂ s'accrochent au radical : 갔, 간, 갈, 감, 갑(니다).
            if ([20, 4, 8, 16, 17].includes(d[2])) verbes.push(debut + composer(d[0], d[1], 0) + '다');
            if ((d[2] === 20 || d[2] === 0) && d[1] in CONTRACTIONS) verbes.push(debut + composer(d[0], CONTRACTIONS[d[1]], 0) + '다');
            const v = verbes.map((m) => ({ mot: m, types: ['v5', 'adj'], sens: [] }));
            pistes.push(VERBALE.test(mot.slice(n)) && n < mot.length ? [...v, nom] : [nom, ...v]);
        }
        return pistes;
    }

    // ── Où commence et où finit le mot touché ────────────────
    const SANS_ESPACES = /[\u3005-\u3007\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff66-\uff9f]/;
    const KANA = /[\u3040-\u309f]/, IDEOGRAMME = /[\u3005-\u3007\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
    const LETTRE = /[\p{L}\p{M}\p{N}'’-]/u;
    const LONGUEUR = 20;
    /** La langue d'une écriture, quand la page ne la dit pas. */
    function langueDe(texte, annoncee = '') {
        if (/[\u3040-\u30ff]/.test(texte)) return 'ja';
        if (/[\uac00-\ud7a3]/.test(texte)) return 'ko';
        if (/[\u3400-\u9fff]/.test(texte)) return ['ja', 'zh', 'ko'].includes(annoncee) ? annoncee : 'zh';
        return annoncee;
    }
    /**
     * Les endroits où peut commencer le mot placé en `i`, du plus probable au
     * moins, et jusqu'où le lire. `[]` quand on a touché un blanc ou un signe.
     */
    function morceau(texte, i, langue) {
        const c = texte[i];
        if (!c || !LETTRE.test(c)) return [];
        if (!SANS_ESPACES.test(c)) {
            let a = i, b = i + 1;
            while (a > 0 && LETTRE.test(texte[a - 1]) && !SANS_ESPACES.test(texte[a - 1])) a--;
            while (b < texte.length && LETTRE.test(texte[b]) && !SANS_ESPACES.test(texte[b])) b++;
            return [{ debut: a, fin: b }];
        }
        let fin = i + 1;
        while (fin < texte.length && fin - i < LONGUEUR && SANS_ESPACES.test(texte[fin])) fin++;
        const debuts = new Set();
        if (typeof Intl.Segmenter === 'function') {
            const autour = Math.max(0, i - 60), s = new Intl.Segmenter(langue || 'ja', { granularity: 'word' }).segment(texte.slice(autour, i + 60)).containing(i - autour);
            if (s) debuts.add(s.index + autour);
        }
        // Touché dans sa terminaison (食べませんでした), un mot commence à ses caractères
        // chinois : on y remonte, puis on redescend jusqu'au point touché.
        let a = i;
        while (a > 0 && i - a < 8 && KANA.test(texte[a])) a--;
        while (a > 0 && i - a < 12 && IDEOGRAMME.test(texte[a]) && IDEOGRAMME.test(texte[a - 1])) a--;
        if (!IDEOGRAMME.test(texte[a])) a = i;
        for (; a <= i; a++) debuts.add(a);
        const departs = [...debuts].map((debut) => ({ debut, fin }));
        return departs;
    }

    /**
     * Ce qu'il faut chercher pour un mot qui commence en `debut`, dans l'ordre :
     * la première piste que le dictionnaire connaît est la bonne.
     * @returns {Array<{ fin: number, formes: Array<{ mot: string, types: string[]|null, sens: string[] }> }>}
     */
    function pistes(texte, debut, fin, langue) {
        const mot = texte.slice(debut, fin);
        if (langue === 'ko' && decomposer(mot[0])) return coreen(mot).map((formes) => ({ fin, formes }));
        if (!SANS_ESPACES.test(mot[0] || '')) return [{ fin, formes: [{ mot, types: null, sens: [] }] }];
        const l = [];
        for (let n = mot.length; n > 0; n--) l.push({ fin: debut + n, formes: langue === 'ja' ? japonais(mot.slice(0, n)) : [{ mot: mot.slice(0, n), types: null, sens: [] }] });
        return l;
    }

    /** « poli · négatif · passé » : une forme en -te n'est dite que si rien ne la suit. */
    const direSens = (sens) => sens.filter((x, i) => x !== 'forme en -te' || i === sens.length - 1);

    window.MHFormes = { coreen, direSens, enHiragana, japonais, langueDe, morceau, pistes };
})();
