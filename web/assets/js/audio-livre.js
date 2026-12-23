// ============================================================
// audio-livre.js — ce qu'un livre audio dit de lui-même (FMT-08)
// ------------------------------------------------------------
// Un M4B range tout dans des « boîtes » MP4 : titre, auteur, lecteur, durée,
// couverture et chapitres. Un MP3 fait de même dans son étiquette ID3v2. On n'en
// lit que le nécessaire, quelques kilo-octets : un livre de vingt heures pèse
// un demi-giga, et le charger pour connaître son titre n'aurait pas de sens.
//
// L'analyse est un générateur qui DEMANDE des octets (`yield [position, taille]`)
// et ne sait pas d'où ils viennent. La même sert donc dans le navigateur (un
// fichier choisi) et sur le hub (un dossier surveillé, voir lib/audio-fichier.js).
//
// Tout vient du fichier, donc de n'importe qui : chaque taille lue est bornée
// avant de servir, et une boîte abîmée arrête l'analyse au lieu de la planter.
// ============================================================
/* global module */
(function (fabrique) {
    const api = fabrique();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else { window.MH = window.MH || {}; window.MH.audioLivre = api; }
})(() => {
    'use strict';

    const MAX_CHAPITRES = 1500, MAX_IMAGE = 12 * 1024 * 1024, MAX_ETIQUETTE = 24 * 1024 * 1024, MAX_TABLE = 512 * 1024;

    const u16 = (b, i) => (b[i] << 8) | b[i + 1];
    const u24 = (b, i) => (b[i] << 16) | (b[i + 1] << 8) | b[i + 2];
    const u32 = (b, i) => ((b[i] << 24) >>> 0) + u24(b, i + 1);
    const u64 = (b, i) => u32(b, i) * 4294967296 + u32(b, i + 4);
    const latin = (b, i, j) => { let s = ''; for (let k = i; k < j; k++) s += String.fromCharCode(b[k]); return s; };
    const utf8 = (b) => new TextDecoder('utf-8').decode(b);
    const net = (s) => String(s || '').replace(/[\u0000-\u001f\s]+/g, ' ').trim();
    const noms = (v) => [...new Set(String(v || '').split(/[;,\u0000]| & |\s\/\s/).map(net).filter(Boolean))].slice(0, 20);
    const annee = (v) => { const m = /\b(1[5-9]\d\d|20\d\d)\b/.exec(String(v || '')); return m ? Number(m[1]) : undefined; };
    const entier = (v) => { const m = /\d+/.exec(String(v || '')); return m ? Number(m[0]) : 0; };
    /** « 3/12 » du disque 2 passe après tout le disque 1. */
    const rang = (piste, disque) => (entier(piste) ? String((Math.max(1, entier(disque)) - 1) * 1000 + entier(piste)) : '');

    /** Retire ce qui est vide. */
    function compact(o) {
        return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '' && v !== 0 && !(Array.isArray(v) && !v.length)));
    }
    /** Des chapitres dans l'ordre, sans doublon, le premier au début. */
    function ranger(bruts, duree) {
        const l = bruts.filter((c) => Number.isFinite(c.debut) && c.debut >= 0 && (!duree || c.debut < duree))
            .sort((a, b) => a.debut - b.debut)
            .filter((c, i, t) => !i || c.debut - t[i - 1].debut >= 0.5)
            .slice(0, MAX_CHAPITRES)
            .map((c) => ({ debut: Math.round(c.debut * 1000) / 1000, titre: net(c.titre).slice(0, 200) }));
        if (l.length && l[0].debut < 2) l[0].debut = 0;
        return l;
    }

    // ── MP4 : M4B et M4A ─────────────────────────────────────
    /** Les boîtes filles entre deux positions : [{ type, debut, fin }]. */
    function* boites(debut, fin) {
        const l = [];
        let p = debut;
        while (p + 8 <= fin && l.length < 4000) {
            const t = yield [p, 16];
            if (t.length < 8) break;
            let taille = u32(t, 0), entete = 8;
            if (taille === 1 && t.length >= 16) { taille = u64(t, 8); entete = 16; } else if (taille === 0) taille = fin - p;
            if (taille < entete || p + taille > fin) break;
            l.push({ type: latin(t, 4, 8), debut: p + entete, fin: p + taille });
            p += taille;
        }
        return l;
    }
    const premiere = (l, type) => l.find((b) => b.type === type);
    /** Descend d'un nom de boîte au suivant ; null si l'un manque. */
    function* descendre(b, ...chemin) {
        for (const type of chemin) {
            if (!b) return null;
            b = premiere(yield* boites(b.debut, b.fin), type);
        }
        return b || null;
    }
    function* octets(b, max = MAX_TABLE) { return b ? yield [b.debut, Math.min(max, b.fin - b.debut)] : new Uint8Array(0); }

    /** Une valeur d'iTunes : le contenu de sa boîte « data ». */
    function* donnee(b, max) {
        const d = premiere(yield* boites(b.debut, b.fin), 'data');
        if (!d || d.fin - d.debut < 8) return null;
        const o = yield [d.debut, Math.min(max || 64 * 1024, d.fin - d.debut)];
        return { genre: u24(o, 1), octets: o.subarray(8), pos: d.debut + 8, n: d.fin - d.debut - 8 };
    }

    function* etiquettes(ilst, image) {
        const v = {}, libres = {};
        let pochette = null;
        for (const b of yield* boites(ilst.debut, ilst.fin)) {
            if (b.type === '----') {
                // Une étiquette libre porte son nom dans « name » : NARRATOR, SERIES…
                const n = premiere(yield* boites(b.debut, b.fin), 'name');
                const nom = n ? utf8((yield* octets(n, 256)).subarray(4)).toUpperCase() : '';
                const d = yield* donnee(b);
                if (nom && d) libres[nom] = utf8(d.octets);
            } else if (b.type === 'covr') {
                const d = yield* donnee(b, 16);
                if (d && d.n > 100 && d.n <= MAX_IMAGE) {
                    pochette = { mime: d.genre === 14 ? 'image/png' : 'image/jpeg' };
                    if (image) pochette.octets = yield [d.pos, d.n];
                }
            } else if (b.type === 'trkn' || b.type === 'disk') {
                const d = yield* donnee(b);
                if (d && d.octets.length >= 4) v[b.type] = u16(d.octets, 2);
            } else {
                const d = yield* donnee(b);
                if (d && d.genre <= 2) v[b.type] = utf8(d.octets);
            }
        }
        return { v, libres, pochette };
    }

    /** Les chapitres d'une piste de texte (QuickTime) : un échantillon par titre. */
    function* chapitresDePiste(piste) {
        const mdia = yield* descendre(piste, 'mdia');
        const stbl = yield* descendre(mdia, 'minf', 'stbl');
        if (!stbl) return [];
        const enTete = yield* octets(yield* descendre(mdia, 'mdhd'), 64);
        if (enTete.length < 24) return [];
        const echelle = u32(enTete, enTete[0] === 1 ? 20 : 12) || 1000;
        const tables = yield* boites(stbl.debut, stbl.fin);
        const stts = yield* octets(premiere(tables, 'stts')), stsz = yield* octets(premiere(tables, 'stsz')), stsc = yield* octets(premiere(tables, 'stsc'));
        const co64 = premiere(tables, 'co64'), stco = yield* octets(co64 || premiere(tables, 'stco'));
        if (stts.length < 8 || stsz.length < 12 || stsc.length < 8 || stco.length < 8) return [];

        const n = Math.min(u32(stsz, 8), MAX_CHAPITRES), fixe = u32(stsz, 4);
        const taille = (i) => fixe || (12 + i * 4 + 4 <= stsz.length ? u32(stsz, 12 + i * 4) : 0);
        const debuts = [];
        for (let i = 8, t = 0; i + 8 <= stts.length && debuts.length < n; i += 8) {
            const combien = Math.min(u32(stts, i), n), pas = u32(stts, i + 4);
            for (let k = 0; k < combien && debuts.length < n; k++) { debuts.push(t / echelle); t += pas; }
        }
        // Où se trouve chaque échantillon : combien par bloc, et où commence le bloc.
        const pas = co64 ? 8 : 4, blocs = Math.floor((stco.length - 8) / pas), regles = [];
        for (let i = 8; i + 12 <= stsc.length; i += 12) regles.push([u32(stsc, i), u32(stsc, i + 4)]);
        const l = [];
        let i = 0;
        for (let bloc = 1; bloc <= blocs && i < debuts.length; bloc++) {
            const j = 8 + (bloc - 1) * pas;
            let pos = co64 ? u64(stco, j) : u32(stco, j);
            const parBloc = Math.min((regles.filter((r) => r[0] <= bloc).pop() || [1, 1])[1], n);
            for (let k = 0; k < parBloc && i < debuts.length; k++, i++) {
                const o = yield [pos, Math.min(taille(i), 1024)];
                const long = o.length >= 2 ? Math.min(u16(o, 0), o.length - 2) : 0;
                const brut = o.subarray(2, 2 + long);
                const titre = brut[0] === 0xFE && brut[1] === 0xFF ? new TextDecoder('utf-16be').decode(brut.subarray(2)) : utf8(brut);
                l.push({ debut: debuts[i], titre });
                pos += taille(i);
            }
        }
        return l;
    }

    /** Les chapitres façon Nero (`chpl`) : au plus 255, en dixièmes de microseconde. */
    function chapitresNero(o) {
        const l = [];
        if (o.length < 9) return l;
        let p = o[0] ? 8 : 4;
        const n = o[p++];
        for (let i = 0; i < n && p + 9 <= o.length; i++) {
            const long = o[p + 8];
            l.push({ debut: u64(o, p) / 1e7, titre: utf8(o.subarray(p + 9, p + 9 + long)) });
            p += 9 + long;
        }
        return l;
    }

    function* mp4(taille, image) {
        const moov = premiere(yield* boites(0, taille), 'moov');
        if (!moov) throw new Error('Ce fichier audio est incomplet.');
        const dedans = yield* boites(moov.debut, moov.fin);
        const mvhd = yield* octets(premiere(dedans, 'mvhd'), 64);
        const long = mvhd[0] === 1;
        const duree = mvhd.length >= 32 ? (long ? u64(mvhd, 24) : u32(mvhd, 16)) / (u32(mvhd, long ? 20 : 12) || 1) : 0;

        const pistes = [];
        for (const p of dedans.filter((b) => b.type === 'trak').slice(0, 20)) {
            const filles = yield* boites(p.debut, p.fin), t = yield* octets(premiere(filles, 'tkhd'), 32), tref = premiere(filles, 'tref');
            const chap = tref ? yield* octets(yield* descendre(tref, 'chap'), 64) : new Uint8Array(0);
            pistes.push({ p, id: t.length >= 24 ? u32(t, t[0] === 1 ? 20 : 12) : 0, chap: chap.length >= 4 ? u32(chap, 0) : 0 });
        }
        const visee = pistes.find((x) => x.chap)?.chap, texte = visee && pistes.find((x) => x.id === visee);
        const udta = premiere(dedans, 'udta');
        const nero = udta ? chapitresNero(yield* octets(yield* descendre(udta, 'chpl'))) : [];
        const quicktime = texte ? yield* chapitresDePiste(texte.p) : [];
        const chapitres = ranger(quicktime.length >= nero.length ? quicktime : nero, duree);

        let e = { v: {}, libres: {}, pochette: null };
        const meta = udta && premiere(yield* boites(udta.debut, udta.fin), 'meta');
        if (meta) {
            // « meta » porte quatre octets de version chez Apple, aucun chez QuickTime.
            const t = yield [meta.debut, 8];
            const debut = latin(t, 4, 8) === 'hdlr' ? meta.debut : meta.debut + 4;
            const ilst = premiere(yield* boites(debut, meta.fin), 'ilst');
            if (ilst) e = yield* etiquettes(ilst, image);
        }
        const { v, libres } = e;
        return compact({
            genre: 'm4b', duree, chapitres, pochette: e.pochette,
            titre: net(v['©nam'] || v['©alb']), livre: net(v['©alb']), piste: rang(v.trkn, v.disk),
            auteurs: noms(v.aART || v['©ART']), narrateurs: noms(v['©nrt'] || libres.NARRATOR || libres.NARRATEDBY || v['©wrt']),
            genres: noms(v['©gen']), annee: annee(v['©day']), editeur: net(v['©pub'] || libres.PUBLISHER),
            resume: net(v.ldes || v.desc || v['©cmt']).slice(0, 2000), langue: net(libres.LANGUAGE).toLowerCase().slice(0, 12),
            serie: net(libres.SERIES || v['©mvn']), tome: net(libres['SERIES-PART'] || libres.PART).replace(',', '.'),
        });
    }

    // ── MP3 : étiquette ID3v2 et première trame ──────────────
    const synchro = (b, i) => ((b[i] & 127) << 21) | ((b[i + 1] & 127) << 14) | ((b[i + 2] & 127) << 7) | (b[i + 3] & 127);
    /** « FF 00 » vaut « FF » : l'écriture qui évite de fausses trames dans l'étiquette. */
    function desynchroniser(b) {
        const s = new Uint8Array(b.length);
        let n = 0;
        for (let i = 0; i < b.length; i++) { s[n++] = b[i]; if (b[i] === 0xFF && b[i + 1] === 0) i++; }
        return s.subarray(0, n);
    }
    function decoder(enc, b) {
        if (enc === 1 || enc === 2) {
            const petit = b[0] === 0xFF && b[1] === 0xFE, marque = petit || (b[0] === 0xFE && b[1] === 0xFF);
            return new TextDecoder(petit ? 'utf-16le' : 'utf-16be').decode(marque ? b.subarray(2) : b);
        }
        return enc === 3 ? utf8(b) : new TextDecoder('windows-1252').decode(b);
    }
    /** Coupe au premier zéro du codage : [avant, après]. */
    function couper(enc, b) {
        const pas = enc === 1 || enc === 2 ? 2 : 1;
        for (let i = 0; i + pas <= b.length; i += pas) if (!b[i] && (pas === 1 || !b[i + 1])) return [b.subarray(0, i), b.subarray(i + pas)];
        return [b, b.subarray(b.length)];
    }
    const texteId3 = (b) => (b.length ? decoder(b[0], b.subarray(1)).replace(/\u0000+$/, '') : '');
    const COURTS = { TT2: 'TIT2', TAL: 'TALB', TP1: 'TPE1', TP2: 'TPE2', TCM: 'TCOM', TCO: 'TCON', TYE: 'TYER', TRK: 'TRCK', TPA: 'TPOS', TPB: 'TPUB', TLA: 'TLAN', TLE: 'TLEN', COM: 'COMM' };

    /** Les cadres d'une étiquette : [{ id, corps }]. `version` : 2, 3 ou 4. */
    function cadres(b, version) {
        const l = [], idn = version === 2 ? 3 : 4, tete = version === 2 ? 6 : 10;
        let p = 0;
        while (p + tete <= b.length && b[p] && l.length < 5000) {
            const id = latin(b, p, p + idn);
            if (!/^[A-Z0-9]+$/.test(id)) break;
            const n = version === 2 ? u24(b, p + 3) : version === 4 ? synchro(b, p + 4) : u32(b, p + 4);
            const drapeaux = version === 2 ? 0 : b[p + 9];
            let corps = b.subarray(p + tete, p + tete + n);
            p += tete + n;
            if (version === 4) {
                if (drapeaux & 0x0C) continue;                    // compressé ou chiffré : on passe
                if (drapeaux & 0x01) corps = corps.subarray(4);   // la taille d'origine, répétée
                if (drapeaux & 0x02) corps = desynchroniser(corps);
            } else if (version === 3 && drapeaux & 0xC0) continue;
            l.push({ id: COURTS[id] || id, corps });
        }
        return l;
    }

    const DEBITS = [[0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]];
    const FREQUENCES = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };
    function trame(b, i) {
        if (b[i] !== 0xFF || (b[i + 1] & 0xE0) !== 0xE0) return null;
        const version = (b[i + 1] >> 3) & 3, couche = (b[i + 1] >> 1) & 3, debit = b[i + 2] >> 4, f = (b[i + 2] >> 2) & 3;
        if (version === 1 || couche !== 1 || !debit || debit === 15 || f === 3) return null;
        const un = version === 3, hz = FREQUENCES[version][f], kbps = DEBITS[un ? 0 : 1][debit], mono = b[i + 3] >> 6 === 3;
        return { hz, kbps, echantillons: un ? 1152 : 576, annexe: un ? (mono ? 17 : 32) : (mono ? 9 : 17), taille: Math.floor((un ? 144 : 72) * kbps * 1000 / hz) + ((b[i + 2] >> 1) & 1) };
    }
    function* dureeMp3(debut, taille) {
        const b = yield [debut, 64 * 1024];
        for (let i = 0; i + 4 < b.length; i++) {
            const t = trame(b, i);
            // Deux trames qui se suivent : un octet FF isolé ne trompe pas.
            if (!t || (i + t.taille + 4 < b.length && !trame(b, i + t.taille))) continue;
            const x = i + 4 + t.annexe, nom = latin(b, x, x + 4);
            if ((nom === 'Xing' || nom === 'Info') && b[x + 7] & 1) return u32(b, x + 8) * t.echantillons / t.hz;
            if (latin(b, i + 36, i + 40) === 'VBRI') return u32(b, i + 50) * t.echantillons / t.hz;
            return (taille - debut - i) * 8 / (t.kbps * 1000);
        }
        return 0;
    }

    function* mp3(taille, image) {
        const t = yield [0, 10];
        const v = {}, libres = {}, chapitres = [];
        let debutSon = 0, pochette = null;
        if (latin(t, 0, 3) === 'ID3' && t[3] >= 2 && t[3] <= 4) {
            const version = t[3], n = synchro(t, 6);
            debutSon = 10 + n + (t[5] & 0x10 ? 10 : 0);
            if (n <= MAX_ETIQUETTE) {
                let b = yield [10, Math.min(n, taille - 10)];
                if (t[5] & 0x80 && version < 4) b = desynchroniser(b);
                if (t[5] & 0x40 && version > 2) b = b.subarray(version === 4 ? synchro(b, 0) : u32(b, 0) + 4);
                const lire = (l) => {
                    for (const { id, corps } of l) {
                        if (id === 'TXXX') { const [nom, val] = couper(corps[0], corps.subarray(1)); libres[decoder(corps[0], nom).toUpperCase()] = decoder(corps[0], val).replace(/\u0000+$/, ''); }
                        else if (id === 'COMM' && corps.length > 4) { const [, val] = couper(corps[0], corps.subarray(4)); v.COMM = v.COMM || decoder(corps[0], val); }
                        else if (id === 'APIC' || id === 'PIC') lireImage(id, corps);
                        else if (id === 'CHAP') {
                            const [, reste] = couper(0, corps);
                            if (reste.length < 16) continue;
                            const titre = cadres(reste.subarray(16), version).find((c) => c.id === 'TIT2');
                            chapitres.push({ debut: u32(reste, 0) / 1000, titre: titre ? texteId3(titre.corps) : '' });
                        } else if ((id[0] === 'T' || id === 'MVNM' || id === 'MVIN') && !v[id]) v[id] = texteId3(corps);
                    }
                };
                const lireImage = (id, corps) => {
                    const enc = corps[0], [mime, suite] = id === 'PIC' ? [corps.subarray(1, 4), corps.subarray(4)] : couper(0, corps.subarray(1));
                    const genre = suite[0], octetsImage = couper(enc, suite.subarray(1))[1];
                    if (octetsImage.length < 100 || (pochette && genre !== 3)) return;   // 3 : la couverture
                    pochette = { mime: /png/i.test(latin(mime, 0, mime.length)) ? 'image/png' : 'image/jpeg', ...(image ? { octets: octetsImage } : {}) };
                };
                lire(cadres(b, version));
            }
        }
        const duree = (yield* dureeMp3(debutSon, taille)) || entier(v.TLEN) / 1000;
        return compact({
            genre: 'mp3', duree, chapitres: ranger(chapitres, duree), pochette,
            titre: net(v.TIT2 || v.TALB), livre: net(v.TALB), piste: rang(v.TRCK, v.TPOS),
            auteurs: noms(v.TPE2 || v.TPE1), narrateurs: noms(libres.NARRATOR || libres.NARRATEDBY || v.TCOM),
            genres: noms(String(v.TCON || '').replace(/\(\d+\)/g, '')), annee: annee(v.TDRC || v.TYER), editeur: net(v.TPUB),
            resume: net(v.COMM).slice(0, 2000), langue: net(v.TLAN).toLowerCase().slice(0, 12),
            serie: net(libres.SERIES || v.MVNM), tome: net(libres['SERIES-PART'] || v.MVIN).split('/')[0],
        });
    }

    /** 'm4b', 'mp3' ou null, d'après les premiers octets : le nom peut mentir. */
    function genreDe(b) {
        if (latin(b, 4, 8) === 'ftyp') return 'm4b';
        if (latin(b, 0, 3) === 'ID3' || trame(b, 0)) return 'mp3';
        return null;
    }

    /**
     * L'analyse complète. `image` : rapporter aussi les octets de la couverture.
     * @param {number} taille
     */
    function* analyser(taille, { image = false } = {}) {
        const g = genreDe(yield [0, 12]);
        if (!g) throw new Error('Ce fichier n’est ni un M4B ni un MP3.');
        return yield* (g === 'm4b' ? mp4(taille, image) : mp3(taille, image));
    }

    /**
     * Ce qu'on garde pour la bibliothèque, à partir de l'analyse et du chemin
     * (« Dune/03 - La gemme.mp3 »). Un livre découpé en MP3 est une série dont
     * chaque fichier est une partie ; un M4B est un livre entier.
     */
    function fiche(a, chemin = '') {
        const morceaux = String(chemin).split('/'), nom = net((morceaux.pop() || '').replace(/\.[^.]+$/, '').replace(/_/g, ' ')), dossier = net((morceaux.pop() || '').replace(/_/g, ' '));
        const m = {
            auteurs: a.auteurs, narrateurs: a.narrateurs, genres: a.genres, annee: a.annee, editeur: a.editeur, resume: a.resume, langue: a.langue,
            duree: a.duree ? Math.max(1, Math.round(a.duree)) : undefined,
        };
        if (a.genre === 'mp3') {
            const devine = /^(?:(?:disc|disque|cd)\s*\d+\s*[-_. ]*)?(\d{1,4})(?=\D|$)/i.exec(nom) || /(?:^|\D)(\d{1,4})$/.exec(nom);
            const piste = a.piste || (devine ? String(Number(devine[1])) : '');
            const livre = a.livre || dossier;
            if (livre && piste) return compact({ ...m, serie: livre, piste, titre: a.titre && a.titre !== livre ? a.titre : nom });
        }
        return compact({ ...m, titre: a.titre || nom, serie: a.serie, tome: /^\d+(\.\d+)?$/.test(a.tome || '') ? a.tome : undefined });
    }

    /** Mène l'analyse sur un fichier du navigateur, en gardant sous la main ce qu'il vient de lire. */
    async function lireBlob(blob, options) {
        const g = analyser(blob.size, options);
        let tampon = new Uint8Array(0), ou = 0, r = g.next();
        while (!r.done) {
            const [pos, n] = r.value, fin = Math.min(blob.size, pos + n);
            if (pos < ou || fin > ou + tampon.length) {
                ou = Math.min(pos, blob.size);
                tampon = new Uint8Array(await blob.slice(ou, Math.max(fin, ou + 32 * 1024)).arrayBuffer());
            }
            r = g.next(tampon.subarray(pos - ou, Math.max(pos - ou, fin - ou)));
        }
        return r.value;
    }

    return { analyser, fiche, lireBlob, genreDe };
});
