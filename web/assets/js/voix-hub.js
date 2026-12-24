// ============================================================
// voix-hub.js — un roman lu par le moteur de voix du hub (ROM-15)
// ------------------------------------------------------------
// Une voix naturelle demande un programme trop lourd pour un téléphone : le hub
// le fait tourner et rend du son. Le paragraphe est demandé phrase par phrase,
// pour commencer vite, montrer la phrase qui se dit et s'y reprendre ; les
// suivantes se préparent pendant qu'on écoute. Contrat des bouches : voix.js.
//
// « Garder l'audio de ce chapitre » le range sur l'appareil : il se réécoute
// sans réseau, et un hub lent le prépare à l'avance.
// ============================================================
'use strict';
(function () {
    if (window.MHVoixHub) return;
    const PREFIXE = 'hub:';
    const COURTE = 90, LONGUE = 380;    // signes d'une phrase dite d'un coup
    const AVANCE = 3;                   // phrases demandées avant d'en avoir besoin
    const EN_MAIN = 14;                 // sons gardés en mémoire
    const CHAPITRES = 12;               // chapitres gardés sur l'appareil

    /**
     * Le paragraphe en phrases, chacune avec sa place dans le texte. Les courtes
     * se rejoignent, une phrase sans fin se coupe à une virgule.
     * @param {string} texte
     * @returns {{ debut: number, fin: number }[]}
     */
    function phrases(texte) {
        const l = [];
        let debut = 0;
        const poser = (fin) => { if (texte.slice(debut, fin).trim()) l.push({ debut, fin }); else if (l.length) l[l.length - 1].fin = fin; debut = fin; };
        for (const m of texte.matchAll(/[.!?…。！？]+[»”"’)\]」』\s]*/g)) {
            const fin = m.index + m[0].length;
            while (fin - debut > LONGUE) {
                const bout = texte.slice(debut, debut + LONGUE), v = Math.max(bout.lastIndexOf(', '), bout.lastIndexOf('; '), bout.lastIndexOf('、'), bout.lastIndexOf('，')), e = bout.lastIndexOf(' ');
                poser(debut + (v > COURTE ? v + 1 : e > COURTE ? e + 1 : LONGUE));
            }
            if (fin - debut >= COURTE || fin >= texte.length) poser(fin);
        }
        while (debut < texte.length) poser(Math.min(texte.length, debut + LONGUE));
        return l;
    }

    // ── Les sons gardés sur l'appareil ───────────────────────
    let base = null;
    const ouvrirBase = () => (base ||= new Promise((ok, non) => {
        const r = indexedDB.open('inko-voix', 1);
        r.onupgradeneeded = () => {
            r.result.createObjectStore('sons', { keyPath: 'cle' }).createIndex('chapitre', 'chapitre');
            r.result.createObjectStore('chapitres', { keyPath: 'cle' });
        };
        r.onsuccess = () => ok(r.result);
        r.onerror = () => { base = null; non(r.error); };
    }));
    const attendre = (r) => new Promise((ok, non) => { r.onsuccess = () => ok(r.result); r.onerror = () => non(r.error); });
    const magasin = async (nom, mode = /** @type {IDBTransactionMode} */ ('readonly')) => (await ouvrirBase()).transaction(nom, mode).objectStore(nom);
    const cleDe = (voix, texte) => `${voix}|${texte}`;
    const relire = async (cle) => { try { return (await attendre((await magasin('sons')).get(cle)))?.son || null; } catch (e) { return null; } };

    async function oublier(chapitre) {
        const s = await magasin('sons', 'readwrite');
        for (const k of await attendre(s.index('chapitre').getAllKeys(chapitre))) s.delete(k);
        await attendre((await magasin('chapitres', 'readwrite')).delete(chapitre));
    }

    // ── Demander au hub ──────────────────────────────────────
    async function demander(voix, texte, signal) {
        const jeton = window.API.token;
        const r = await fetch(window.API.base + '/voix', {
            method: 'POST', credentials: 'include', signal,
            headers: { 'Content-Type': 'application/json', ...(jeton ? { Authorization: 'Bearer ' + jeton } : {}) },
            body: JSON.stringify({ texte, voix }),
        });
        if (!r.ok) throw Object.assign(new Error((await r.json().catch(() => ({}))).error || 'La voix du hub ne répond pas.'), { status: r.status });
        return r.blob();
    }
    const enMain = new Map();           // clé → promesse d'un son
    function son(voix, texte) {
        const cle = cleDe(voix, texte);
        if (!enMain.has(cle)) {
            const p = relire(cle).then((b) => b || demander(voix, texte));
            p.catch(() => enMain.delete(cle));
            enMain.set(cle, p);
            for (const k of enMain.keys()) { if (enMain.size <= EN_MAIN) break; enMain.delete(k); }
        }
        return enMain.get(cle);
    }

    // ── Garder un chapitre ───────────────────────────────────
    /** Un chapitre se reconnaît à son texte : le même livre importé deux fois ne se prépare qu'une. */
    const cleChapitre = (textes, voix) => { const t = textes.join('\n'); return `${voix}|${textes.length}|${t.length}|${t.slice(0, 120)}|${t.slice(-120)}`; };
    const garde = async (textes, voix) => { try { return !!(await attendre((await magasin('chapitres')).get(cleChapitre(textes, voix)))); } catch (e) { return false; } };
    /** Un hub très demandé, ou qui compte ses visites, répondra dans un instant. */
    async function patienter(voix, texte, signal, essais = 15) {
        for (;;) {
            try { return await demander(voix, texte, signal); }
            catch (e) { if (signal.aborted || !essais-- || (e.status !== 429 && e.status !== 503)) throw e; }
            await new Promise((ok) => setTimeout(ok, 4000));
        }
    }
    /** Fait dire tout le chapitre et le range ; `avance` reçoit une part de 0 à 1. */
    async function garder({ textes, voix, avance, signal }) {
        const cle = cleChapitre(textes, voix);
        const l = [...new Set(textes.flatMap((t) => phrases(t).map((p) => t.slice(p.debut, p.fin).trim())))];
        for (let i = 0; i < l.length; i++) {
            const k = cleDe(voix, l[i]), b = await relire(k) || await patienter(voix, l[i], signal);
            if (signal.aborted) throw new Error('arrêté');
            await attendre((await magasin('sons', 'readwrite')).put({ cle: k, chapitre: cle, son: b }));
            avance?.((i + 1) / l.length);
        }
        await attendre((await magasin('chapitres', 'readwrite')).put({ cle, quand: Date.now() }));
        const tous = (await attendre((await magasin('chapitres')).getAll())).sort((a, b) => b.quand - a.quand);
        for (const c of tous.slice(CHAPITRES)) await oublier(c.cle);
    }

    // ── La bouche ────────────────────────────────────────────
    // Safari ne laisse jouer sans geste qu'un son déjà lancé par un geste : le
    // même élément sert tout du long, amorcé par un silence.
    const SILENCE = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQQAAACAgICA';
    function creer(infos) {
        let lecteur = null, tour = 0, adresse = '';
        const ms = 'mediaSession' in navigator ? navigator.mediaSession : null;
        const nue = (v) => String(v || '').slice(PREFIXE.length);
        const lacher = () => { if (adresse) URL.revokeObjectURL(adresse); adresse = ''; };

        function ecranVerrouille(chapitre, livre, commande) {
            if (!ms || !window.MediaMetadata) return;
            const nom = livre?.discret ? {} : { title: chapitre.titre, artist: livre?.titre || '', artwork: livre?.couverture ? [{ src: new URL(livre.couverture, location.href).href }] : [] };
            ms.metadata = new window.MediaMetadata(nom);
            const gestes = { play: 'reprendre', pause: 'pause', previoustrack: 'avant', nexttrack: 'apres', stop: 'arreter' };
            for (const [n, c] of Object.entries(gestes)) { try { ms.setActionHandler(/** @type {any} */ (n), commande && (() => commande(c))); } catch (e) { /* geste inconnu de ce navigateur */ } }
        }
        /** Les phrases qui viennent après celle-ci, jusque dans le chapitre suivant. */
        function* apres(file, idx, rang) {
            for (const [n, c] of file.entries()) {
                for (let i = n ? 0 : idx; i < c.textes.length; i++) {
                    for (const p of phrases(c.textes[i]).slice(!n && i === idx ? rang + 1 : 0)) yield c.textes[i].slice(p.debut, p.fin).trim();
                }
            }
        }
        return {
            dire({ file, idx, debut, r, livre, ici, fini, rate, commande }) {
                const n = ++tour, texte = file[0].textes[idx], l = phrases(texte), voix = nue(r.voix);
                if (!lecteur) { lecteur = new Audio(SILENCE); lecteur.play().catch(() => {}); }
                ecranVerrouille(file[0], livre, commande);
                let rang = Math.max(0, l.findIndex((p) => p.fin > debut));
                const jouer = async () => {
                    if (rang >= l.length) { fini(); return; }
                    const p = l[rang];
                    ici(p.debut, p.fin);
                    let b;
                    try {
                        const attendu = son(voix, texte.slice(p.debut, p.fin).trim());
                        let k = 0;
                        for (const t of apres(file, idx, rang)) { if (++k > AVANCE) break; son(voix, t).catch(() => {}); }
                        b = await attendu;
                    } catch (e) { if (n === tour) rate('hub'); return; }
                    if (n !== tour) return;
                    lacher();
                    adresse = URL.createObjectURL(b);
                    lecteur.onended = () => { if (n === tour) { rang++; jouer(); } };
                    lecteur.onerror = () => { if (n === tour) rate('hub'); };
                    lecteur.src = adresse;
                    lecteur.defaultPlaybackRate = lecteur.playbackRate = r.vitesse;
                    if (ms) ms.playbackState = 'playing';
                    // Le navigateur attend un geste : le bouton lecture est là pour ça.
                    lecteur.play().catch((e) => { if (n === tour && e?.name === 'NotAllowedError') rate('geste'); });
                };
                jouer();
            },
            taire() {
                tour++;
                lecteur?.pause();
                if (ms) ms.playbackState = 'paused';
            },
            /** Une vitesse changée s'entend sans reprendre la phrase. */
            regler(r, avant) {
                if (!lecteur || r.voix !== avant.voix || r.langue !== avant.langue) return false;
                lecteur.defaultPlaybackRate = lecteur.playbackRate = r.vitesse;
                return true;
            },
            fermer() {
                enMain.clear(); lacher();
                if (!ms) return;
                ms.metadata = null; ms.playbackState = 'none';
                ecranVerrouille({ titre: '' }, { discret: true }, null);
                ms.metadata = null;
            },
            async voix(langue) {
                const courte = (x) => x.toLowerCase().split(/[-_]/)[0];
                return infos.voix.filter((v) => !v.lang || courte(v.lang) === langue).map((v) => ({ voiceURI: PREFIXE + v.id, nom: v.nom, lang: v.lang || langue }));
            },
        };
    }

    window.MHVoixHub = { creer, phrases, garde, garder };
})();
