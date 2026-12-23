// dl-fond.js — DL-07 : dans l'application Android, c'est le téléphone qui télécharge
// ------------------------------------------------------------
// Chargé UNIQUEMENT dans l'APK (scripts/mobile/build-mobile-www.js). Ailleurs,
// `window.INKO_FOND` n'existe pas et la file (dl-file.js) travaille comme avant.
//
// La file vivait dans la page : quitter l'application l'arrêtait. Ici, la page
// ne fait plus que deux choses — CONFIER un chapitre (ses adresses, ses règles)
// et RÉCOLTER ceux qui sont finis. Entre les deux, TelechargementWorker.java
// travaille, que la page existe ou non.
//
// Un chapitre se confie dès qu'il entre dans la file, même s'il faut attendre
// la nuit ou le Wi-Fi : au moment venu, plus personne ne sera là pour demander
// ses adresses à la source.
(function () {
    'use strict';

    const F = window.Capacitor?.isNativePlatform?.() && window.Capacitor.Plugins?.InkoFond;
    if (!F) return;

    const ENTRE_DEUX = 300;      // on demande les adresses une par une, sans presser la source
    const REVENIR = 60000;
    const ECHECS_MAX = 3;

    let etat = { travaux: [], actif: false };
    let courant = null;          // { nom, fait, total }
    let manque = '', quota = false;
    let enMarche = false, encore = false, reessai = null, demande = false;
    const suivis = new Map();    // chapterId → { onProgress, ok, non }

    const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
    const err = (e) => window.MH?.err?.('dl-fond.js', e);

    // Un nom de dossier : l'identifiant vient d'une source, il peut contenir
    // n'importe quoi et être très long. L'empreinte sépare deux chapitres dont
    // les cent premiers caractères sont les mêmes.
    function nomDe(id) {
        const s = String(id);
        let h = 0x811c9dc5;
        for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
        return s.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 100) + '-' + (h >>> 0).toString(16).padStart(8, '0');
    }

    // ── Demander, confier ───────────────────────────────────

    const base = () => (window.INKO_HUB && window.API?.base) || '';

    /** Où le téléphone redemandera les adresses si elles ont expiré : le hub, ou MangaDex, dont l'API est faite pour ça. */
    function relaisDe(info) {
        const m = /^@([\w-]+)~([\s\S]+)$/.exec(String(info.chapterId));
        const source = m ? m[1] : info.source, id = encodeURIComponent(m ? m[2] : info.chapterId);
        if (!source) return '';
        if (base()) return `${base()}/sources/${encodeURIComponent(source)}/chapters/${id}/pages`;
        return source === 'mangadex' ? `https://api.mangadex.org/at-home/server/${id}` : '';
    }

    async function demander(info) {
        const d = await window.DlFile.demanderPages(info);
        return (d.pages || []).map((p) => p.url).filter(Boolean);
    }

    async function confier(info, urls) {
        const numero = info.chapterNum == null || info.chapterNum === '' ? '' : ` · Ch. ${info.chapterNum}`;
        await F.confier({
            nom: nomDe(info.chapterId), id: String(info.chapterId), urls, seul: !!info.auto,
            titre: (info.mangaTitle || '') + numero, base: base(), relais: relaisDe(info),
            info: JSON.stringify({
                chapterId: info.chapterId, mangaId: info.mangaId, chapterNum: info.chapterNum ?? null,
                mangaTitle: info.mangaTitle || '', cover: info.cover || '', source: info.source || '',
                ...(info.auto ? { auto: true } : {}), ...(info.relu ? { relu: true } : {}),
            }),
        });
        if (!info.auto && !demande) { demande = true; window.INKO_NATIF?.demanderNotifTelechargement?.(); }
    }

    function demarrer() {
        const R = window.MHDl, c = R?.conditions?.(), force = R?.force?.();
        return F.demarrer({
            agent: navigator.userAgent, ...(window.INKO_TOKEN ? { jeton: window.INKO_TOKEN } : {}),
            ...(c ? { wifi: !!c.wifi, secteur: !!c.secteur, plage: c.plage || '' } : {}),
            ...(typeof force === 'boolean' ? { forcer: force } : {}),
        });
    }

    // ── Récolter ────────────────────────────────────────────

    async function relire() {
        const e = await F.etat();
        etat = {
            ...e, travaux: (e.travaux || []).map((t) => {
                let info = {};
                try { info = JSON.parse(t.info || '{}'); } catch (x) { /* fichier abîmé : l'identifiant suffit */ }
                return { ...t, info: { chapterId: t.id, ...info } };
            }),
        };
        const t = etat.travaux.find((x) => x.nom === e.courant);
        courant = t && !t.fini ? { nom: t.nom, fait: t.faits, total: t.total } : null;
        // La pause posée depuis la notification vaut ici ; celle d'avant la
        // mise à jour, que le téléphone ignore encore, lui est donnée.
        const file = window.DlFile;
        if (!file) return;
        if (typeof e.pause === 'boolean') file.adopterPause(e.pause);
        else if (file.enPause()) await F.pause({ actif: true });
        const reste = etat.travaux.find((x) => !x.fini && !x.bloque);
        manque = reste && !etat.actif && !file.enPause() ? await (window.MHDl?.attente?.(reste.info) || '') : '';
    }

    async function recolterUn(t) {
        const id = t.id;
        // Une page refusée peut n'être qu'une adresse périmée. Quand le
        // téléphone n'a pas su les redemander lui-même, la page le fait, une fois.
        if ((t.absentes || t.bloque) && !t.info.relu && !relaisDe(t.info) && await rafraichir(t)) return;
        if (t.bloque) {
            window.DlFile?.marquer(id, { bloque: true, erreur: t.message || 'Échec' });
            finir(id, null, new Error(t.message || 'Échec'));
            return;
        }
        const d = await F.lire({ nom: t.nom });
        await window.Downloads.adopter(t.info, {
            urls: d.urls, fichiers: d.fichiers.map((f) => f || null), octets: d.octets, absentes: t.absentes, dossier: t.nom, range: !!d.range,
        });
        // La file d'abord : si la page se ferme entre les deux, le chapitre est
        // rangé une seconde fois. Dans l'autre sens, il restait en file alors que
        // le téléphone l'avait oublié, et repartait de zéro.
        window.DlFile?.retirer(id, { fini: true });
        await F.oublier({ nom: t.nom });
        finir(id, { count: d.urls.length, failed: t.absentes });
    }

    async function rafraichir(t) {
        try {
            const urls = await demander(t.info);
            if (!urls.length) return false;
            if (urls.length !== t.total) await F.effacer({ noms: [t.nom] });
            await confier({ ...t.info, relu: true }, urls);
            await demarrer();
            return true;
        } catch (e) { return false; }
    }

    function finir(id, resultat, erreur) {
        const s = suivis.get(id);
        if (!s) return;
        suivis.delete(id);
        if (erreur) s.non(erreur); else s.ok(resultat);
    }

    // Une récolte à la fois, dans l'ordre : deux qui se croisent rangeraient
    // deux fois le même chapitre.
    let chaine = Promise.resolve();
    function recolter() {
        chaine = chaine.then(async () => {
            await relire();
            if (!window.Downloads?.adopter) return;
            for (const t of etat.travaux) {
                if (!t.fini && !(t.bloque && !window.DlFile?.liste().find((x) => x.chapterId === t.id)?.bloque)) continue;
                try { await recolterUn(t); } catch (e) { err(e); }
            }
            etat.travaux = etat.travaux.filter((t) => !t.fini);
        }).catch(err).then(() => window.DlFile?.prevenir());
        return chaine;
    }

    let premiere = null;
    /** Ce qui s'est fini application fermée est rangé avant qu'on regarde la liste. */
    function pret() {
        if (!premiere) premiere = Promise.race([recolter(), dormir(3000)]);
        return premiere;
    }

    // ── Tenir la file ───────────────────────────────────────

    const tenu = (id) => etat.travaux.find((t) => t.id === String(id) && !t.bloque);

    async function tourner() {
        if (enMarche) { encore = true; return; }
        enMarche = true;
        clearTimeout(reessai);
        const file = window.DlFile;
        try {
            await recolter();
            // Un travail que la file d'ici ne connaît pas (stockage du site
            // effacé) : il y revient, sinon on ne pourrait ni le voir ni l'arrêter.
            for (const t of etat.travaux) {
                if (t.fini) continue;
                file.reprendre(t.info);
                if (t.bloque) file.marquer(t.id, { bloque: true, erreur: t.message || 'Échec' });
            }
            const rates = new Set();
            quota = false;
            while (!file.enPause()) {
                const item = file.liste().find((it) => !it.bloque && !rates.has(it.chapterId) && !tenu(it.chapterId));
                if (!item) break;
                try {
                    await window.Downloads.autoriser(item.chapterId);
                    const urls = await demander(item);
                    if (!urls.length) throw new Error('aucune page renvoyée par la source');
                    await confier(item, urls);
                    etat.travaux.push({ id: String(item.chapterId), nom: nomDe(item.chapterId), info: item, faits: 0, total: urls.length });
                    await demarrer();
                } catch (e) {
                    if (e?.code === 'QUOTA_TELECHARGEMENTS') { quota = true; break; }
                    rates.add(item.chapterId);
                    // Hors réseau, la source n'y est pour rien.
                    if (navigator.onLine !== false) file.marquer(item.chapterId, { echecs: (item.echecs || 0) + 1, erreur: e?.message || String(e), bloque: (item.echecs || 0) + 1 >= ECHECS_MAX });
                    err(e);
                }
                await dormir(ENTRE_DEUX);
            }
            await ranger();
            // Confié puis oublié (application arrêtée de force) : on relance.
            if (!file.enPause() && etat.travaux.some((t) => !t.fini && !t.bloque && !t.essais)) await demarrer();
            if (rates.size || quota) reessai = setTimeout(tourner, quota ? REVENIR * 30 : REVENIR);
        } catch (e) { err(e); } finally {
            enMarche = false;
            file.prevenir();
        }
        if (encore) { encore = false; tourner(); }
    }

    async function ranger() {
        const noms = window.DlFile.liste().filter((it) => tenu(it.chapterId)).map((it) => nomDe(it.chapterId));
        const la = etat.travaux.filter((t) => noms.includes(t.nom)).map((t) => t.nom);
        if (noms.join() === la.join()) return;
        await F.ordonner({ noms });
        etat.travaux.sort((a, b) => noms.indexOf(a.nom) - noms.indexOf(b.nom));
    }

    F.addListener('progression', (p) => {
        const t = etat.travaux.find((x) => x.nom === p.nom);
        if (!t) return;
        etat.actif = true; manque = '';
        t.faits = p.faits;
        courant = { nom: p.nom, fait: p.faits, total: p.total };
        suivis.get(t.id)?.onProgress?.(p.faits, p.total);
        window.DlFile?.prevenir();
    });
    F.addListener('change', () => { recolter(); });

    window.INKO_FOND = {
        nomDe, pret, recolter, tourner, ranger,
        // ── Pour dl-file.js ──
        enCours() {
            const t = courant && etat.travaux.find((x) => x.nom === courant.nom);
            return t ? { chapterId: t.info.chapterId, fait: courant.fait, total: courant.total } : null;
        },
        attente: () => (quota ? 'quota' : etat.plein ? 'place' : manque),
        async abandonner(ids) {
            const noms = ids.map(nomDe);
            etat.travaux = etat.travaux.filter((t) => !noms.includes(t.nom));
            if (courant && noms.includes(courant.nom)) courant = null;
            ids.forEach((id) => finir(String(id), null, new Error('__cancelled__')));
            await F.effacer({ noms });
        },
        /** Les règles ont changé, ou « quand même » : le téléphone doit le savoir, quoi qu'il attende. */
        async reessayer() { await demarrer(); return tourner(); },
        /** De nouveau en jeu : le téléphone oublie l'échec, garde les pages déjà prises. */
        async relancer(ids) {
            for (const id of ids) await F.oublier({ nom: nomDe(id) });
            etat.travaux = etat.travaux.filter((t) => !ids.map(String).includes(t.id));
            return tourner();
        },
        async pause(actif) {
            await F.pause({ actif });
            if (!actif) tourner();
        },
        // ── Pour downloads.js ──
        tient: (id) => !!tenu(id),
        /** Un chapitre demandé depuis sa page : il passe devant, et la promesse se tient quand il est rangé. */
        async prendre(info, urls, onProgress) {
            await pret();
            const id = String(info.chapterId), file = window.DlFile;
            const attente = new Promise((ok, non) => suivis.set(id, { onProgress, ok, non }));
            await confier(info, urls);
            etat.travaux = [{ id, nom: nomDe(id), info, faits: 0, total: urls.length }, ...etat.travaux.filter((t) => t.id !== id)];
            await F.ordonner({ noms: [nomDe(id)] });
            file?.reprendre(info, { premier: true });
            if (file?.enPause()) window.MH?.toast?.('Ajouté en tête de la file, qui est en pause.');
            else await demarrer();
            return attente;
        },
        // ── DL-06 : le dossier choisi ──
        dossier: () => F.dossier(),
        choisirDossier: () => F.choisirDossier(),
        renoncerDossier: () => F.renoncerDossier(),
        supprimer: (nom) => F.effacer({ noms: [nom] }),
        manquantes: async (c) => (await F.verifier({ nom: c.dossier, total: c.pages.length })).manquantes || 0,
        async sortir(c) {
            const d = await F.ranger({ nom: c.dossier, total: c.pages.length, info: JSON.stringify({ mangaTitle: c.mangaTitle, chapterNum: c.chapterNum, source: c.source }) });
            return { ...d, fichiers: d.fichiers.map((f) => f || null) };
        },
        libre: async () => (await F.etat()).libre || 0,
    };
})();
