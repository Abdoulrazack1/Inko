// stats.js — Page statistiques de lecture
(function () {
    'use strict';

    // Le chargement est une fonction NOMMÉE, et pas seulement pour la forme :
    // sans elle, l'état d'erreur ne pouvait offrir aucun « Réessayer » — il n'y
    // avait rien à rejouer. C'est ce qui manquait pour appliquer ici la
    // taxonomie P1.6, et c'est pour ça que la page en était restée à
    // « Erreur : <message> » en rouge, sans le moindre geste possible.
    async function charger() {
        const body = document.getElementById('stBody');
        if (!body) return;
        await (window.API?.ready || Promise.resolve());
        if (!API.isLoggedIn()) {
            // Audit N1 : message honnête (non connecté ≠ serveur en panne)
            body.innerHTML = `<div class="st-empty">${MH.guestNotice()}</div>`;
            return;
        }
        if (!body.querySelector('.mh-sq')) MH.squelette(body, { n: 4, type: 'bloc' });   // « Réessayer » : la page portait déjà le sien
        try {
            await window.UserData?.ready?.();
            // `events` est plafonne a 120 : suffisant pour l'activite recente,
            // pas pour un classement annuel. `readChapters` porte la date de
            // chaque chapitre lu, sans plafond — c'est la seule source juste.
            const [stats, events, favs, lus, prog] = await Promise.all([
                API.me.stats(), API.me.events(120),
                API.me.favorites().catch(() => []),
                API.me.readChapters().catch(() => ({})),
                API.me.progress().catch(() => ({})),
            ]);
            render(body, stats, events, favs, lus, prog);
            window.MHStatsBlocs.recevoir();
        } catch (e) {
            MH.poserEtatErreur(body, e, { onRetry: () => charger() });
        }
    }

    document.addEventListener('DOMContentLoaded', () => {
        MH.initPage('stats');
        charger();
    });

    function render(body, stats, events, favs, lus, prog) {
        const t = stats.totals || {};
        const streak = stats.streak || { current: 0, longest: 0 };
        const cards = [
            ['', t.chapters_read || 0, 'Chapitres lus'],
            ['', t.chapters_this_month || 0, 'Ce mois-ci'],
            ['accent', streak.current || 0, 'Jours d’affilée', streak.longest > (streak.current || 0) ? `Record : ${streak.longest}` : ''],
            // Audit BUG-16 : « Séries lues » (au moins un chapitre lu) et les
            // « SÉRIES SUIVIES » du profil (statut de suivi) sont deux mesures
            // différentes qui portaient le même mot — 13 ici, 5 là-bas.
            ['', t.series_read || 0, 'Séries commencées'],
            ['', t.favorites || 0, 'Favoris'],
        ];
        vignette = vignettes(favs, prog);
        // Objectif de lecture hebdomadaire (UserData)
        const goal = MH.objectifHebdo();
        void events;
        const readThisWeek = MH.lusSurSeptJours(stats.heatmap || {});
        const pct = goal > 0 ? Math.min(100, Math.round((readThisWeek / goal) * 100)) : 0;

        // Audit AMEL-60 : l'objectif était un nombre saisi à la main, sans
        // rapport avec le rythme réel — d'où des objectifs jamais atteints
        // (démotivants) ou atteints le mardi (sans intérêt). Le rythme est
        // pourtant mesuré. On propose la médiane des 8 dernières semaines,
        // arrondie vers le haut : viser sa médiane, c'est réussir une semaine
        // sur deux, ce qui est le point où un objectif tient encore.
        //
        // Médiane et non moyenne : un week-end de rattrapage à 40 chapitres
        // tirerait la moyenne au point de rendre l'objectif hors d'atteinte.
        const suggestion = suggererObjectif(stats.heatmap || {});

        // Défi de lecture annuel (UserData) — chapitres lus cette année via la heatmap
        const yGoal = Number((window.UserData?.getGoal?.() || {}).yearly) || 0;
        const curYear = String(new Date().getFullYear());
        const readThisYear = Object.entries(stats.heatmap || {}).reduce((n, [k, v]) => k.startsWith(curYear) ? n + v : n, 0);
        const yPct = yGoal > 0 ? Math.min(100, Math.round((readThisYear / yGoal) * 100)) : 0;

        body.innerHTML = `<div class="st-grille">
            <section class="st-une st-large affiche" data-bloc="totaux" aria-label="Totaux">
                <div class="decor" aria-hidden="true"></div>
                <div class="st-cards">
                    ${cards.map(([c, v, l, p]) => MH.html`<div class="st-card ${v === 0 ? '' : c}"><div class="v ${MH.classeChiffre(v)}">${MH.nombre(v)}</div><div class="l">${l}</div>${p ? MH.html`<div class="p">${p}</div>` : ''}</div>`).join('')}
                </div>
                ${semaine(stats.heatmap || {})}
            </section>
            <div class="st-panel st-large" data-bloc="calendrier">
                <h2>Activité sur l'année <span class="st-compte">${joursLus(stats.heatmap || {})}</span></h2>
                <div class="hm-cadre">${heatmap(stats.heatmap || {})}${joursDeSemaine(parJour(stats.heatmap || {}))}</div>
                <div class="hm-legend" aria-hidden="true">Moins <i data-niveau="0"></i><i data-niveau="1"></i><i data-niveau="2"></i><i data-niveau="3"></i><i data-niveau="4"></i> Plus</div>
            </div>
            <div class="st-large" id="stGenres" data-bloc="genres"></div>
            <section class="st-panel" data-bloc="objectifs">
                <h2>Objectifs</h2>
                <div class="so-grille">
                    ${objectifFixe({ id: 'goal', titre: 'Objectif de la semaine', pct, champ: 'Chapitres par semaine', valeur: goal, max: 500, exemple: 10,
        etat: goal > 0 ? `${readThisWeek} / ${goal} chapitre(s)${pct >= 100 ? ' — objectif atteint' : ''}` : 'Aucun objectif pour l’instant.',
        rythme: suggestion })}
                    ${objectifFixe({ id: 'year', titre: `Défi de lecture ${curYear}`, pct: yPct, champ: `Chapitres en ${curYear}`, valeur: yGoal, max: 100000, exemple: 365,
        etat: yGoal > 0 ? `${readThisYear} / ${yGoal} chapitre(s) cette année${yPct >= 100 ? ' — défi relevé' : ''}` : 'Combien de chapitres veux-tu lire cette année ?' })}
                </div>
                <div id="stObjectifs"></div>
            </section>
            <div class="st-panel" id="stPeriode" data-bloc="periodes"></div>
            <div class="st-large" data-bloc="retro">${retrospectivePanel(stats, favs, lus, prog)}</div>
            <div class="st-panel" id="stVitesse" data-bloc="vitesse" hidden></div>
            <div class="st-panel" id="stTemps" data-bloc="temps" hidden></div>
            <div data-bloc="statuts">${statusPanel(favs)}</div>
            <div data-bloc="succes">${succesPanel(stats, favs)}</div>
            <!-- Audit AMEL-57 : rempli après coup, en arrière-plan. La page ne
                 doit pas attendre une requête de plus pour s'afficher. -->
            <div id="stDistrib" data-bloc="sources"></div>
            <div class="st-panel st-large" data-bloc="recent">
                <div class="st-titre"><h2>Activité récente</h2><a class="btn btn-ghost btn-sm" href="historique.html">Tout l’historique</a></div>
                <div id="stAct"></div>
            </div>
            <div class="st-panel st-large st-export">
                <div><h2>Emporter mes statistiques</h2>
                    <p class="st-export-aide">CSV : une ligne par série, pour un tableur. JSON : les totaux et le détail jour par jour.</p></div>
                ${window.Capacitor ? '' : '<button type="button" class="btn btn-secondary btn-sm" id="stImprimer">Imprimer</button>'}
                <button type="button" class="btn btn-secondary btn-sm" data-export="csv">CSV</button>
                <button type="button" class="btn btn-secondary btn-sm" data-export="json">JSON</button>
            </div></div>`;
        document.getElementById('stImprimer')?.addEventListener('click', () => window.print());
        body.querySelectorAll('[data-export]').forEach(b => b.addEventListener('click', () => {
            window.MHExports.exporterStats(b.dataset.export, { stats, favoris: favs, lus });
            MH.toast?.('Statistiques enregistrées');
        }));
        renderActivity(document.getElementById('stAct'), events);
        poserDecor(body.querySelector('.st-une'), lus, prog, false);
        poserDecor(document.getElementById('retroPanel'), lus, prog, true);
        window.MHStatsGenres.monter(document.getElementById('stGenres'), lus, vignette);
        document.getElementById('stPhrase').textContent = phraseDuRythme(parJour(stats.heatmap || {}));

        // « Modifier » ouvre le champ sous l'objectif ; Entrée enregistre.
        body.querySelectorAll('[data-regler]').forEach((b) => b.addEventListener('click', () => {
            const f = document.getElementById(b.dataset.regler);
            f.hidden = !f.hidden;
            b.setAttribute('aria-expanded', String(!f.hidden));
            if (!f.hidden) f.querySelector('input').focus();
        }));
        // Objectif de lecture : sauvegarde + re-rendu
        document.getElementById('goalForm')?.addEventListener('submit', (e) => {
            e.preventDefault();
            const v = Math.max(0, parseInt(document.getElementById('goalInput').value, 10) || 0);
            MH.definirObjectifHebdo(v);
            MH.toast?.(v ? `Objectif fixé : ${v} chapitre(s)/semaine` : 'Objectif retiré');
            render(body, stats, events, favs, lus, prog);
        });
        document.getElementById('yearForm')?.addEventListener('submit', (e) => {
            e.preventDefault();
            const v = Math.max(0, parseInt(document.getElementById('yearInput').value, 10) || 0);
            window.UserData?.setGoal?.({ yearly: v });
            MH.toast?.(v ? `Défi ${new Date().getFullYear()} : ${v} chapitre(s)` : 'Défi retiré');
            render(body, stats, events, favs, lus, prog);
        });

        // Audit AMEL-60 : un clic pose l'objectif suggéré. Il reste modifiable
        // à la main juste à côté — proposer n'est pas imposer.
        document.getElementById('goalSuggest')?.addEventListener('click', (e) => {
            const v = parseInt(e.currentTarget.dataset.v, 10);
            MH.definirObjectifHebdo(v);
            MH.toast?.(`Objectif fixé sur ton rythme : ${v} chapitre(s)/semaine`);
            render(body, stats, events, favs, lus, prog);
        });

        // Audit AMEL-58 : copie dans le presse-papiers, pas de publication.
        // `navigator.clipboard` échoue hors contexte sécurisé — on le dit au
        // lieu de laisser croire que ça a marché.
        document.getElementById('retroShare')?.addEventListener('click', async (e) => {
            const texte = e.currentTarget.dataset.texte;
            try {
                await navigator.clipboard.writeText(texte);
                MH.toast?.('Rétrospective copiée — colle-la où tu veux');
            } catch (err) {
                MH.alert?.(texte, { title: 'Ta rétrospective (copie manuelle)' });
            }
        });

        window.MHStatsBlocs.appliquer();
        window.MHStatsPeriode.monter(document.getElementById('stPeriode'));
        window.MHStatsObjectifs?.monter(document.getElementById('stObjectifs'));
        window.MHStatsVitesse?.monter(document.getElementById('stVitesse'), vignette);   // STA-06
        window.MHStatsTemps?.monter(document.getElementById('stTemps'), vignette);   // STA-03
        chargerRepartition();
        resoudreTitresRetro(prog);
        completerRetroHeures();
        document.getElementById('retroImage')?.addEventListener('click', enregistrerRetroImage);
    }

    // L'objectif de la semaine et le défi de l'année : l'avancée se lit, le
    // champ ne se montre que si on veut le changer.
    function objectifFixe(/** @type {any} */ { id, titre, etat, pct, champ, valeur, max, exemple, rythme }) {
        return MH.html`<div class="so-fixe">
            ${anneau(id, valeur ? pct : null)}
            <div class="so-ligne"><h3>${titre}</h3>
                <button type="button" class="btn btn-ghost btn-sm" data-regler="${id}Form" aria-expanded="false" aria-controls="${id}Form" aria-label="${(valeur ? 'Modifier : ' : 'Fixer : ') + titre}">${valeur ? 'Modifier' : 'Fixer'}</button></div>
            <p class="so-etat" id="${id}Label">${etat}</p>
            ${rythme ? MH.html`<p class="so-aide">Ton rythme : ${rythme.mediane} chapitre(s)/semaine sur les ${rythme.semaines} dernières semaines.
                ${valeur === rythme.propose ? 'Ton objectif y correspond.' : MH.html`<button type="button" class="so-lien" id="goalSuggest" data-v="${rythme.propose}">Viser ${rythme.propose}/semaine</button>`}</p>` : ''}
            <form class="so-regler" id="${id}Form" hidden>
                <label>${champ}<input type="number" id="${id}Input" class="champ" min="0" max="${max}" value="${valeur || ''}" placeholder="${'ex. ' + exemple}" inputmode="numeric"></label>
                <button class="btn btn-primary btn-sm">Enregistrer</button>
            </form></div>`;
    }

    // L'avancée fait le tour : on la lit sans lire les chiffres. Vide tant
    // que rien n'est fixé, cochée quand c'est atteint.
    function anneau(id, pct) {
        return MH.html`<span class="so-anneau${pct >= 100 ? ' so-plein' : ''}" aria-hidden="true"><svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="17"/>${pct ? MH.html`<circle id="${id}Fill" class="so-fait" cx="20" cy="20" r="17" pathLength="100" stroke-dasharray="${pct} 100"/>` : ''}</svg><b>${pct == null ? MH.brut(MH.icon('target', 26)) : pct >= 100 ? MH.brut(MH.icon('check', 28)) : `${pct} %`}</b></span>`;
    }

    // ── L'affiche (UXD-88) ──────────────────────────────────
    /** @type {any} */
    let vignette = () => '';
    /** La couverture d'une série, si on la connaît ; le papier seiga sinon. */
    function vignettes(favs, prog) {
        const c = {};
        Object.entries(prog || {}).forEach(([id, p]) => { if (p?.cover) c[id] = [p.coverThumb || p.cover, p.cover]; });
        (favs || []).forEach((f) => { if (f.cover) c[f.mangaId] = [f.coverThumb || f.cover, f.cover]; });
        const image = (id) => (c[id] ? MH.html`<img src="${MH.brut(MH.cover(c[id][0], c[id][1]))}" alt="" loading="lazy" decoding="async" data-repli="cacher">` : '');
        const f = (id) => MH.html`<i class="st-vig rep-couv" aria-hidden="true">${image(id)}</i>`;
        f.image = image;
        return f;
    }
    /**
     * En fond, une couverture : la dernière série ouverte pour l'affiche du
     * haut, la plus lue de l'année pour la rétrospective. L'une à défaut de l'autre.
     */
    function poserDecor(bloc, lus, prog, bilan) {
        const n = parAnnee(lus, new Date().getFullYear());
        const lues = Object.keys(n).sort((a, b) => n[b] - n[a]);
        const ouvertes = Object.entries(prog || {}).sort((a, b) => String(b[1]?.updatedAt || '').localeCompare(String(a[1]?.updatedAt || ''))).map(([id]) => id);
        const ids = bilan ? lues.concat(ouvertes) : ouvertes.concat(lues);
        const image = ids.map((id) => vignette.image(id)).find(Boolean);
        const decor = bloc?.querySelector('.decor');
        if (!decor || !image) return;
        decor.innerHTML = image.toString().replace('loading="lazy"', '');   // la teinte attend l'image
        window.MHCouleur?.teinter(bloc, decor.firstChild);
    }
    const cleJour = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    function joursLus(map) {
        const n = Object.values(map).filter((v) => v > 0).length;
        return n ? `${n} jour${n > 1 ? 's' : ''} de lecture` : '';
    }
    /** Les chapitres de l'année par jour de la semaine, lundi d'abord. */
    function parJour(map) {
        const n = Array(7).fill(0);
        let jours = 0;
        const debut = new Date(); debut.setDate(debut.getDate() - 364);
        Object.entries(map).forEach(([k, v]) => {
            const d = new Date(k + 'T12:00:00');
            if (!v || d < debut) return;
            n[(d.getDay() + 6) % 7] += v; jours++;
        });
        return { n, jours };
    }
    const nomDuJour = (i) => MH.date(new Date(2026, 5, 1 + i, 12), 'jourSeul');   // le 1er juin 2026 est un lundi
    /** Ce que les cases disent quand on les regarde de loin : quel jour, combien. */
    function phraseDuRythme({ n, jours }) {
        if (jours < 14) return 'Ton activité de lecture sur Inko.';   // trop peu pour parler d'habitude
        const moyenne = Math.max(1, Math.round(somme(n) / jours));
        return `Tu lis surtout le ${nomDuJour(n.indexOf(Math.max(...n)))}, ${moyenne} chapitre${moyenne > 1 ? 's' : ''} par jour de lecture.`;
    }
    /** Le total de chaque rangée de la carte, dans son prolongement. */
    function joursDeSemaine({ n, jours }) {
        if (!jours) return '';
        const max = Math.max(...n);
        return MH.html`<ul class="hm-jours" aria-label="Chapitres lus par jour de la semaine">${n.map((v, i) => MH.html`<li${MH.brut(v === max ? ' class="hm-fort"' : '')} style="--part:${(v / max).toFixed(3)}"><span data-no-i18n>${nomDuJour(i).slice(0, 3)}</span><i aria-hidden="true"></i><b>${MH.nombre(v)}</b></li>`)}</ul>`;
    }
    /** Les sept derniers jours, aujourd'hui à droite et en couleur. */
    function semaine(map) {
        const jours = Array.from({ length: 7 }, (_, i) => {
            const d = new Date(); d.setDate(d.getDate() - 6 + i);
            return { nom: MH.date(d, 'jourSeul'), n: map[cleJour(d)] || 0 };
        });
        const max = Math.max(1, ...jours.map((j) => j.n)), total = somme(jours.map((j) => j.n));
        return MH.html`<div class="st-sem"><h2>Sept derniers jours <span class="st-compte">${MH.nombre(total)} chapitre${total > 1 ? 's' : ''}</span></h2>
            <div class="st-sem-barres" role="img" aria-label="${jours.map((j) => `${j.nom} : ${j.n}`).join(', ')}">${jours.map((j) => MH.html`<span style="--part:${(j.n / max).toFixed(3)}"><b>${j.n || ''}</b><i></i><small data-no-i18n>${j.nom.slice(0, 3)}</small></span>`)}</div></div>`;
    }

    // Médiane hebdomadaire des 8 dernières semaines COMPLÈTES, calculée sur la
    // heatmap (déjà chargée, dans le bon fuseau). La semaine en cours est
    // exclue : à moitié écoulée, elle tirerait la médiane vers le bas.
    function suggererObjectif(heatmap) {
        const jour = 86400000;
        const auj = new Date(); auj.setHours(0, 0, 0, 0);
        const semaines = [];
        for (let s = 1; s <= 8; s++) {
            const fin = new Date(auj.getTime() - (s - 1) * 7 * jour);
            let n = 0, vue = false;
            for (let j = 1; j <= 7; j++) {
                const d = new Date(fin.getTime() - j * jour);
                const k = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
                if (heatmap[k] !== undefined) vue = true;
                n += heatmap[k] || 0;
            }
            // Une semaine antérieure à la première lecture n'est pas une
            // semaine à 0 : c'est une absence de donnée. La compter ferait
            // proposer 0 à quiconque vient de commencer.
            if (vue || n) semaines.push(n);
        }
        if (semaines.length < 3) return null;   // trop peu d'historique pour un rythme
        const tri = [...semaines].sort((a, b) => a - b);
        const m = tri.length % 2
            ? tri[(tri.length - 1) / 2]
            : Math.round((tri[tri.length / 2 - 1] + tri[tri.length / 2]) / 2);
        if (m < 1) return null;
        return { mediane: m, propose: Math.max(1, m), semaines: semaines.length };
    }

    // ── Répartition des lectures dans le temps (audit AMEL-57) ──
    // Les stats étaient des compteurs : « 1 042 chapitres », « 27 séries ».
    // Aucun ne dit COMMENT la lecture évolue — ni qu'on a basculé des scans
    // vers les romans, ni qu'une source a pris toute la place.
    //
    // Chargée après le rendu : la page ne doit pas attendre une requête de
    // plus pour s'afficher. Un échec laisse simplement le bloc absent.
    // L'ordre n'est pas 1..8, et c'est mesure. Les couleurs sont
    // attribuees par volume decroissant : avec trois sources on n'utilise
    // que les trois premieres. Simule sur les trois palettes (claire,
    // sombre, contraste) et les trois daltonismes, la distance minimale
    // entre les premieres couleurs passe de 66 a 91 a deux sources, et de
    // 6 a 13 a trois. Au-dela, l'ordre n'y peut plus rien : aucune
    // palette de huit teintes n'est discernable sous daltonisme, et c'est
    // le tableau ci-dessous qui porte alors l'information.
    //
    // On reordonne l'ATTRIBUTION, jamais les jetons : `--graph-3` sert
    // aussi a dire « en cours » plus bas, et le permuter changerait un
    // sens, pas une apparence.
    const PALETTE = [2, 6, 8, 4, 3, 5, 7, 1].map((n) => 'var(--graph-' + n + ')');
    async function chargerRepartition() {
        const hote = document.getElementById('stDistrib');
        if (!hote) return;
        // ── Trois sorties, et elles ne se ressemblent pas ──
        //
        // Ce bloc sortait en silence dans les deux cas : requete echouee et
        // absence de donnees laissaient la meme zone vide. On ne pouvait donc
        // pas savoir si la page etait cassee ou si on n'avait rien lu — c'est
        // la confusion que l'audit SRC-02 avait deja relevee pour la
        // recherche, ou « aucun resultat » et « la source est tombee » se
        // ressemblaient trait pour trait.
        let d;
        try {
            d = await API.me.distribution(12);
        } catch (e) {
            // Une erreur dit quoi faire : relancer, ici, suffit souvent.
            window.MH?.poserEtatErreur?.(hote, e, { onRetry: chargerRepartition });
            return;
        }
        if (!d || !d.total) {
            // Et une absence de donnees dit POURQUOI elle est vide, plutot
            // que de laisser croire a une panne.
            hote.innerHTML = '<div class="st-panel"><h2>Lectures par source</h2><div></div></div>';
            window.MH?.poserEtatVide?.(hote.querySelector('.st-panel > div'), {
                icone: 'chart',
                titre: 'Rien de lu sur les douze derniers mois', densite: 'compact',
                texte: 'La répartition par source apparaîtra dès le premier chapitre lu.',
                actions: [{ libelle: 'Ouvrir ma bibliothèque', href: 'bibliotheque.html' }],
            });
            return;
        }

        const sources = Object.keys(d.bySource)
            .sort((a, b) => somme(d.bySource[b]) - somme(d.bySource[a]));
        const couleur = {};
        sources.forEach((s, i) => { couleur[s] = PALETTE[i % PALETTE.length]; });
        const maxMois = Math.max(...d.months.map((_, i) => sources.reduce((n, s) => n + d.bySource[s][i], 0)), 1);

        // Format = manga ou roman. Déduit de la source, que le client sait
        // déjà classer — le dupliquer côté serveur créerait deux vérités.
        const parFormat = { Scans: 0, Romans: 0 };
        sources.forEach(s => {
            const cle = window.MH?.isNovelSource?.(s) ? 'Romans' : 'Scans';
            parFormat[cle] += somme(d.bySource[s]);
        });
        const totalFormat = parFormat.Scans + parFormat.Romans;

        const colonnes = d.months.map((m, i) => {
            const totalMois = sources.reduce((n, s) => n + d.bySource[s][i], 0);
            const segments = sources.filter(s => d.bySource[s][i]).map(s =>
                `<i style="--n:${d.bySource[s][i]};--teinte:${couleur[s]}"></i>`).join('');
            const detail = sources.filter(s => d.bySource[s][i])
                .map(s => `${nomSource(s)} : ${d.bySource[s][i]}`).join('\n');
            return MH.html`<span class="sd-mois" title="${((MH.date(m + '-01T12:00:00', 'moisCourt') || m) + '\n' + (detail || 'aucune lecture'))}">
                ${totalMois === maxMois ? MH.html`<b>${totalMois}</b>` : ''}<span class="sd-pile" style="--part:${(totalMois / maxMois).toFixed(3)}">${MH.brut(segments)}</span>
                <small data-no-i18n>${(MH.date(m + '-01T12:00:00', 'moisSeul') || '').slice(0, 1)}<span>${(MH.date(m + '-01T12:00:00', 'moisSeul') || '').slice(1)}</span></small></span>`;
        }).join('');

        const legende = sources.map(s => `<li><i style="--teinte:${couleur[s]}"></i>${MH.esc(nomSource(s))} <b>${MH.nombre(somme(d.bySource[s]))}</b></li>`).join('');

        hote.innerHTML = `<div class="st-panel">
            <h2>Lectures par source <span class="st-compte">${MH.nombre(d.total)} chapitre${d.total > 1 ? 's' : ''} en 12 mois</span></h2>
            <div class="sd-barres" aria-hidden="true">${colonnes}</div>
            <ul class="st-legende">${legende}</ul>
            ${parFormat.Romans && parFormat.Scans ? `<p class="st-note">Format : ${Math.round((parFormat.Scans / totalFormat) * 100)} % de scans, ${Math.round((parFormat.Romans / totalFormat) * 100)} % de romans</p>` : ''}
            <button type="button" class="st-chiffres-bouton" aria-expanded="false"
                aria-controls="st-repartition-chiffres">Voir les chiffres</button>
            ${tableauRepartition(d, sources, 'st-repartition-chiffres')}
        </div>`;
        brancherChiffres(hote);
    }
    const nomSource = (s) => (s === 'inconnue' ? 'Source inconnue' : MH.sourceName?.(s) || s);
    const somme = (a) => a.reduce((n, v) => n + v, 0);

    // ── Les chiffres derrière la couleur ────────────────────
    //
    // Mesuré : sur les trois palettes et les trois daltonismes, jusqu'à
    // SEPT paires de `--graph-*` se confondent (CIE76 < 20), dont
    // `--graph-1` et `--graph-5` à 2,2 en protanopie — identiques. On a
    // réordonné l'attribution (gain réel jusqu'à trois sources, nul
    // au-delà : huit teintes discernables n'existent pas), mais ça ne
    // suffit pas. Un lecteur daltonien doit pouvoir lire les VALEURS.
    //
    // Le tableau existait déjà, complet, en `a11y-invisible` — donc
    // réservé aux lecteurs d'écran. Le bouton le rend visible à tout le
    // monde sans le retirer de personne : pas de `<details>`, parce qu'un
    // `<details>` fermé sort son contenu de l'arbre d'accessibilité, et
    // les lecteurs d'écran perdraient ce qu'ils avaient déjà.
    function brancherChiffres(hote) {
        const bouton = hote.querySelector('.st-chiffres-bouton');
        const boite = bouton && hote.querySelector('.st-chiffres');
        if (!boite) return;
        bouton.addEventListener('click', () => {
            const ouvert = bouton.getAttribute('aria-expanded') === 'true';
            bouton.setAttribute('aria-expanded', String(!ouvert));
            boite.classList.toggle('a11y-invisible', ouvert);
            if (ouvert) boite.removeAttribute('tabindex');
            else boite.setAttribute('tabindex', '0');
            bouton.textContent = ouvert ? 'Voir les chiffres' : 'Masquer les chiffres';
        });
    }

    // Les colonnes ne portaient leurs valeurs que dans un `title` : à la voix,
    // douze <div> sans nom. Le même contenu, en vrai tableau, invisible à
    // l'écran et lu par les lecteurs d'écran (une ligne par mois).
    function tableauRepartition(d, sources, id) {
        // Le tableau se lit maintenant a l'ecran : « 2025-12 » etait une cle
        // technique acceptable tant qu'elle restait dans l'arbre, elle ne
        // l'est plus comme entete de ligne.
        const mois = (m) => MH.date(m + '-01T12:00:00', 'moisCourt') || m;
        const lignes = d.months.map((m, i) => `<tr><th scope="row">${MH.esc(mois(m))}</th>`
            + `<td>${sources.reduce((n, s) => n + d.bySource[s][i], 0)}</td>`
            + sources.map(s => `<td>${d.bySource[s][i]}</td>`).join('') + '</tr>').join('');
        // `role`/`aria-label` en dur, `tabindex` seulement quand c'est
        // ouvert : au clavier, une zone qui defile doit pouvoir prendre le
        // focus pour qu'on y defile — mais un point de tabulation hors
        // ecran enverrait le focus dans le vide tant que c'est replie.
        return `<div id="${id}" class="a11y-invisible st-chiffres" role="group"
            aria-label="Répartition par mois et par source, défilement horizontal"><table class="st-chiffres-table">
            <caption>Chapitres lus par mois et par source</caption>
            <thead><tr><th scope="col">Mois</th><th scope="col">Total</th>${sources.map(s => `<th scope="col">${MH.esc(nomSource(s))}</th>`).join('')}</tr></thead>
            <tbody>${lignes}</tbody></table></div>`;
    }

    // La carte de l'année : 365 cases dont la valeur n'était que dans un
    // `title`, qu'aucun lecteur d'écran ne lit sur un <i> vide. On la résume
    // en une phrase — ce qu'on voit d'un coup d'œil, dit d'une traite.
    function resumeHeatmap(map) {
        const jours = Object.keys(map).filter(k => map[k] > 0);
        if (!jours.length) return 'Activité sur l’année : aucun chapitre lu pour l’instant.';
        const total = jours.reduce((n, k) => n + map[k], 0);
        const meilleur = jours.reduce((a, k) => (map[k] > map[a] ? k : a), jours[0]);
        const date = MH.date(meilleur + 'T12:00:00', 'longue');
        return `Activité sur l’année : ${total} chapitre(s) lu(s) en ${jours.length} jour(s) de lecture. `
            + `Meilleur jour : ${date}, ${map[meilleur]} chapitre(s).`;
    }

    // ── Rétrospective annuelle (audit AMEL-58) ──────────────
    // Tout le matériau existait — heatmap, séries, sources, records — mais
    // éparpillé en panneaux séparés qu'il fallait recomposer soi-même. Une
    // rétrospective, c'est ce même matériau raconté d'une traite.
    //
    // Rien n'est envoyé nulle part : le partage copie un texte dans le
    // presse-papiers. Publier une page depuis Inko exigerait un hébergement,
    // une URL publique et une décision sur ce qui devient visible — trois
    // choses que l'utilisateur n'a pas demandées en cliquant « partager ».
    /** Combien de chapitres lus cette année-là, série par série. */
    function parAnnee(lus, annee) {
        const n = {};
        Object.entries(lus || {}).forEach(([id, chaps]) => {
            const k = chaps.filter((c) => new Date(c.readAt).getFullYear() === annee).length;
            if (k) n[id] = k;
        });
        return n;
    }
    function retrospectivePanel(stats, favs, lus, prog) {
        const annee = new Date().getFullYear();
        const hm = stats.heatmap || {};
        const jours = Object.keys(hm).filter(k => k.startsWith(String(annee)));
        if (jours.length < 5) return '';   // une rétrospective de trois jours n'a rien à raconter

        const chapitres = jours.reduce((n, k) => n + hm[k], 0);
        const meilleur = jours.reduce((a, k) => (hm[k] > hm[a] ? k : a), jours[0]);
        const parMois = {};
        jours.forEach(k => { parMois[k.slice(0, 7)] = (parMois[k.slice(0, 7)] || 0) + hm[k]; });
        const moisFort = Object.keys(parMois).reduce((a, k) => (parMois[k] > parMois[a] ? k : a));
        const nomMois = MH.date(moisFort + '-01T12:00:00', 'moisPlein');   // suit la langue (I18N-03)

        // Séries les plus lues cette année. Comptées sur read_chapters et non
        // sur les événements : ces derniers sont plafonnés à 120, ce qui ne
        // remontait qu'UNE série là où il y en avait plusieurs.
        const parSerie = parAnnee(lus, annee);
        // Une série lue sans être suivie n'a pas de titre en base : on n'a que
        // son identifiant. Un slug se rend lisible tout de suite ; un
        // identifiant opaque (ULID, UUID) demande d'interroger la source, ce
        // qu'on ne fait qu'APRÈS le rendu et seulement pour les 3 du podium.
        const titreDe = (id) => (favs || []).find(f => f.mangaId === id)?.title || embellirId(id);
        const top = Object.entries(parSerie).sort((a, b) => b[1] - a[1]).slice(0, 3);

        const lignes = [
            ['Chapitres lus', MH.nombre(chapitres)],
            ['Jours de lecture', MH.nombre(jours.length) + ` sur ${jourDeLAnnee()}`],
            ['Meilleure journée', `${dateLisible(meilleur)} · ${hm[meilleur]} chapitre${hm[meilleur] > 1 ? 's' : ''}`],
            ['Mois le plus dense', `${nomMois} · ${MH.nombre(parMois[moisFort])} chapitre${parMois[moisFort] > 1 ? 's' : ''}`],
            ['Plus longue série', `${stats.streak?.longest || 0} jours d’affilée`],
        ];
        // FEA-23 : la même matière, gardée pour l'image (titres résolus au clic).
        derniereRetro = {
            annee, chapitres, heatmap: hm,
            cases: [lignes[1], lignes[4], lignes[2], lignes[3]],
            top: top.map(([id, n]) => ({ id, n, titre: titreDe(id) })),
        };
        const texte = [
            `Ma rétrospective Inko ${annee}`,
            `${MH.nombre(chapitres)} chapitre${chapitres > 1 ? 's lus' : ' lu'} en ${jours.length} jour${jours.length > 1 ? 's' : ''} de lecture`,
            `Meilleure journée : ${hm[meilleur]} chapitre${hm[meilleur] > 1 ? 's' : ''} · mois le plus dense : ${nomMois}`,
            `Plus longue série : ${stats.streak?.longest || 0} jours d’affilée`,
            top.length ? 'Top séries : ' + top.map(([id, n]) => `${titreDe(id)} (${n})`).join(', ') : '',
        ].filter(Boolean).join('\n');

        // À l'écran, le chiffre d'abord, sa précision dessous.
        const pluriel = (n, mot) => `${MH.nombre(n)} ${mot}${n > 1 ? 's' : ''}`;
        const faits = [
            ['Chapitres lus', MH.nombre(chapitres)],
            ['Jours de lecture', MH.nombre(jours.length), `sur ${jourDeLAnnee()}`],
            ['Meilleure journée', pluriel(hm[meilleur], 'chapitre'), dateLisible(meilleur)],
            ['Mois le plus dense', pluriel(parMois[moisFort], 'chapitre'), nomMois],
            ['Plus longue série', pluriel(stats.streak?.longest || 0, 'jour'), 'd’affilée'],
        ];
        const source = (id) => (favs || []).find((f) => f.mangaId === id)?.source || (prog || {})[id]?.source || '';
        return `<div class="sr-bloc affiche" id="retroPanel"><div class="decor" aria-hidden="true"></div>
            <div class="sr-faits"><h2>Rétrospective ${annee}</h2>
            <dl class="sr-cases">${faits.map(([l, v, p]) => MH.html`<div><dt>${l}</dt><dd>${v}${p ? MH.html` <small>${p}</small>` : ''}</dd></div>`).join('')}</dl>
            <div class="sr-actions"><button class="btn btn-ghost btn-sm" id="retroShare" data-texte="${MH.esc(texte)}">Copier ma rétrospective</button>
            <button class="btn btn-ghost btn-sm" id="retroImage" title="Une image 1080 × 1350, enregistrée sur cet appareil">Enregistrer en image</button></div></div>
            ${top.length ? MH.html`<div class="sr-top"><h3>Tes séries de l’année</h3><ol>${top.map(([id, n], i) => MH.html`<li data-retroid="${id}" data-n="${n}"><a href="serie.html?id=${encodeURIComponent(id)}&source=${encodeURIComponent(source(id))}">
                <span class="sr-couv">${vignette(id)}<b class="sr-rang">${i + 1}</b></span><span class="retro-titre">${titreDe(id)}</span></a> <small>${pluriel(n, 'chapitre')}</small></li>`)}</ol></div>` : ''}
        </div>`;
    }
    // Un slug d'URL se lit presque : « fullmetal-alchemist-perfect-edition »
    // devient « Fullmetal Alchemist Perfect Edition ». Un identifiant opaque
    // (que des chiffres et des majuscules, aucun tiret) est laissé tel quel :
    // le maquiller le rendrait faux sans le rendre lisible.
    function embellirId(id) {
        const s = String(id || '');
        if (!/[a-z]/.test(s) || !s.includes('-') || /^[0-9a-f-]{32,}$/i.test(s)) return s;
        return s.split('-').map(m => m.charAt(0).toUpperCase() + m.slice(1)).join(' ');
    }

    // Résout les vrais titres du podium APRÈS le rendu : trois requêtes au
    // plus, jamais bloquantes, et la page reste juste si elles échouent.
    async function resoudreTitresRetro(prog) {
        for (const li of document.querySelectorAll('[data-retroid]')) {
            const id = li.dataset.retroid;
            const el = li.querySelector('.retro-titre');
            if (!el || el.textContent !== id) continue;   // déjà lisible
            const src = (prog || {})[id]?.source;
            if (!src) continue;
            try {
                const m = await API.mangas.get(id, src);
                if (m?.title) el.textContent = m.title;
            } catch (e) { /* titre indisponible : l'identifiant reste affiché */ }
        }
        majTextePartage();
    }

    // Le texte de partage est construit AVANT la résolution des titres : sans
    // cette reprise, on copierait un identifiant brut là où l'écran affiche le
    // vrai titre. Une œuvre lue sans favori ni progression n'a aucune source
    // connue localement — son identifiant reste, faute de quoi l'interroger.
    function majTextePartage() {
        const btn = document.getElementById('retroShare');
        if (!btn) return;
        const noms = [...document.querySelectorAll('[data-retroid]')].map(li => {
            const t = li.querySelector('.retro-titre')?.textContent || li.dataset.retroid;
            const n = li.dataset.n;
            return n ? `${t} (${n})` : t;
        });
        if (!noms.length) return;
        btn.dataset.texte = btn.dataset.texte.replace(/Top séries : .*$/, 'Top séries : ' + noms.join(', '));
    }

    // ── FEA-23 : les heures de lecture, et l'image ──
    // Le temps de lecture est MESURÉ dans les lecteurs (reading_time). On ne
    // l'affiche que s'il existe : une estimation n'a pas sa place dans un
    // bilan qu'on partage. S'il existe, il prend dans l'image la place de la
    // plus longue série — les heures, c'est ce que l'année a coûté.
    let derniereRetro = null;
    async function completerRetroHeures() {
        const grille = document.querySelector('#retroPanel .sr-cases');
        if (!grille || !derniereRetro || !API.me.tempsLecture || !MH.retroImage) return;
        let r;
        try { r = await API.me.tempsLecture(365); } catch (e) { return; }
        const sec = MH.retroImage.secondesAnnee(r?.parJour, derniereRetro.annee);
        if (!r?.mesure || !sec) return;
        const duree = MH.retroImage.libelleDuree(sec);
        const carte = document.createElement('div');
        carte.title = 'Mesuré dans les lecteurs, quand l’onglet est visible.';
        carte.innerHTML = `<dt>Heures de lecture</dt><dd>${MH.esc(duree)}</dd>`;
        grille.appendChild(carte);
        derniereRetro.cases[1] = ['Heures de lecture', duree];
        const btn = document.getElementById('retroShare');
        if (btn && !/Temps de lecture/.test(btn.dataset.texte)) {
            btn.dataset.texte = btn.dataset.texte.replace(/\n(Plus longue série[^\n]*)/, `\n$1\nTemps de lecture : ${duree}`);
        }
    }
    async function enregistrerRetroImage(e) {
        if (!derniereRetro || !MH.retroImage) return;
        const btn = e.currentTarget;
        // Les titres résolus après le rendu (resoudreTitresRetro) sont à l'écran.
        const top = derniereRetro.top.map(s => ({
            ...s,
            titre: document.querySelector(`[data-retroid="${CSS.escape(s.id)}"] .retro-titre`)?.textContent || s.titre,
        }));
        btn.disabled = true;
        try {
            await MH.retroImage.enregistrer({ ...derniereRetro, top });
            MH.toast?.(`Image enregistrée : inko-retrospective-${derniereRetro.annee}.png`);
        } catch (err) {
            MH.toast?.('L’image n’a pas pu être créée sur cet appareil', 4000);
        } finally { btn.disabled = false; }
    }

    // « 2026-08-06 » ne se lit pas dans une retrospective : on ecrit la date.
    const dateLisible = (k) => MH.date(k + 'T12:00:00', 'longue');
    function jourDeLAnnee() {
        const n = new Date();
        return Math.ceil((n - new Date(n.getFullYear(), 0, 0)) / 86400000);
    }

    // Les succès à portée ; la liste complète est sur le profil (UXD-55).
    function succesPanel(stats, favs) {
        const tous = window.MHSucces.liste(stats, favs), eus = tous.filter((b) => b.ok).length;
        return MH.html`<div class="st-panel">
            <div class="st-titre"><h2>Succès <span class="st-compte">${eus} sur ${tous.length}</span></h2><a class="btn btn-ghost btn-sm" href="profil.html#tab-badges">Tous les succès</a></div>
            ${eus === tous.length ? MH.html`<p class="st-note">Tu les as tous débloqués.</p>` : MH.html`<ul class="st-succes">${window.MHSucces.prochains(tous).map((b) => MH.html`<li>
                <span class="so-anneau" aria-hidden="true"><svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="17"/>${b.val ? MH.html`<circle class="so-fait" cx="20" cy="20" r="17" pathLength="100" stroke-dasharray="${Math.round((b.val / b.but) * 100)} 100"/>` : ''}</svg><b>${MH.brut(MH.icon(b.ico, 26))}</b></span>
                <strong>${b.name}</strong><span>${MH.nombre(b.val)} / ${MH.nombre(b.but)}</span>
                <small>Encore ${MH.nombre(b.but - b.val)} ${b.unite.replace('(s)', b.but - b.val > 1 ? 's' : '')}</small></li>`)}</ul>`}
        </div>`;
    }

    // Répartition de la bibliothèque par statut (barre empilée)
    const ST_LABELS = {
        reading: ['En cours', 'var(--graph-3)'], completed: ['Terminé', 'var(--graph-2)'],
        planned: ['À lire', 'var(--graph-4)'], paused: ['En pause', 'var(--graph-5)'], dropped: ['Abandonné', 'var(--graph-6)'],
    };
    function statusPanel(favs) {
        favs = favs || [];
        const counts = {};
        favs.forEach(f => { if (f.status) counts[f.status] = (counts[f.status] || 0) + 1; });
        const keys = Object.keys(ST_LABELS).filter(k => counts[k]);
        if (!keys.length) return '';
        const total = keys.reduce((n, k) => n + counts[k], 0);
        return MH.html`<div class="st-panel">
            <h2>Ma bibliothèque par statut <span class="st-compte">${MH.nombre(total)} série${total > 1 ? 's' : ''}</span></h2>
            <div class="st-part" aria-hidden="true">${keys.map((k) => MH.html`<i title="${ST_LABELS[k][0]} : ${counts[k]}" style="--n:${counts[k]};--teinte:${ST_LABELS[k][1]}"></i>`)}</div>
            <ul class="st-legende">${keys.map((k) => MH.html`<li><i style="--teinte:${ST_LABELS[k][1]}"></i>${ST_LABELS[k][0]} <b>${counts[k]}</b></li>`)}</ul>
        </div>`;
    }

    function heatmap(map) {
        // 53 semaines, en finissant aujourd'hui
        const today = new Date();
        const start = new Date(today);
        start.setDate(start.getDate() - 364);
        // recule au lundi
        start.setDate(start.getDate() - (start.getDay() + 6) % 7);
        const cells = [];
        const d = new Date(start), mois = [];
        const max = Math.max(1, ...Object.values(map));
        // Clé en date LOCALE (audit N55) : toISOString basculait la case en UTC —
        // avant 1h/2h du matin heure de Paris, la grille pointait sur la veille.
        while (d <= today) {
            const key = cleJour(d);
            const c = map[key] || 0;
            // Le nom du mois se pose sur la semaine où il commence.
            if (d.getDate() === 1) mois.push([Math.floor(cells.length / 7) + 1, MH.date(new Date(d), 'moisSeul')]);
            const lvl = c === 0 ? 0 : c >= max * 0.75 ? 4 : c >= max * 0.5 ? 3 : c >= max * 0.25 ? 2 : 1;
            cells.push(`<i class="${lvl ? 'l' + lvl : ''}" title="${key} : ${c} chapitre(s)"></i>`);
            d.setDate(d.getDate() + 1);
        }
        return `<div class="hm" role="img" aria-label="${MH.esc(resumeHeatmap(map))}">${cells.join('')}</div>
            <div class="hm-mois" aria-hidden="true">${mois.filter(([col]) => col < 52).map(([col, nom]) => `<span${col < 32 ? ' class="hm-passe"' : ''} style="--c:${col - 1}">${MH.esc(nom)}</span>`).join('')}</div>`;
    }

    function renderActivity(el, events) {
        if (!events || !events.length) {
            MH.poserEtatVide(el, {
                titre: 'Aucune activité récente', densite: 'compact',
                texte: 'Lis un chapitre pour commencer.',
            });
            return;
        }
        // Dix fois « Chapitre lu » de suite n'apprend rien : la série d'abord,
        // et une seule ligne pour des gestes identiques qui se suivent.
        const quoi = (e, n) => {
            const ch = e.metadata?.chapter;
            switch (e.type) {
                case 'read': return n > 1 ? `${n} chapitres lus` : ch != null ? `Chapitre ${ch} lu` : 'Chapitre lu';
                case 'favorite': return 'Ajouté aux favoris';
                case 'unfavorite': return 'Retiré des favoris';
                case 'rating': return 'Note attribuée';
                case 'comment': return 'Commentaire publié';
                case 'status_change': return ST_LABELS[e.metadata?.status] ? `Passé en « ${ST_LABELS[e.metadata.status][0]} »` : 'Statut modifié';
                default: return e.type;
            }
        };
        const lignes = [];
        for (const e of events) {
            const d = lignes[lignes.length - 1];
            if (d && d.e.type === e.type && d.e.mangaId === e.mangaId) d.n++;
            else if (lignes.length === 8) break;
            else lignes.push({ e, n: 1 });
        }
        const lien = (e) => `serie.html?id=${encodeURIComponent(e.mangaId)}&source=${encodeURIComponent(e.source || '')}`;
        el.innerHTML = String(MH.html`<ul class="st-act">${lignes.map(({ e, n }) => MH.html`<li>${vignette(e.mangaId)}
                ${e.title && e.mangaId ? MH.html`<a href="${lien(e)}">${e.title}</a>` : MH.html`<b>${embellirId(e.mangaId) || 'Série retirée'}</b>`}
                <span>${quoi(e, n)}</span><time datetime="${e.at}">${rel(e.at)}</time></li>`)}</ul>`);
    }

    function rel(dateStr) {
        const d = new Date(dateStr), now = new Date();
        const s = Math.floor((now - d) / 1000);
        if (s < 60) return 'à l\'instant';
        if (s < 3600) return Math.floor(s / 60) + ' min';
        if (s < 86400) return Math.floor(s / 3600) + ' h';
        if (s < 2592000) return Math.floor(s / 86400) + ' j';
        return MH.date(d, 'courte');
    }
})();
