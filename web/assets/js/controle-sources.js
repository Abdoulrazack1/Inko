// ============================================================
// controle-sources.js — le contrôle quotidien, sur la page Sources (SRC-11)
// ------------------------------------------------------------
// Le hub interroge chaque source une fois par jour. Ici : quand a eu lieu le
// dernier passage, quelles sources n'ont pas répondu et pourquoi, et pour un
// administrateur, un bouton pour relancer le contrôle tout de suite.
// ============================================================
(function () {
    'use strict';

    /** « il y a 3 h », « il y a 2 j » : assez précis pour un contrôle quotidien. */
    function ilYA(ms, maintenant = Date.now()) {
        const d = Math.max(0, maintenant - ms);
        const min = Math.round(d / 60000);
        if (min < 1) return 'à l’instant';
        if (min < 60) return `il y a ${min} min`;
        const h = Math.round(min / 60);
        if (h < 48) return `il y a ${h} h`;
        return `il y a ${Math.round(h / 24)} j`;
    }

    /** Le résumé d'un rapport, en une phrase. Pure, pour les tests. */
    function resume(rapport, maintenant = Date.now()) {
        if (!rapport || !Array.isArray(rapport.sources)) return 'Pas encore de contrôle : le premier a lieu une demi-heure après le démarrage du serveur.';
        const enPanne = rapport.sources.filter((s) => s.etat !== 'ok').length;
        const quand = ilYA(rapport.le, maintenant);
        if (!rapport.sources.length) return `Dernier contrôle ${quand} : aucune source installée.`;
        if (!enPanne) return `Dernier contrôle ${quand} : les ${rapport.sources.length} sources ont répondu.`;
        return `Dernier contrôle ${quand} : ${enPanne} source${enPanne > 1 ? 's' : ''} sur ${rapport.sources.length} sans réponse.`;
    }

    function afficher(rapport) {
        const zone = document.getElementById('controle');
        if (!zone) return;
        zone.hidden = false;
        document.getElementById('controleEtat').textContent = resume(rapport);
        const liste = document.getElementById('controleListe');
        liste.textContent = '';
        for (const s of (rapport && rapport.sources) || []) {
            if (s.etat === 'ok') continue;
            const li = document.createElement('li');
            const nom = document.createElement('strong');
            nom.textContent = s.nom;
            li.append(nom, document.createTextNode(s.cause || 'Pas de réponse.'));
            liste.appendChild(li);
        }
    }

    async function charger() {
        try { afficher((await API.sources.controle()).rapport); } catch (e) { /* hors ligne : la section reste masquée */ }
    }

    const PAUSE_MS = 2000;
    const PATIENCE_MS = 10 * 60 * 1000;

    /** Attend la fin d'un contrôle en relisant le rapport ; rend le dernier connu. */
    async function suivre() {
        const fin = Date.now() + PATIENCE_MS;
        for (;;) {
            const r = await API.sources.controle();
            if (!r.enCours) return r.rapport;
            if (Date.now() > fin) throw new Error('il est encore en cours, reviens dans quelques minutes.');
            await new Promise((ok) => setTimeout(ok, PAUSE_MS));
        }
    }

    async function lancer(bouton) {
        bouton.disabled = true;
        const etat = document.getElementById('controleEtat');
        etat.textContent = 'Contrôle en cours : chaque source est interrogée à tour de rôle…';
        try {
            const avant = (await API.sources.controle()).rapport?.le;
            await API.sources.controleLancer();
            const rapport = await suivre();
            if (rapport?.le === avant) throw new Error('le serveur n’a pas pu le terminer.');
            afficher(rapport);
        } catch (e) { etat.textContent = 'Le contrôle n’a pas abouti : ' + (e.message || 'erreur inconnue'); } finally { bouton.disabled = false; }
    }

    async function demarrer() {
        await (API.ready || Promise.resolve());
        await charger();
        const b = document.getElementById('btnControler');
        if (b && API.user?.role === 'admin') {
            b.hidden = false;
            b.addEventListener('click', () => lancer(b));
        }
    }

    window.MH = window.MH || {};
    window.MH.controleSources = { resume, ilYA };
    if (typeof document !== 'undefined' && document.getElementById('controle')) {
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', demarrer);
        else demarrer();
    }
})();
