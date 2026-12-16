// categories-cachees.js — des catégories qu'on ne voit qu'avec le code (CPT-10)
//
// La liste des catégories cachées suit le compte (réglage `libCatMasquees`) :
// le serveur en a besoin pour ne pas les annoncer dans les notifications.
// Les MONTRER, en revanche, se décide sur l'appareil : il faut le code du
// verrou (CPT-09), et c'est valable jusqu'au prochain verrouillage.
//
// Une série cachée disparaît de la bibliothèque, de « Nouveautés », de
// l'accueil, des notifications et du widget d'écran d'accueil. Elle reste
// accessible par un lien direct : c'est un rideau, pas un coffre.
(function () {
    'use strict';
    window.MH = window.MH || {};
    if (window.MH.cachees) return;
    const CLE = 'libCatMasquees', OK = 'inko_cachees_ok', MAX = 100;

    const valider = (v) => (Array.isArray(v) ? v : [])
        .filter((c) => typeof c === 'string' && c.trim() && c.length <= 64).slice(0, MAX);
    // Relu à chaque fois : userdata.js peut la remplacer par celle du compte.
    const lire = () => valider(window.Storage?.getPref?.(CLE));
    function ecrire(l) {
        const liste = valider(l);
        window.Storage?.setPref?.(CLE, liste);
        // Un tableau remplace l'ancien : la fusion côté serveur ne garde pas
        // une catégorie qu'on vient de rendre visible.
        if (window.API?.isLoggedIn?.()) return window.API.me.saveSettings({ [CLE]: liste });
        return Promise.resolve();
    }
    /** Ce que le compte a retenu l'emporte sur l'appareil. */
    function recevoir(duCompte) {
        if (!Array.isArray(duCompte)) return;
        window.Storage?.setPref?.(CLE, valider(duCompte));
    }

    const montrees = () => { try { return sessionStorage.getItem(OK) === '1'; } catch (e) { return false; } };
    const estCachee = (cat) => !!cat && lire().includes(cat);
    /** La catégorie se voit-elle en ce moment ? */
    const voit = (cat) => !estCachee(cat) || montrees();
    /** La série se voit-elle ? (n'importe quel objet portant `category`) */
    const visible = (f) => !f || !f.category || voit(f.category);
    /** Faut-il la taire ailleurs (notification, widget, accueil) ? Toujours, montrée ou non. */
    const discrete = (f) => estCachee(f && f.category);

    /** L'identifiant est-il celui d'une série cachée ? D'après le miroir de la bibliothèque. */
    function serieCachee(mangaId) {
        if (!lire().length) return false;
        const favs = window.Storage?.getCachedLibrary?.()?.favs || [];
        const f = favs.find((x) => String(x.mangaId) === String(mangaId));
        return discrete(f);
    }

    const ERREUR_CODE = 'Choisis d’abord un code dans Paramètres, « Verrou de l’application ».';
    const avecCode = () => !!window.MH.verrou?.actif?.();

    /** Montre les catégories cachées, contre le code. Rend true si c'est fait. */
    async function montrer() {
        if (montrees()) return true;
        if (!avecCode()) { window.MH.toast?.(ERREUR_CODE); return false; }
        if (!(await window.MH.verrou.demander('Catégories cachées'))) return false;
        try { sessionStorage.setItem(OK, '1'); } catch (e) { /* noop */ }
        return true;
    }
    function recacher() { try { sessionStorage.removeItem(OK); } catch (e) { /* noop */ } }

    /** Cacher ou rendre visible une catégorie. Cacher demande un code sur l'appareil. */
    async function basculer(cat, cacher) {
        if (cacher && !avecCode()) throw new Error(ERREUR_CODE);
        const l = lire().filter((c) => c !== cat);
        if (cacher) l.push(cat);
        await ecrire(l);
    }
    /** `nouveau` nul : la catégorie est supprimée. */
    function renommer(ancien, nouveau) {
        if (!estCachee(ancien)) return;
        const l = lire().filter((c) => c !== ancien);
        if (nouveau && !l.includes(nouveau)) l.push(nouveau);
        ecrire(l).catch((e) => window.MH?.err?.('categories-cachees.js', e));
    }

    window.MH.cachees = {
        liste: () => [...lire()], recevoir, estCachee, voit, visible, discrete, serieCachee,
        montrees, montrer, recacher, basculer, renommer, avecCode,
    };
})();
