// ============================================================
// noms-du-texte.js — les noms propres d'un roman, relevés sur l'appareil (ROM-17)
// ------------------------------------------------------------
// Ni service ni modèle : des règles, qui se lisent. Un nom est un mot qui garde
// sa majuscule au milieu d'une phrase. Ce qui l'entoure dit ce qu'il est : on
// parle, on sourit, on porte un titre ; on va « dans » un lieu.
//
//  · alphabets à majuscules (français, anglais, espagnol…) : majuscule et voisins ;
//  · japonais : ce qui porte さん, 様, 先生…, et les katakana qui parlent ;
//  · coréen : ce qui porte 씨, 님, 군, 양 ;
//  · chinois : un nom de famille courant, suivi de quelqu'un qui parle.
//
// `relever` lit des paragraphes et rend des indices bruts, chapitre par chapitre.
// `reunir` les additionne et décide : c'est là qu'un nom est retenu, rangé
// (personnage, lieu, autre) et rejoint par ses formes courtes. Décider si tard
// évite de rien dire d'un chapitre qui n'est pas encore lu.
// ============================================================
(function () {
    'use strict';

    const listeDeMots = (s) => new Set(s.split(/\s+/).filter(Boolean));
    /** Avec une majuscule en pleine phrase, et pourtant pas des noms. */
    const VIDES = listeDeMots(`I I'm I'll I'd I've OK Okay TV
        Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April May June July August September October November December
        English French German Spanish Italian Chinese Japanese Korean American British European Russian Latin Greek Christmas Easter Internet
        Lundi Mardi Mercredi Jeudi Vendredi Samedi Dimanche Janvier Février Mars Avril Mai Juin Juillet Août Septembre Octobre Novembre Décembre Noël Pâques
        Français Françaises Française Anglais Anglaise Allemand Allemande Espagnol Espagnole Italien Italienne Chinois Chinoise Japonais Japonaise Américain Américaine
        Altesse Majesté Sire Excellence Votre Highness Majesty Excellency
        Dieu God Chapter Chapitre Volume Tome Book Part Note Ah Oh Eh Hey Hé Hmm Hm Uh Um Yes No Non Oui`);
    /** Seulement en tête de phrase : le mot suivant peut ouvrir un nom. */
    const LIAISONS = listeDeMots(`the a an and but or so then when while as if because although though once after before since until at in on to from for with without by of about into
        he she it they we you his her its their our your my this that these those there here what who why how where which now still even just only not no yes well
        le la les un une des du de et mais ou donc or ni car puis alors quand lorsque comme si après avant depuis pendant dans en sur sous à au aux pour par avec sans chez vers entre
        il elle ils elles on nous vous tu je son sa ses leur leurs mon ma mes ton ta tes notre votre ce cet cette ces ça cela qui que quoi dont où comment pourquoi tout tous toute toutes
        ainsi aussi enfin ensuite maintenant bien encore même plus moins très trop ici là oui non chaque quelques certains
        el los las una y pero o porque cuando como si su sus mi tu este esta il lo gli i e ma perché quando der die das und aber wenn ein eine er sie es wir ihr`);
    const TITRES = listeDeMots(`mr mrs ms miss mister madam madame mme mlle mademoiselle monsieur m dr doctor docteur professor professeur prof sir lord lady king queen prince princess roi reine princesse duke duchess duc duchesse
        count countess comte comtesse baron baronne baroness emperor empress empereur impératrice master maître maitre young elder senior junior brother sister uncle aunt oncle tante frère soeur sœur father mother père mère
        captain capitaine general général colonel major sergeant lieutenant commander officer agent inspector inspecteur saint sainte old vieux patriarch ancestor don doña señor señora herr frau`);
    const PARTICULES = listeDeMots('de du des d la le von van der den of the al el bin ibn da di del dos');
    const PAROLE = listeDeMots(`said says asked asks replied answered shouted yelled cried whispered murmured muttered exclaimed added continued sighed laughed smiled grinned nodded frowned shrugged glared stared looked glanced turned thought felt knew stood sat walked ran spoke told called snorted chuckled growled paused hesitated wondered
        dit demanda répondit répliqua murmura cria s'écria hurla chuchota souffla soupira ajouta reprit lança fit pensa sourit rit ricana hocha haussa fronça regarda observa pensait savait voulait sentit s'assit marcha courut parla appela grogna hésita acquiesça déclara expliqua continua avoua protesta marmonna
        dijo preguntó respondió gritó susurró pensó disse chiese rispose gridò pensò sagte fragte antwortete rief flüsterte dachte lächelte nickte`);
    const ARTICLES = listeDeMots('the a an this that these those le la les un une ce cet cette el los las una il lo gli der die das ein eine');
    /** Suivi d'un nom : on y va. « Il dit à Marie » n'y va pas. */
    const ALLER = listeDeMots(`went came arrived returned headed traveled travelled moved lives lived back journey road way path arriva arrivé arrivée arriver arrivait retourna retourner retourné rentra rentrer alla aller allait vint venir venu revint revenu partit partir habitait habiter naquit né née llegó volvió`);
    const DANS = listeDeMots('in into inside across near throughout within around dans en vers near nach durch hacia');
    const A = listeDeMots('at to from à au depuis');
    /** Le mot du lieu suit le nom (« Ashford City »), ou le précède (« la forêt de Brumes »). */
    const LIEUX_APRES = listeDeMots(`city town village kingdom empire mountain mountains forest river street road castle palace tower temple academy school sect island islands valley sea ocean lake province continent realm hall pavilion peak desert station harbor bay square bridge gate`);
    const LIEUX_AVANT = listeDeMots(`city town village kingdom empire mount forest castle island lake isle realm continent
        ville royaume château palais forêt montagne montagnes mont monts rivière fleuve rue route île îles vallée mer lac temple académie école secte continent désert gare port pays quartier place pont porte
        ciudad pueblo reino castillo bosque montaña río calle isla valle città regno castello foresta fiume via isola stadt dorf königreich schloss wald fluss straße insel`);
    /** Un verbe au passé derrière un nom : quelqu'un agit. Une preuve plus faible que « dit ». */
    const AGIT = /^(?:se|s'\p{L}+|\p{L}{2,}(?:ed|a|it|ut|int|ait|âmes|èrent|aient))$/u;
    const NEGATION = /n['’]t$/i;
    const SUFFIXES = /-(san|kun|chan|sama|dono|sensei|senpai|sempai|nim|ssi|oppa|unnie|hyung|noona|gege|jiejie|xiong|shidi|shixiong)$/i;
    const ELISION = /^(?:d|l|qu|j|n|s|m|t|c|jusqu|lorsqu|puisqu|dell|un)['’]/i;
    /** Une capitale. `\p{Lu}` se lirait mieux, mais les WebView d'Android 8 ne le connaissent pas. */
    const capitale = (c) => !!c && c !== c.toLowerCase();
    /** « d'Arvel » → « Arvel » ; « C'était » et « O'Brien » restent entiers. */
    const sansElision = (mot) => { const m = ELISION.exec(mot); return m && capitale(mot[m[0].length]) ? mot.slice(m[0].length) : mot; };
    /** « Arthur », « O'Brien » ; pas « RÊVE », ni une initiale seule. */
    const nomPropre = (mot) => { const n = sansElision(mot); return capitale(n[0]) && n.length > 1 && (/['’]/.test(n[1]) ? capitale(n[2]) : !capitale(n[1])); };

    const COUPE = 170;
    /** La phrase autour d'une place, coupée aux mots quand elle est longue. */
    function extrait(texte, i, n) {
        let a = 0, b = texte.length;
        for (const m of texte.matchAll(/[.!?…。！？]+[»”"’)\]」』]*\s*/g)) {
            const f = m.index + m[0].length, abrege = m[0].trim() === '.' && /(?:^|[^\p{L}])(\p{L}+)$/u.exec(texte.slice(0, m.index));
            if (abrege && (abrege[1].length === 1 || TITRES.has(abrege[1].toLowerCase()))) continue;       // « M. Dupont » est une seule phrase
            if (f <= i) a = f; else if (f >= i + n) { b = f; break; }
        }
        if (b - a > COUPE) {
            const da = Math.max(a, i - 70), db = Math.min(b, da + COUPE);
            const ga = da > a ? texte.indexOf(' ', da) + 1 || da : a, gb = db < b ? texte.lastIndexOf(' ', db) : b;
            return (ga > a ? '…' : '') + texte.slice(ga, gb > ga ? gb : db).trim() + (db < b ? '…' : '');
        }
        return texte.slice(a, b).trim();
    }

    /** Range une mention ; `premier` et `dernier` sont des places, changées en extraits à la fin. */
    function noter(noms, nom, quoi, p, i) {
        const x = noms.get(nom) || { n: 0, sur: 0, parle: 0, lieu: 0, article: 0, titres: {}, minuscule: 0, premier: null, dernier: null };
        x.n++;
        x.sur += quoi.sur ? 1 : 0; x.parle += quoi.parle || 0; x.lieu += quoi.lieu || 0; x.article += quoi.article || 0;
        if (quoi.titre) x.titres[quoi.titre] = (x.titres[quoi.titre] || 0) + 1;
        x.premier ||= [p, i]; x.dernier = [p, i];
        noms.set(nom, x);
    }

    // ── Alphabets à majuscules ───────────────────────────────
    function latin(paragraphes, noms) {
        const minuscules = new Map();
        paragraphes.forEach((texte, p) => {
            const l = [];       // les mots, et les coupures de phrase
            for (const m of texte.matchAll(/[\p{L}\p{M}][\p{L}\p{M}\p{N}'’-]*|\p{N}+|[.!?…:"“”«»()[\]—–\n]|[,;]/gu)) l.push({ t: m[0], i: m.index });
            const mot = (k) => (l[k] && /^\p{L}/u.test(l[k].t) ? l[k].t : '');
            const bas = (k) => mot(k).toLowerCase().replace(/’/g, "'");
            const majuscule = (k) => nomPropre(mot(k));
            for (let k = 0; k < l.length; k++) {
                if (!mot(k)) continue;
                if (!majuscule(k)) { const b = bas(k); minuscules.set(b, (minuscules.get(b) || 0) + 1); continue; }
                const tete = k === 0 || (!mot(k - 1) && !/^[,;\p{N}]/u.test(l[k - 1].t));
                if (tete && (LIAISONS.has(bas(k).replace(/'(?:s|re|ll|ve|d|m)$/, '')) || NEGATION.test(mot(k)))) continue;
                // La suite de mots à majuscule, particules comprises : « Marie de la Tour ».
                let f = k;
                for (;;) {
                    if (majuscule(f + 1) && sansElision(mot(f + 1)) === mot(f + 1) && !/['’]s$/.test(mot(f))) { f++; continue; }
                    let g = f + 1;
                    while (g - f <= 2 && PARTICULES.has(bas(g))) g++;
                    if (g > f + 1 && majuscule(g) && !/['’]s$/.test(mot(f)) && !(tete && f === k && LIAISONS.has(bas(k)))) { f = g; continue; }
                    break;
                }
                let titre = '', d = k;
                while (d < f && TITRES.has(bas(d).replace(/\.$/, ''))) { titre = (titre ? titre + ' ' : '') + mot(d); d++; if (/^\.$/.test(l[d]?.t || '')) d++; }
                // « M. Dupont », « Mr. Smith » : le point n'a pas fini la phrase.
                const point = !titre && l[k - 1]?.t === '.' && TITRES.has(bas(k - 2)) && capitale(mot(k - 2)[0]);
                if (point) titre = mot(k - 2) + '.';
                const morceaux = [];
                for (let j = d; j <= f; j++) if (mot(j)) morceaux.push(j === d ? sansElision(mot(j)) : mot(j));
                // « Son Altesse Lu Zhi » : le nom commence à « Lu ».
                while (morceaux.length > 1 && (VIDES.has(morceaux[0]) || LIAISONS.has(morceaux[0].toLowerCase()))) morceaux.shift();
                let nom = morceaux.join(' ').replace(/['’]s$|['’]$/, '');
                const suffixe = SUFFIXES.exec(nom);
                if (suffixe) nom = nom.slice(0, suffixe.index);
                const seul = morceaux.length === 1;
                const apres = bas(f + 1), avant = bas(d - 1), suivant = l[f + 1]?.t || '';
                const debut = d;
                k = f;
                if (nom.length < 2 || VIDES.has(nom) || (seul && TITRES.has(nom.toLowerCase())) || VIDES.has(morceaux[morceaux.length - 1])
                    || /^\p{N}/u.test(suivant)) continue;        // « Tier 6 », « Level 153 », « Chapitre 12 »
                const dernier = bas(f).replace(/'s$/, '');
                noter(noms, nom, {
                    // Le premier mot d'une phrase a une majuscule quoi qu'il arrive.
                    sur: !tete || !!titre || !!suffixe,
                    parle: (PAROLE.has(apres) || PAROLE.has(avant) ? 1 : 0) + (titre ? 1 : 0) + (suffixe ? 2 : 0) + (AGIT.test(apres) ? .4 : 0) + (/^[,!]$/.test(suivant) && tete ? .25 : 0),
                    lieu: (DANS.has(avant) ? 1 : A.has(avant) ? (ALLER.has(bas(debut - 2)) ? 1 : .3) : 0) + (LIEUX_APRES.has(apres) || (!seul && (LIEUX_APRES.has(dernier) || LIEUX_AVANT.has(bas(d)))) ? 2 : 0)
                        + (/^(de|d|of|du|des|di|von|del)$/.test(avant) && LIEUX_AVANT.has(bas(debut - 2)) ? 2 : 0) + (LIEUX_AVANT.has(avant) ? 2 : 0),
                    article: ARTICLES.has(avant) || (ARTICLES.has(bas(debut - 2)) && !PAROLE.has(avant)) ? 1 : 0,
                    titre,
                }, p, l[d].i);
            }
        });
        for (const [nom, x] of noms) x.minuscule = minuscules.get(nom.toLowerCase()) || 0;
    }

    // ── Japonais, coréen, chinois ────────────────────────────
    const JA_VIDES = listeDeMots('皆 お客 客 お母 母 お父 父 お兄 兄 お姉 姉 弟 妹 お嬢 嬢 神 王 王女 奥 旦那 叔父 叔母 伯父 伯母 祖父 祖母 若 主 店員 医者 患者 仏 俺 貴 何 誰 生徒 学生 娘 息子 新郎 新婦 赤 女神 勇者 魔王 担任 先 後 両親 皇帝 国王 女王 お爺 お婆 爺 婆 隊長 部長 社長 会長');
    const KO_VIDES = listeDeMots('선생 손 아버 어머 형 누 부모 하느 주인 사장 대표 팀장 부장 과장 회장 고객 스승 도련 아가 장 폐 왕 공주 왕자 황제 교수 기사 의사 간호사 여러분 해 달 별');
    const FAMILLES = '王李张張刘劉陈陳杨楊赵趙黄黃周吴吳徐孙孫胡朱高林何郭马馬罗羅梁宋郑鄭谢謝韩韓唐冯馮于董萧蕭程曹袁邓鄧许許傅沈曾彭吕呂苏蘇卢盧蒋蔣蔡贾賈丁魏薛叶葉阎閻余潘杜戴夏钟鍾汪田任姜范方石姚谭譚廖邹鄒熊金陆陸郝孔白崔康毛邱秦江史顾顧侯邵孟龙龍万萬段雷钱錢汤湯尹黎易常武乔喬贺賀赖賴龚龔文楚云雲墨凌';
    function autres(paragraphes, langue, noms) {
        const tout = paragraphes.join('\n'), vus = new Map();       // nom → preuves
        const prouver = (nom, n) => vus.set(nom, (vus.get(nom) || 0) + n);
        if (langue === 'ja') {
            for (const m of tout.matchAll(/([\u4e00-\u9fff々]{1,4}|[\u30a1-\u30fa\u30fc]{2,10}(?:・[\u30a1-\u30fa\u30fc]{2,10})*)(さん|くん|君|ちゃん|様|さま|殿下|殿|先生|先輩|陛下|氏)(?!子)/g)) if (!JA_VIDES.has(m[1])) prouver(m[1], 2);
            for (const m of tout.matchAll(/([\u30a1-\u30fa\u30fc]{2,10}(?:・[\u30a1-\u30fa\u30fc]{2,10})*)[はがも][^。「」\n]{0,14}?(?:言|笑|答|頷|うなず|叫|呟|つぶや|思|尋|首を|振り)/g)) prouver(m[1], 1);
        } else if (langue === 'ko') {
            // Sans `(?<!…)`, que les WebView d'Android 8 refusent.
            for (const m of tout.matchAll(/(^|[^가-힣])([가-힣]{2,4}) ?(씨|님|군|양)(?=[^가-힣]|은|는|이|가|을|를|의|도|과|와|에|께)/g)) if (!KO_VIDES.has(m[2])) prouver(m[2], 2);
        } else {
            const re = new RegExp(`([${FAMILLES}][\\u4e00-\\u9fff]{1,2}?)(?=(?:微微|淡淡|冷冷|轻声|輕聲|低声|低聲|大|冷|苦|沉声|沉聲)?(?:笑道|说道|說道|问道|問道|喝道|答道|叫道|道：|说：|說：|问：|問：|点头|點頭|摇头|搖頭|皱眉|皺眉|冷笑|心中|看着|看著))`, 'g');
            for (const m of tout.matchAll(re)) prouver(m[1], 1);
        }
        for (const [nom, preuves] of vus) {
            if (preuves < 2) continue;
            paragraphes.forEach((texte, p) => {
                for (let i = texte.indexOf(nom); i >= 0; i = texte.indexOf(nom, i + nom.length)) noter(noms, nom, { sur: true }, p, i);
            });
            const x = noms.get(nom);
            if (x) x.parle = preuves;
        }
    }

    /**
     * Les indices d'un chapitre.
     * @param {string[]} paragraphes  sans les titres
     * @param {string} langue
     * @param {string[]} [ajoutes]  des noms donnés à la main, que les règles ne voient pas
     * @returns {[string, any][]}
     */
    function relever(paragraphes, langue, ajoutes = []) {
        const noms = new Map(), l = String(langue || '').toLowerCase().split(/[-_]/)[0];
        const echantillon = paragraphes.slice(0, 40).join('');
        const ecriture = /[ぁ-んァ-ヶ]/.test(echantillon) ? 'ja' : /[가-힣]/.test(echantillon) ? 'ko' : /[\u4e00-\u9fff]/.test(echantillon) ? 'zh' : '';
        if (ecriture) autres(paragraphes, ecriture, noms); else if (l !== 'ar' && l !== 'he') latin(paragraphes, noms);
        for (const nom of ajoutes) {
            if (!nom || noms.has(nom)) continue;
            paragraphes.forEach((texte, p) => { for (let i = texte.indexOf(nom); i >= 0; i = texte.indexOf(nom, i + nom.length)) noter(noms, nom, { sur: true, parle: 1 }, p, i); });
        }
        // Un mot vu une fois en tête de phrase n'apprend rien : il ne vaut pas sa place.
        for (const [nom, x] of noms) if (x.n === 1 && !x.sur && !x.parle) noms.delete(nom);
        for (const [nom, x] of noms) for (const k of ['premier', 'dernier']) x[k] = [x[k][0], extrait(paragraphes[x[k][0]], x[k][1], nom.length)];
        return [...noms];
    }

    function typeDe(t) {
        if ((t.lieu >= 1.9 && t.lieu > t.parle * 1.5) || (t.lieu >= .9 && t.parle < .5)) return 'lieu';
        // « the Assassin », « the Twin Saints Alliance » : un métier, un groupe, pas quelqu'un.
        return t.parle >= 1 && t.article * 2 < t.n ? 'personnage' : 'autre';
    }

    /**
     * Additionne les chapitres lus, dans l'ordre, et décide.
     * @param {{ id: string, rang: number, titre: string, noms: [string, any][] }[]} chapitres
     * @param {Record<string, { avec?: string, type?: string, cache?: boolean, note?: string }>} [corrections]
     */
    function reunir(chapitres, corrections = {}) {
        const tous = new Map();
        for (const c of chapitres) for (const [nom, x] of c.noms) {
            const t = tous.get(nom) || { nom, n: 0, sur: 0, parle: 0, lieu: 0, article: 0, minuscule: 0, titres: {}, formes: new Map([[nom, 0]]), chapitres: new Map() };
            t.n += x.n; t.sur += x.sur; t.parle += x.parle; t.lieu += x.lieu; t.article += x.article || 0; t.minuscule += x.minuscule;
            for (const [k, v] of Object.entries(x.titres)) t.titres[k] = (t.titres[k] || 0) + v;
            t.formes.set(nom, t.n);
            t.chapitres.set(c.id, { id: c.id, rang: c.rang, titre: c.titre, n: x.n, premier: x.premier, dernier: x.dernier });
            tous.set(nom, t);
        }
        const verser = (de, vers) => {
            if (!de || !vers || de === vers) return;
            for (const k of ['n', 'sur', 'parle', 'lieu', 'article']) vers[k] += de[k];
            for (const [k, v] of Object.entries(de.titres)) vers.titres[k] = (vers.titres[k] || 0) + v;
            for (const [k, v] of de.formes) vers.formes.set(k, v);
            for (const [id, x] of de.chapitres) {
                const y = vers.chapitres.get(id);
                if (!y) { vers.chapitres.set(id, { ...x }); continue; }
                y.n += x.n;
                if (x.premier[0] < y.premier[0]) y.premier = x.premier;
                if (x.dernier[0] > y.dernier[0]) y.dernier = x.dernier;
            }
            tous.delete(de.nom);
        };
        // « Hier Arthur » en tête de phrase : le premier mot n'est pas du nom.
        for (const t of [...tous.values()]) {
            const vrai = !t.sur && t.nom.includes(' ') && tous.get(t.nom.slice(t.nom.indexOf(' ') + 1));
            if (vrai) { verser(t, vrai); vrai.formes.delete(t.nom); }
        }
        // Retenu : sûr au moins une fois, et vu deux fois, pris sur le fait, ou nom entier d'un nom connu.
        const connu = (m) => tous.get(m)?.sur;
        // « Feng » en tête de phrase vaut parce qu'on a lu « Lin Feng ».
        const longs = new Set([...tous.values()].filter((t) => t.sur && t.nom.includes(' ')).flatMap((t) => t.nom.split(' ').filter((m) => !PARTICULES.has(m.toLowerCase()))));
        for (const t of [...tous.values()]) {
            if (corrections[t.nom]) continue;
            const tenu = t.sur ? t.n >= 2 || t.parle >= 1 || (t.nom.includes(' ') && t.nom.split(' ').some(connu)) : (longs.has(t.nom) || (t.n >= 2 && t.parle >= 2)) && !t.minuscule;
            if (!tenu || t.minuscule > t.sur + t.parle) tous.delete(t.nom);
        }
        // « Charles Myriel » et « Charles-François Myriel » : une seule personne.
        const cleDe = (nom) => { const m = nom.split(' '); return m.length > 1 && m[0].split('-')[0] + ' ' + m[m.length - 1]; };
        for (const t of [...tous.values()]) {
            if (!t.nom.includes('-') || corrections[t.nom]?.type) continue;
            const court = [...tous.values()].find((x) => x !== t && cleDe(t.nom) && cleDe(x.nom) === cleDe(t.nom));
            if (court) verser(t, court);
        }
        // « Feng » est « Lin Feng » tant qu'il n'y a qu'un Feng.
        for (const t of [...tous.values()]) {
            if (t.nom.includes(' ') || corrections[t.nom]?.type || corrections[t.nom]?.avec) continue;
            const longs = [...tous.values()].filter((x) => x !== t && (x.n > 1 || t.article * 2 < t.n) && x.nom.split(' ').length > 1 && x.nom.split(' ').includes(t.nom)).sort((a, b) => b.n - a.n);
            if (longs.length && (longs.length === 1 || longs[0].n > 5 * longs[1].n)) verser(t, longs[0]);
        }
        for (const [nom, c] of Object.entries(corrections)) if (c.avec && c.avec !== nom) verser(tous.get(nom), tous.get(c.avec) || [...tous.values()].find((x) => x.formes.has(c.avec)));
        // « Lu Jing » est quelqu'un, puisque Lu Ping et Lu Fang le sont : même famille.
        const familles = new Map();
        for (const t of tous.values()) if (typeDe(t) === 'personnage' && t.nom.includes(' ')) { const m = t.nom.split(' '); for (const f of [m[0], m[m.length - 1]]) familles.set(f, (familles.get(f) || 0) + 1); }
        const parent = (t) => { const m = t.nom.split(' '); return m.length > 1 && t.article * 2 < t.n && (familles.get(m[0]) || familles.get(m[m.length - 1])); };
        return [...tous.values()].filter((t) => !corrections[t.nom]?.cache).map((t) => {
            const [titre, fois] = Object.entries(t.titres).sort((a, b) => b[1] - a[1])[0] || ['', 0];
            const l = [...t.chapitres.values()].sort((a, b) => a.rang - b.rang), c = corrections[t.nom] || {};
            return {
                nom: t.nom, affiche: titre && fois * 2 >= t.n ? `${titre} ${t.nom}` : t.nom, n: t.n,
                formes: [...t.formes].filter(([f]) => f !== t.nom).sort((a, b) => b[1] - a[1]).map(([f]) => f),
                type: c.type || (typeDe(t) === 'autre' && parent(t) ? 'personnage' : typeDe(t)),
                note: c.note || '', chapitres: l, premier: l[0], dernier: l[l.length - 1],
            };
        }).sort((a, b) => b.n - a.n || a.nom.localeCompare(b.nom));
    }

    window.MHNoms = { relever, reunir, extrait };
})();
