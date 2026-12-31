// calendrier.js — les sorties de tes séries, jour par jour (DEC-01)
// ------------------------------------------------------------
// Ce qui est paru est su : la dernière sortie de chaque série suivie. Ce qui
// vient est estimé : dernière sortie + rythme mesuré, et seulement quand ce
// rythme est régulier. L'écran ne mélange jamais les deux : une couverture
// pleine est sortie, une couverture en pointillé est attendue.
(function () {
    'use strict';
    const MH = window.MH;
    const JOUR = 864e5, HORIZON = 92;
    const DATABLES = new Set(['hebdo', 'mensuel']);
    const minuit = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
    /** Un jour de calendrier, pas 24 heures : l'heure d'été ne décale rien. */
    const plus = (d, n) => { const x = minuit(d); x.setDate(x.getDate() + n); return x; };
    const cle = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const lundi = (d) => plus(d, -((minuit(d).getDay() + 6) % 7));

    /**
     * Les sorties connues et attendues, rangées par jour. Pure, testée.
     * @returns {Map<string, Array<{ f: any, type: 'sorti'|'attendu'|'estime', chapitre: number|null }>>}
     */
    function evenements(favoris, maintenant = new Date()) {
        const m = new Map(), auj = minuit(maintenant), fin = plus(auj, HORIZON);
        const poser = (d, e) => { const k = cle(d); if (!m.has(k)) m.set(k, []); m.get(k).push(e); };
        for (const f of favoris || []) {
            const t = new Date(f.latestAt || NaN);
            if (Number.isNaN(t.getTime())) continue;
            const dernier = f.lastChapter != null && Number.isFinite(Number(f.lastChapter)) ? Number(f.lastChapter) : null;
            poser(t, { f, type: 'sorti', chapitre: dernier });
            if (!DATABLES.has(f.rythme) || !(f.rythmeJours >= 1) || ['completed', 'dropped'].includes(f.status)) continue;
            const prochaine = plus(t, Math.round(f.rythmeJours));
            // Plus d'un rythme entier de retard : la série est sans doute en pause.
            if ((auj - prochaine) / JOUR > f.rythmeJours) continue;
            for (let n = 1, d = prochaine; d <= fin; d = plus(t, Math.round(f.rythmeJours * ++n))) {
                if (d < auj && n > 1) continue;
                poser(d, { f, type: d < auj ? 'attendu' : 'estime', chapitre: n === 1 && dernier !== null ? Math.floor(dernier) + 1 : null });
            }
        }
        const rang = { sorti: 0, attendu: 1, estime: 2 };
        for (const l of m.values()) l.sort((a, b) => rang[a.type] - rang[b.type] || String(a.f.title).localeCompare(String(b.f.title), 'fr'));
        return m;
    }

    /** Les jours affichés : la semaine de `d`, ou les semaines entières de son mois. */
    function jours(d, vue) {
        const de = vue === 'mois' ? lundi(new Date(d.getFullYear(), d.getMonth(), 1)) : lundi(d);
        const fin = vue === 'mois' ? plus(lundi(new Date(d.getFullYear(), d.getMonth() + 1, 0)), 6) : plus(de, 6);
        const l = [];
        for (let x = de; x <= fin; x = plus(x, 1)) l.push(x);
        return l;
    }

    const icsTexte = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
    /** Plie une ligne à 75 octets (RFC 5545 §3.1), sans couper un caractère. */
    function plier(ligne) {
        const o = new TextEncoder(), r = [];
        let cours = '', n = 0;
        for (const c of ligne) {
            const t = o.encode(c).length;
            if (n + t > 74) { r.push(cours); cours = ' '; n = 1; }
            cours += c; n += t;
        }
        return [...r, cours].join('\r\n');
    }
    /** Les sorties à venir, au format que lisent tous les agendas. Pure, testée. */
    function ics(evts, maintenant = new Date(), base = '') {
        const brut = (d) => cle(d).replace(/-/g, ''), auj = cle(maintenant), l = [];
        for (const [k, es] of [...evts].sort()) {
            if (k < auj) continue;
            const [a, mo, j] = k.split('-').map(Number), d = new Date(a, mo - 1, j);
            for (const { f, chapitre } of es.filter((e) => e.type === 'estime')) {
                l.push('BEGIN:VEVENT', `UID:inko-${icsTexte(f.source || 'source')}-${icsTexte(f.mangaId)}-${brut(d)}`, `DTSTAMP:${maintenant.toISOString().replace(/[-:]|\.\d{3}/g, '')}`,
                    `DTSTART;VALUE=DATE:${brut(d)}`, `DTEND;VALUE=DATE:${brut(plus(d, 1))}`,
                    `SUMMARY:${icsTexte(`${f.title || f.mangaId}${chapitre ? `, chap. ${chapitre}` : ''} : sortie probable`)}`,
                    ...(base ? [`URL:${base}${lien(f)}`] : []), 'TRANSP:TRANSPARENT', 'END:VEVENT');
            }
        }
        return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Inko//Sorties//FR', 'CALSCALE:GREGORIAN', ...l, 'END:VCALENDAR', ''].map(plier).join('\r\n');
    }

    const lien = (f) => `serie.html?id=${encodeURIComponent(f.mangaId)}&source=${encodeURIComponent(f.source || '')}`;
    window.MHCalendrier = { evenements, jours, ics, cle };
    if (!document.getElementById('calGrille')) return;

    const $ = (id) => document.getElementById(id);
    const etroit = matchMedia('(max-width: 820px)');
    let favoris = [], evts = new Map(), vue = window.Storage?.getPref('calVue') || (etroit.matches ? 'semaine' : 'mois');
    let repere = minuit(new Date()), choisi = cle(new Date());
    const nomJour = (d) => new Intl.DateTimeFormat(MH.locale(), { weekday: 'long', day: 'numeric', month: 'long' }).format(d);
    const repli = (f) => MH.placeholderCover(f.mangaId);
    const image = (f, cl) => MH.html`<img class="${cl}" src="${MH.brut(MH.cover(f.cover, repli(f)))}" alt="" loading="lazy" data-repli="${repli(f)}">`;
    const titreDe = (f) => f.perso?.title || f.title || f.mangaId;

    function ligne({ f, type, chapitre }, d) {
        const u = MH.unitLabel(f.source, { short: true });
        const dit = type === 'sorti' ? 'Sorti' : type === 'attendu' ? 'En retard' : d.getTime() === minuit(new Date()).getTime() ? 'Attendu aujourd’hui' : 'Estimé';
        return MH.html`<li><a class="cal-ligne" data-type="${type}" href="${lien(f)}"><span class="cal-couv">${image(f, '')}</span>
            <span class="cal-texte"><b>${titreDe(f)}</b><span>${chapitre !== null ? MH.html`<span>${`${u} ${chapitre}`}</span> · ` : ''}<span class="cal-etat">${dit}</span></span></span></a></li>`;
    }
    function periode() {
        const l = jours(repere, vue);
        if (vue === 'mois') return new Intl.DateTimeFormat(MH.locale(), { month: 'long', year: 'numeric' }).format(repere);
        const f = new Intl.DateTimeFormat(MH.locale(), { day: 'numeric', month: 'long', year: 'numeric' });
        return typeof f.formatRange === 'function' ? f.formatRange(l[0], l[6]) : `${f.format(l[0])} – ${f.format(l[6])}`;
    }
    function peindre(foyer) {
        const l = jours(repere, vue), auj = cle(new Date()), page = $('calPage');
        page.dataset.vue = vue;
        $('calPeriode').textContent = periode().replace(/^./, (c) => c.toUpperCase());
        document.querySelectorAll('[data-vue-cal]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.vueCal === vue)));
        const limite = plus(new Date(), HORIZON);
        /** @type {HTMLButtonElement} */ ($('calApres')).disabled = plus(l[l.length - 1], 1) > limite;
        $('calAujourdhui').hidden = l.some((d) => cle(d) === auj) && (vue === 'semaine' || repere.getMonth() === new Date().getMonth());
        if (vue === 'semaine') {
            $('calGrille').innerHTML = MH.html`${l.map((d) => { const k = cle(d), es = evts.get(k) || [];
                return MH.html`<section class="cal-colonne${k === auj ? ' auj' : ''}${es.length ? '' : ' vide'}"><h2><span>${new Intl.DateTimeFormat(MH.locale(), { weekday: 'long' }).format(d)}</span> <b>${d.getDate()}</b></h2>
                    ${es.length ? MH.html`<ul>${es.map((e) => ligne(e, d))}</ul>` : MH.html`<p>Rien de prévu</p>`}</section>`; })}`.toString();
            $('calJour').hidden = true;
            return;
        }
        if (!l.some((d) => cle(d) === choisi)) choisi = (l.map(cle).find((k) => evts.has(k) && Number(k.slice(5, 7)) === repere.getMonth() + 1)) || cle(new Date(repere.getFullYear(), repere.getMonth(), 1));
        $('calGrille').innerHTML = MH.html`${l.slice(0, 7).map((d) => MH.html`<div class="cal-nom" aria-hidden="true">${new Intl.DateTimeFormat(MH.locale(), { weekday: 'short' }).format(d).replace('.', '')}</div>`)}
            ${l.map((d) => { const k = cle(d), es = evts.get(k) || [], n = es.length;
                return MH.html`<button type="button" class="cal-case${d.getMonth() === repere.getMonth() ? '' : ' hors'}${k === auj ? ' auj' : ''}${n && es.every((e) => e.type !== 'sorti') ? ' attente' : ''}" data-jour="${k}" aria-pressed="${k === choisi ? 'true' : 'false'}"
                    aria-label="${`${nomJour(d)} : ${n ? `${n} sortie${n > 1 ? 's' : ''}` : 'rien de prévu'}`}"><span class="cal-num">${d.getDate()}</span>
                    ${n ? MH.html`<span class="cal-piles" aria-hidden="true">${es.slice(0, 3).map((e) => MH.html`<span class="cal-mini" data-type="${e.type}">${image(e.f, '')}</span>`)}${n > 1 ? MH.html`<span class="cal-reste">${n}</span>` : ''}${n > 3 ? MH.html`<span class="cal-plus">+${n - 3}</span>` : ''}</span>` : ''}</button>`; })}`.toString();
        const d = l.find((x) => cle(x) === choisi), es = evts.get(choisi) || [], bloc = $('calJour');
        bloc.hidden = false;
        bloc.innerHTML = MH.html`<h2>${nomJour(d).replace(/^./, (c) => c.toUpperCase())}</h2>${es.length ? MH.html`<ul>${es.map((e) => ligne(e, d))}</ul>` : MH.html`<p>Rien de prévu ce jour-là.</p>`}`.toString();
        if (foyer) /** @type {HTMLElement} */ (document.querySelector(`[data-jour="${choisi}"]`))?.focus({ preventScroll: true });
    }
    function aller(sens) {
        repere = vue === 'mois' ? new Date(repere.getFullYear(), repere.getMonth() + sens, 1) : plus(repere, 7 * sens);
        peindre();
    }
    async function versAgenda() {
        const n = [...evts.values()].flat().filter((e) => e.type === 'estime').length;
        const { boite, fermer } = MH.fenetre(MH.html`<div class="mh-modal cal-agenda" role="dialog" aria-modal="true" aria-labelledby="calAgendaTitre">
            <div class="mh-modal-title" id="calAgendaTitre">Vers ton agenda</div>
            <button type="button" class="cal-choix" data-fichier><b>Un fichier à importer</b><span>${n > 1 ? `${n} sorties estimées sur trois mois` : 'Les sorties estimées sur trois mois'}, pour tout agenda.</span></button>
            ${window.INKO_MOI_LOCAL ? '' : MH.html`<a class="cal-choix" href="parametres.html#cardFlux"><b>Un abonnement</b><span>Une adresse à donner une fois : l’agenda se met à jour tout seul.</span></a>`}
            <div class="mh-modal-actions"><button type="button" class="mh-modal-btn ghost" data-annuler>Annuler</button></div></div>`);
        boite.addEventListener('click', async (e) => {
            const b = /** @type {HTMLElement} */ (e.target).closest('button');
            if (!b) return;
            if ('fichier' in b.dataset) {
                await MH.charger('assets/js/exports.js');
                window.MHExports.enregistrerFichier('inko-sorties.ics', ics(evts, new Date(), API.lien('')), 'text/calendar;charset=utf-8');
            }
            fermer();
        });
    }

    document.addEventListener('DOMContentLoaded', async () => {
        MH.initPage('bibliotheque');
        const zone = $('calVide');
        MH.squelette(zone, { n: 5, type: 'ligne' });
        await (window.API?.ready || Promise.resolve());
        if (!window.API.isLoggedIn()) { zone.innerHTML = MH.guestNotice(); return; }
        const charger = async () => {
            try { [favoris] = await Promise.all([window.API.me.favorites(), MH.loadSourceTypes?.()]); } catch (e) { MH.poserEtatErreur(zone, e, { onRetry: charger }); return; }
            evts = evenements(favoris);
            if (!evts.size) {
                MH.poserEtatVide(zone, { signe: ['暦', 150], titre: 'Aucune sortie à placer', texte: 'Le calendrier se remplit quand Inko a vérifié tes séries au moins une fois.',
                    actions: [{ libelle: 'Vérifier mes séries', href: 'bibliotheque.html#updates' }] });
                return;
            }
            zone.innerHTML = ''; $('calPage').hidden = false;
            peindre();
        };
        $('calAvant').addEventListener('click', () => aller(-1));
        $('calApres').addEventListener('click', () => aller(1));
        $('calAujourdhui').addEventListener('click', () => { repere = minuit(new Date()); choisi = cle(repere); peindre(); });
        $('calAgenda').addEventListener('click', versAgenda);
        document.querySelectorAll('[data-vue-cal]').forEach((b) => b.addEventListener('click', () => {
            vue = b.dataset.vueCal; window.Storage?.setPref('calVue', vue);
            if (vue === 'semaine') { const [a, m, j] = choisi.split('-').map(Number); repere = new Date(a, m - 1, j); }
            peindre();
        }));
        $('calGrille').addEventListener('click', (e) => {
            const b = /** @type {HTMLElement} */ (e.target).closest('[data-jour]');
            if (!b) return;
            choisi = b.dataset.jour; peindre(true);
            if (etroit.matches) $('calJour').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        });
        // Les flèches vont d'un jour à l'autre, d'une semaine à l'autre.
        $('calGrille').addEventListener('keydown', (e) => {
            const pas = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
            const b = pas && /** @type {HTMLElement} */ (e.target).closest('[data-jour]');
            if (!b) return;
            const cases = [...document.querySelectorAll('[data-jour]')], i = cases.indexOf(b) + pas;
            if (cases[i]) { e.preventDefault(); /** @type {HTMLElement} */ (cases[i]).focus(); }
        });
        charger();
    });
})();
