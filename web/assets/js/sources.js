// sources.js — Liste / activation des extensions
(function () {
    'use strict';

    document.addEventListener('DOMContentLoaded', async () => {
        MH.initPage('sources');
        // La santé des sources et les boutons d'admin demandent la session,
        // qui peut s'ouvrir juste après le chargement (connexion automatique).
        if (!API.isLoggedIn()) { try { await API.ready; } catch (e) { /* sans compte */ } }
        await render();
        wireUpdates();
    });

    // ── Mises à jour des extensions (modèle Mihon) ──
    function wireUpdates() {
        const btn = document.getElementById('btnCheckExt');
        const allBtn = document.getElementById('btnUpdateAll');
        const status = document.getElementById('extStatus');
        const box = document.getElementById('extUpdates');
        if (!btn) return;

        // Installer/mettre à jour une extension écrit un .js exécuté côté serveur pour
        // toute l'instance : réservé aux admins (audit §7.3, route /extensions/update).
        const isAdmin = API.user?.role === 'admin';
        if (!isAdmin) {
            btn.hidden = true;
            allBtn.hidden = true;
            return;
        }

        async function check() {
            btn.disabled = true;
            status.innerHTML = '<span class="spinner-inline petit"></span> Recherche de mises à jour…';
            const offres = document.getElementById('extOffres');
            try {
                const data = await API.sources.checkUpdates();
                const ups = (data.installed || []).filter(x => x.hasUpdate);
                const news = data.available || [];
                // SRC-02 : un dépôt muet ou dont la clé a changé se signale.
                window.MHDepots?.erreurs(data.depotsEnErreur || []);
                allBtn.hidden = !ups.length;
                offres.hidden = !ups.length && !news.length;
                if (offres.hidden) {
                    box.innerHTML = '';
                    status.textContent = 'Toutes les extensions sont à jour';
                    return;
                }
                status.textContent = '';
                document.getElementById('extOffresCompte').textContent = String(ups.length + news.length);
                box.innerHTML = [...ups, ...news.map(n => ({ ...n, current: '—', name: n.name || n.id, isNew: true }))].map(u => `
                    <div class="source-card source-maj">
                        ${lettre(u.name || u.id)}
                        <div class="source-meta">
                            <h3 class="source-name">${MH.esc(u.name || u.id)} ${u.isNew ? '<span class="source-nouvelle">Nouvelle</span>' : ''}</h3>
                            ${MH.html`${origineDepot(u.depot)}`}
                            <div class="source-desc">${u.isNew ? `Nouvelle source disponible · v${u.latest}` : `v${u.current} → <strong>v${u.latest}</strong>`}</div>
                            ${notesVersion(u.notes)}
                            ${empreinteLigne(u.empreinte, u.depot)}
                        </div>
                        <div class="source-actions">
                            <button class="btn btn-secondary btn-sm" data-upd="${MH.esc(u.id)}" ${u.empreinte ? '' : 'disabled title="Aucune empreinte publiée : l’installation serait refusée"'}>${u.isNew ? 'Installer' : 'Mettre à jour'}</button>
                        </div>
                    </div>`).join('');
                box.querySelectorAll('[data-upd]').forEach(b => b.addEventListener('click', () => doUpdate([b.dataset.upd], b)));
            } catch (e) {
                const m = MH.messageErreur(e);   // le bouton de recherche, juste à côté, relance
                status.textContent = m.titre;
            } finally { btn.disabled = false; }
        }

        // Ce qui change, AVANT d'installer : les notes de chaque version à venir.
        function notesVersion(notes) {
            if (!notes || !notes.length) return '<div class="maj-notes maj-notes-vide">Pas de notes publiées pour cette version.</div>';
            return `<details class="maj-notes"><summary>Ce qui change</summary>${notes.map(n => `
                <div class="maj-version"><strong>v${MH.esc(n.version)}</strong>${n.date ? ` · ${MH.esc(MH.date(n.date))}` : ''}
                <ul>${n.notes.map(x => `<li>${MH.esc(x)}</li>`).join('')}</ul></div>`).join('')}</details>`;
        }
        // Et ce qui sera vérifié : le code téléchargé doit avoir exactement
        // cette empreinte, sinon il est rejeté (SEC-07).
        function empreinteLigne(h, depot) {
            if (depot) return '<div class="maj-empreinte">Empreinte et signature du dépôt vérifiées à l’installation.</div>';
            return h
                ? `<div class="maj-empreinte" title="SHA-256 complet : ${MH.esc(h)}">Empreinte vérifiée à l’installation : <code>${MH.esc(h.slice(0, 12))}…</code></div>`
                : '<div class="maj-empreinte maj-empreinte-absente">Aucune empreinte publiée : installation impossible tant qu’elle manque.</div>';
        }

        async function doUpdate(ids, btnEl) {
            if (!API.isLoggedIn()) { MH.toast?.('Connecte-toi pour installer des mises à jour'); return; }
            if (btnEl) { btnEl.disabled = true; btnEl.textContent = '…'; }
            else { allBtn.disabled = true; allBtn.textContent = 'Installation…'; }
            try {
                const r = await API.sources.update(ids);
                const n = (r.updated || []).length;
                const verifiees = Object.values(r.verifiees || {}).filter(Boolean).length;
                MH.toast?.(`${n} extension(s) mise(s) à jour` + (n ? ` — empreinte vérifiée pour ${verifiees}` : '')
                    + ((r.failed || []).length ? ` · ${(r.failed || []).length} refusée(s) : ${(r.failed || [])[0].error}` : ''), 5000);
                await render();      // recharge la liste (nouvelles versions)
                await check();       // rafraîchit l'état des MAJ
            } catch (e) { MH.toastErreur(e, { quoi: 'Extensions non mises à jour.' }); }
            finally { if (allBtn) { allBtn.disabled = false; allBtn.textContent = 'Tout mettre à jour'; } }
        }

        btn.addEventListener('click', check);
        allBtn.addEventListener('click', () => doUpdate(null, null));
        check();   // recherche automatique des mises à jour au chargement

        // Les extensions ne s'installent plus par URL : elles sont publiées
        // uniquement via les nouvelles versions de l'app (logique release-only).
    }

    /** Beaucoup d'extensions répètent leur nom en tête de leur description, juste sous leur nom. */
    function descriptionDe(s) {
        const d = String(s.description || ''), debut = `${s.name} — `;
        return d.startsWith(debut) ? d.charAt(debut.length).toUpperCase() + d.slice(debut.length + 1) : d;
    }

    // SRC-02 : d'où vient une extension tierce.
    function origineDepot(d) {
        if (!d) return '';
        return d.retire
            ? MH.html`<div class="source-depot source-depot-retire">Vient d’un dépôt retiré : plus de mises à jour.</div>`
            : MH.html`<div class="source-depot">Dépôt : ${d.nom || d.url}</div>`;
    }

    // ── La liste ────────────────────────────────────────────
    // Une carte ne porte que ce qui sert à choisir : le nom, l'état, une phrase et
    // « Choisir ». Elle s'ouvre en entier sur la fiche (sources-fiche.js), qui relit
    // ce que la page sait ici.
    /** @type {{ sources: any[], sante: Map<string, any>, active: string|undefined, admin: boolean }} */
    const etat = { sources: [], sante: new Map(), active: undefined, admin: false };
    const trouver = (id) => etat.sources.find((s) => s.id === id);
    const estTexte = (s) => s.type === 'novel' || s.type === 'book';   // BUG-05 : Gutenberg est un « book »

    /** UXD-86 : la lettre et la teinte de la source, prises de son nom. */
    const lettre = (nom) => MH.html`<div class="source-icon" style="${`--source-h:${window.MHSourceActuelle.teinte(nom)}`}" aria-hidden="true">${(nom || '?')[0].toUpperCase()}</div>`;

    function carte(s) {
        const eteinte = !MH.isSourceEnabled(s.id), choisie = s.id === etat.active, h = etat.sante.get(s.id);
        return MH.html`<article class="source-card${choisie ? ' active' : ''}${eteinte ? ' eteinte' : ''}" data-id="${s.id}"
             data-langue="${String(s.lang || '').toLowerCase()}" data-type="${estTexte(s) ? 'texte' : 'manga'}"
             data-contenu="${contenuDe(s)}" data-sante="${etatSante(h)}"
             data-texte="${[s.name, s.id, s.description, s.lang].join(' ').toLowerCase()}">
            ${lettre(s.name)}
            <h3 class="source-name"><button type="button" class="source-ouvrir" data-fiche="${s.id}" aria-haspopup="dialog">${s.name}</button> ${badgeContenu(contenuDe(s))}</h3>
            <div class="source-lang"><span>${window.MHSourceActuelle.langue(s.lang)}</span>${pastilleSante(h, true)}</div>
            <p class="source-desc">${descriptionDe(s)}</p>
            ${origineDepot(s.depot)}
            <div class="source-pied">${window.MHFicheSource.barres(h)}
                ${eteinte ? MH.html`<span class="source-eteinte">Désactivée</span>`
        : choisie ? MH.html`<span class="source-active-badge">${MH.brut(MH.icon('check', 16))}<span>Choisie</span></span>`
            : MH.html`<button type="button" class="btn btn-secondary btn-sm" data-activate="${s.id}" aria-label="${`Choisir ${s.name}`}">Choisir</button>`}
            </div>
        </article>`;
    }

    const groupe = (titre, n, contenu) => (n ? MH.html`<section class="sources-group">
        <div class="sources-group-head"><h2 class="sources-group-title">${titre}</h2><span class="sources-group-count">${n}</span></div>
        <div class="sources-cartes">${contenu}</div></section>` : '');

    async function render() {
        const el = document.getElementById('sourcesGrid');
        if (!el) return;

        // La santé (AMEL-65) répond à « pourquoi cette source ne renvoie rien ? ».
        // Un échec laisse simplement les états absents.
        const [liste, sante] = await Promise.all([
            API.sources.list().catch((e) => e), API.sources.health().catch(() => [])]);
        if (!Array.isArray(liste)) {
            // Cette page est celle qu'on ouvre JUSTEMENT quand quelque chose ne
            // répond plus : elle dit quoi faire (taxonomie P1.6).
            MH.poserEtatErreur(el, liste, { onRetry: () => render() });
            // La carte de la source actuelle resterait sur ses squelettes.
            document.getElementById('sourceActuelle').hidden = true;
            return;
        }
        etat.sante = new Map((sante || []).map((h) => [h.id, h]));
        // AMEL-66 : l'ordre de préférence d'abord ; les autres gardent leur place.
        const sources = etat.sources = API.sources.sortByPreference(liste);
        etat.active = API.sources.current || sources[0]?.id;
        // S9 : installer et retirer touchent toute l'instance, le serveur exige un
        // rôle admin. Les boutons n'apparaissent pas à un simple compte.
        etat.admin = API.user?.role === 'admin';

        // Les extensions désinstallées, pour les remettre (admins).
        const retirees = etat.admin ? await API.sources.uninstalled().then((r) => (Array.isArray(r) ? r : []), () => []) : [];
        const mangas = sources.filter((s) => !estTexte(s)), textes = sources.filter(estTexte);
        el.innerHTML = MH.html`${soucis()}
            ${groupe('Mangas', mangas.length, mangas.map(carte))}
            ${groupe('Romans et livres', textes.length, textes.map(carte))}
            ${groupe('Désinstallées', retirees.length, retirees.map((id) => MH.html`<article class="source-card source-retiree">
                ${lettre(id)}<h3 class="source-name">${id}</h3>
                <div class="source-pied"><button type="button" class="btn btn-secondary btn-sm" data-reinstall-src="${id}" aria-label="${`Réinstaller ${id}`}">Réinstaller</button></div>
            </article>`))}`;
        if (!sources.length) {
            // Tout désinstaller ne laissait plus aucun moyen de revenir.
            const vide = document.createElement('div');
            el.prepend(vide);
            MH.poserEtatVide(vide, { signe: ['源', 142], titre: 'Aucune source installée', texte: retirees.length ? 'Réinstalle ici celles que tu veux parcourir.' : 'Demande à la personne qui gère ce hub d’en installer une.' });
        }

        window.MHSourceActuelle.peindre(trouver(etat.active), {
            etat: pastilleSante(etat.sante.get(etat.active), true), fiche: () => window.MHFicheSource.ouvrir(etat.active),
        });
        armerFiltres();
        armerListe(el);
        armerTestGeneral();
        window.MHFicheSource.rafraichir();
    }

    /** Un seul écouteur pour toute la liste, qui est réécrite à chaque changement. */
    function armerListe(el) {
        if (el.dataset.arme) return;
        el.dataset.arme = '1';
        el.addEventListener('click', async (e) => {
            const b = /** @type {HTMLElement} */ (e.target).closest('button');
            const d = b?.dataset;
            if (!d) return;
            if (d.fiche) window.MHFicheSource.ouvrir(d.fiche);
            else if (d.activate) choisir(d.activate);
            // SRC-07 : ouvrir le site lui-même, pour passer À LA MAIN le contrôle
            // qu'il demande. Inko ne remplit rien et ne contourne rien.
            else if (d.site) window.MHFicheSource.ouvrirSite(trouver(d.site).baseUrl);
            else if (d.adresse) window.MHFicheSource.changerAdresse(trouver(d.adresse), render);
            else if ('voirSoucis' in d) {
                const sel = /** @type {HTMLSelectElement} */ (document.getElementById('bfSante'));
                sel.value = 'ko';
                sel.dispatchEvent(new Event('input', { bubbles: true }));
                sel.focus();
            } else if (d.reinstallSrc) {
                b.setAttribute('disabled', '');
                try { await API.sources.reinstall(d.reinstallSrc); MH.toast('Extension réinstallée'); render(); }
                catch (err) { MH.toastErreur(err); b.removeAttribute('disabled'); }
            }
        });
    }

    async function choisir(id) {
        API.sources.current = id;
        MH.toast(`Tu parcours maintenant ${trouver(id)?.name || 'cette source'}.`);
        await render();
        // Le bouton pressé n'existe plus : le clavier reste sur la même source.
        /** @type {HTMLElement|null} */ (document.querySelector(`[data-fiche="${CSS.escape(id)}"]`))?.focus({ preventScroll: true });
    }

    /** Où elle se range parmi les siennes : les mangas d'un côté, les textes de l'autre. */
    function place(id) {
        const s = trouver(id), siennes = etat.sources.filter((x) => estTexte(x) === estTexte(s));
        return { rang: siennes.indexOf(s) + 1, total: siennes.length };
    }
    // AMEL-66 : une seule direction suffit. Remonter la dernière revient à
    // descendre celles du dessus. On part de l'ordre AFFICHÉ : la préférence
    // gardée peut être vide ou incomplète.
    function monter(id) {
        const s = trouver(id), ordre = etat.sources.map((x) => x.id);
        const siennes = etat.sources.filter((x) => estTexte(x) === estTexte(s)).map((x) => x.id);
        const devant = siennes[siennes.indexOf(id) - 1];
        if (!devant) { MH.toast('Déjà en tête'); return; }
        ordre.splice(ordre.indexOf(id), 1);
        ordre.splice(ordre.indexOf(devant), 0, id);
        API.sources.order = ordre;
        MH.toast('Ordre de préférence mis à jour');
        return render();
    }

    // PAGE-14 : toutes d'un coup, et le bilan en une vue. Une à une : ce sont
    // de vrais sites, et un bilan n'a pas besoin d'être instantané.
    function armerTestGeneral() {
        const tout = /** @type {HTMLButtonElement|null} */ (document.getElementById('btnTesterTout'));
        const aTester = etat.sources.filter((s) => MH.isSourceEnabled(s.id));
        if (!tout) return;
        tout.hidden = aTester.length < 2;
        tout.onclick = async () => {
            const zone = document.getElementById('bilanSources'), texte = tout.textContent, bilan = [];
            const duree = window.MHFicheSource.formaterMs;
            tout.disabled = true;
            zone.hidden = false;
            for (const [i, s] of aTester.entries()) {
                tout.textContent = `${i + 1} / ${aTester.length}`;
                let r;
                try { r = await API.sources.test(s.id); } catch (e) { r = { ok: false, error: e.message }; }
                bilan.push({ nom: s.name || s.id, ...r });
                const bons = bilan.filter((b) => b.ok).length;
                zone.innerHTML = MH.html`<strong>${bons} source(s) sur ${bilan.length} répondent</strong>
                    <ul>${[...bilan].sort((a, b) => Number(a.ok) - Number(b.ok)).map((b) => MH.html`<li class="${b.ok ? 'bon' : 'ko'}"><span>${MH.brut(MH.icon(b.ok ? 'check' : 'fermer', 14))} ${b.nom}</span><span>${b.ok ? (Number.isFinite(b.ms) ? duree(b.ms) : 'répond') : (b.error || 'échec')}</span></li>`)}</ul>`;
            }
            tout.disabled = false;
            tout.textContent = texte;
        };
    }

    // ── L'état d'une source ─────────────────────────────────
    const rienDuTout = (h) => (h.vides > 0 && !h.oks) || h.videsDeSuite >= 2;
    /** `court` : le mot seul, pour la liste. */
    function pastilleSante(h, court = false) {
        if (!h || (!h.oks && !h.fails)) return '';   // jamais appelée : la fiche le dit
        // `streak` = echecs CONSECUTIFS : c'est lui qui dit si la source est
        // cassee MAINTENANT, la ou un total d'echecs melerait des incidents
        // vieux de plusieurs heures.
        const casse = h.streak >= 3;
        const fragile = !casse && h.streak > 0;
        // SRC-02 : la panne qui répond 200. Une source dont le site a changé de
        // balisage ne lève aucune erreur — elle analyse une page qu'elle ne
        // comprend plus et rend une liste vide. `streak` reste donc à zéro et
        // la pastille affichait « Operationnelle ». C'est ainsi que novelbin
        // est restée verte ici pendant que le job hebdomadaire la déclarait
        // morte depuis quatre semaines.
        // Un vide compte aussi comme un appel réussi : deux listes vides de suite suffisent.
        const muette = !casse && !fragile && rienDuTout(h);
        const genre = casse ? 'ko' : (fragile || muette) ? 'moyen' : 'bon';
        const mot = casse ? 'Ne répond plus'
            : muette ? 'Répond, mais ne renvoie rien'
                : fragile ? 'Instable' : 'Répond bien';
        if (court) return MH.html`<span class="${`src-sante src-sante-${genre}`}"><span class="src-sante-point"></span>${mot}</span>`;
        // EXT-12 : en pause (EXT-11), elle n'est plus appelée pendant un
        // moment ; on dit quand elle sera réessayée, et que « Tester » force.
        const pause = h.pauseMs > 0
            ? ` · nouvel essai dans ${Math.max(1, Math.round(h.pauseMs / 1000))} s` : '';
        // La cause en français quand le serveur l'a reconnue, sinon son message.
        const cause = String((h.historique && h.historique.dernierePanne && h.historique.dernierePanne.cause) || h.error || '').slice(0, 90).replace(/\.$/, '');
        const detail = pause || (casse && cause ? ` — ${cause}`
            : muette ? ' — le site a probablement changé' : '');
        const quand = h.okAt && genre !== 'bon' ? ` · dernier succès ${window.MHFicheSource.ilYA(h.okAt)}` : '';
        return MH.html`<div class="${`src-sante src-sante-${genre}`}"><span class="src-sante-point"></span>${mot}${detail}<span class="src-sante-quand">${quand}</span></div>`;
    }

    /**
     * SRC-07 : le site demande une vérification (anti-robots, 403, 429).
     *
     * Inko ne la contourne pas : il le dit, et ouvre le site pour que la
     * personne la passe elle-même. Dans l'app de bureau, c'est une fenêtre
     * Inko à part (commande `ouvrir_site`), sans aucun accès à l'app ; sur
     * le web et Android, un nouvel onglet du navigateur.
     */
    const RE_VERIFICATION = /cloudflare|challenge|captcha|just a moment|attention required|v[ée]rification|anti-?robot|\b403\b|forbidden|\b429\b|too many|trop de requ/i;
    /**
     * SRC-05 : le nom de domaine ne répond plus, ou son certificat est
     * tombé. C'est souvent qu'un site a déménagé : on le propose, et un
     * administrateur peut indiquer la nouvelle adresse sans attendre une
     * mise à jour de l'extension. Inko ne devine pas l'adresse lui-même.
     */
    const RE_DEMENAGEMENT = /enotfound|getaddrinfo|eai_again|nom de domaine|cert|ssl|tls|self.signed|unable to verify/i;

    /** Ce motif explique-t-il la panne en cours ? La dernière panne ne compte que si rien n'a réussi depuis. */
    function enCause(h, re) {
        if (!h) return false;
        const p = h.historique && h.historique.dernierePanne;
        return (h.streak > 0 && re.test(h.error || '')) || !!(p && re.test(p.cause || '') && !(h.okAt && h.okAt > p.at));
    }

    /** Ce qui ne va pas, et le geste qui le règle ; vide quand tout va bien. */
    function souci(s, h) {
        if (s.baseUrl && enCause(h, RE_DEMENAGEMENT)) return MH.html`<div class="src-verif" role="note">
            <span>${s.adresse ? 'La nouvelle adresse ne répond pas non plus.' : 'Le site ne répond plus à son adresse : il a peut-être déménagé.'}${etat.admin ? '' : ' Un administrateur peut indiquer sa nouvelle adresse.'}</span>
            ${etat.admin ? MH.html`<button type="button" class="btn btn-secondary btn-sm" data-adresse="${s.id}">Indiquer la nouvelle adresse</button>` : ''}</div>`;
        if (s.baseUrl && enCause(h, RE_VERIFICATION)) return MH.html`<div class="src-verif" role="note">
            <span>Le site demande une vérification. Ouvre-le et passe-la toi-même, puis appuie sur « Tester ».</span>
            <button type="button" class="btn btn-secondary btn-sm" data-site="${s.id}">Ouvrir le site</button></div>`;
        return '';
    }

    /** En tête de liste, les sources qui demandent un geste. Au-delà de trois, c'est
     *  souvent le réseau : une seule ligne, et le filtre pour les voir. */
    function soucis() {
        const liste = etat.sources.map((s) => ({ s, h: etat.sante.get(s.id) }))
            .filter(({ s, h }) => MH.isSourceEnabled(s.id) && h && (h.streak >= 3 || String(souci(s, h))));
        if (!liste.length) return '';
        const point = MH.html`<span class="src-sante-point" aria-hidden="true"></span>`;
        if (liste.length > 3) return MH.html`<div class="src-soucis"><p class="src-souci">${point}<b>${liste.length} sources ne répondent plus</b>
            <button type="button" class="btn btn-secondary btn-sm" data-voir-soucis>Les voir</button></p></div>`;
        return MH.html`<ul class="src-soucis" aria-label="Sources en difficulté">${liste.map(({ s, h }) => MH.html`<li class="src-souci">${point}
            <div><b><button type="button" class="source-ouvrir" data-fiche="${s.id}" aria-haspopup="dialog">${s.name}</button></b> ${souci(s, h) || pastilleSante(h)}</div>${String(souci(s, h)) ? '' : MH.brut(MH.icon('chevron', 16))}</li>`)}</ul>`;
    }

    // ── SRC-03 : la boutique — chercher, filtrer, lire les versions ──
    const CONTENUS = { sur: null, mixte: ['source-contenu-mixte', '+18 à part'], adulte: ['source-nsfw', '18+'] };
    /** 'sur' | 'mixte' | 'adulte' : déclaré par le hub, sinon déduit de `nsfw`. Pure. */
    function contenuDe(s) {
        return ['sur', 'mixte', 'adulte'].includes(s && s.contenu) ? s.contenu : (s && s.nsfw ? 'adulte' : 'sur');
    }
    function badgeContenu(c) {
        const b = CONTENUS[c];
        return b ? MH.html`<span class="${b[0]}" title="${c === 'mixte' ? 'Des titres pour adultes, montrés seulement dans l’espace +18' : 'Contenu pour adultes'}">${b[1]}</span>` : '';
    }
    /** 'ok' | 'ko' | '' d'après la santé mesurée. Pure. */
    function etatSante(h) {
        if (!h || (!h.oks && !h.fails && !h.vides)) return '';
        // Mêmes seuils que la pastille : échecs à la suite, réponses vides, ou trop d'échecs.
        if (h.streak > 0 || rienDuTout(h) || h.tauxEchec >= 20) return 'ko';
        return h.oks > 0 ? 'ok' : '';
    }
    /** Les cartes visibles pour ces filtres. Pure, sur des objets { langue, type, contenu, sante, texte }. */
    function filtrer(cartes, f) {
        const mots = String(f.texte || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/\s+/).filter(Boolean);
        return cartes.filter(c => {
            const texte = String(c.texte || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            return (!f.langue || c.langue === f.langue)
                && (!f.type || c.type === f.type)
                && (!f.contenu || c.contenu === f.contenu)
                && (!f.sante || c.sante === f.sante)
                && mots.every(m => texte.includes(m));
        });
    }
    window.MHSources = { rendre: () => render(), etat, trouver, place, monter, lettre, estTexte, contenuDe, badgeContenu, descriptionDe, origineDepot, pastilleSante, souci };
    window.MH._boutique = { contenuDe, etatSante, filtrer };   // exposé pour les tests

    /** La barre de filtres se remet à jour avec la liste ; ses écouteurs ne se posent qu'une fois. */
    function armerFiltres() {
        const form = /** @type {any} */ (document.getElementById('boutiqueFiltres')), types = document.getElementById('bfTypes');
        form.hidden = etat.sources.length < 2;
        const langues = [...new Set(etat.sources.map(s => String(s.lang || '').toLowerCase()).filter(Boolean))].sort();
        const choisie = form.bfLangue.value;
        form.bfLangue.innerHTML = MH.html`<option value="">Toutes les langues</option>${langues.map(l => MH.html`<option value="${l}">${window.MHSourceActuelle.langue(l)}</option>`)}`;
        if (langues.includes(choisie)) form.bfLangue.value = choisie;
        // Le type en pastilles, avec son compte. D'une seule sorte, il n'y a rien à choisir.
        const textes = etat.sources.filter(estTexte).length, combien = { '': etat.sources.length, manga: etat.sources.length - textes, texte: textes };
        types.hidden = !combien.manga || !textes;
        if (types.hidden) form.dataset.type = '';
        types.querySelectorAll('button').forEach((b) => { b.querySelector('span').textContent = String(combien[b.dataset.type]); });
        if (!form.dataset.arme) {
            form.dataset.arme = '1';
            form.addEventListener('input', appliquerFiltres);
            form.addEventListener('submit', (e) => e.preventDefault());
            types.addEventListener('click', (e) => {
                const b = e.target.closest('button');
                if (b) { form.dataset.type = b.dataset.type; appliquerFiltres(); }
            });
        }
        appliquerFiltres();
    }

    function appliquerFiltres() {
        const form = /** @type {any} */ (document.getElementById('boutiqueFiltres')), grille = document.getElementById('sourcesGrid');
        const f = { texte: form.bfTexte.value, langue: form.bfLangue.value, type: form.dataset.type || '', contenu: form.bfContenu.value, sante: form.bfSante.value };
        document.querySelectorAll('#bfTypes button').forEach((b) => b.setAttribute('aria-pressed', String(/** @type {HTMLElement} */ (b).dataset.type === f.type)));
        const cartes = /** @type {HTMLElement[]} */ ([...grille.querySelectorAll('.source-card[data-langue]')]);
        const visibles = new Set(filtrer(cartes.map(c => ({ el: c, ...c.dataset })), f).map(c => c.el));
        const actif = Object.values(f).some(Boolean);
        cartes.forEach(c => { c.hidden = !visibles.has(c); });
        // Les groupes vides s'effacent ; les alertes et les désinstallées aussi : on cherche une source.
        grille.querySelectorAll('.sources-group').forEach(g => {
            /** @type {HTMLElement} */ (g).hidden = g.querySelector('.source-card[data-langue]') ? !g.querySelector('.source-card[data-langue]:not([hidden])') : actif;
        });
        const alertes = /** @type {HTMLElement|null} */ (grille.querySelector('.src-soucis'));
        if (alertes) alertes.hidden = actif;
        document.getElementById('bfCompte').textContent = actif ? `${visibles.size} sur ${cartes.length}` : '';
        grille.querySelector('.boutique-vide')?.remove();
        if (actif && !visibles.size) {
            const vide = document.createElement('p');
            vide.className = 'boutique-vide';
            vide.textContent = 'Aucune extension ne correspond à ces filtres.';
            grille.prepend(vide);
        }
    }
})();
