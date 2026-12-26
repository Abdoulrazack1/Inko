// ============================================================
// reference-api.js — l'OpenAPI du hub, lisible par un humain (DOC-09)
// ------------------------------------------------------------
// `server/openapi.json` est généré depuis les routes et vérifié en CI,
// mais il n'était lisible que par un outil. Cette page le rend : vingt
// sujets, un à la fois, et pour chaque route ce qu'elle fait, ce qu'elle
// attend, ce qu'elle répond. Une lecture sans paramètre s'essaie sur place.
//
// Pas de Redoc ni de Swagger UI : une bibliothèque de 1 Mo, chargée
// depuis un CDN que la CSP refuse et qui manque hors ligne, pour afficher
// une liste. Le rendu tient ici, et suit le thème de l'application.
// ============================================================
(function () {
    'use strict';
    // Le hub n'est pas toujours à l'adresse de la page : dans l'application, c'est une autre machine.
    const racine = () => window.API?.base || '/api', origine = () => new URL(racine(), location.href).origin;
    const METHODES = ['get', 'post', 'put', 'patch', 'delete'];
    const ACCES = {
        aucune: 'Sans compte',
        optionnelle: 'Compte facultatif',
        session: 'Avec un compte',
        admin: 'Administrateur',
    };
    const sansAccents = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const cleDe = (nom) => sansAccents(nom).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

    /**
     * Aplatit `paths` en une liste d'opérations, dans l'ordre des sujets du
     * document. Les phrases existent en deux langues dans le document lui-même.
     */
    function operations(doc, langue = 'fr') {
        const ordre = (doc?.tags || []).map((t) => t.name);
        const rang = (f) => { const i = ordre.indexOf(f); return i < 0 ? ordre.length : i; };
        const ops = [];
        for (const [chemin, methodes] of Object.entries(doc?.paths || {})) {
            for (const m of METHODES) {
                const op = methodes[m];
                if (!op) continue;
                ops.push({
                    methode: m.toUpperCase(),
                    chemin,
                    famille: (op.tags && op.tags[0]) || 'autres',
                    acces: op['x-auth'] || 'session',
                    resume: (langue === 'en' && op['x-summary-en']) || (op.summary !== `${m.toUpperCase()} ${chemin}` && op.summary) || '',
                    parametres: op.parameters || [],
                    corps: op.requestBody?.content?.['application/json']?.schema || null,
                    reponses: Object.entries(op.responses || {}),
                    surPlace: !!op['x-local-only'],
                    id: op.operationId || '',
                });
            }
        }
        // Un tri stable : dans un sujet, l'ordre du document (lire, puis écrire).
        return ops.map((o, i) => ({ o, i })).sort((a, b) => rang(a.o.famille) - rang(b.o.famille)
            || (ordre.length ? 0 : a.o.famille.localeCompare(b.o.famille)) || a.i - b.i).map((x) => x.o);
    }

    /** Filtre : texte (chemin, résumé, sujet, identifiant), famille, accès. */
    function filtrer(ops, { q = '', famille = '', acces = '' } = {}) {
        const mots = sansAccents(q).split(/\s+/).filter(Boolean);
        return ops.filter((o) => (!famille || o.famille === famille)
            && (!acces || o.acces === acces || (acces === 'aucune' && o.acces === 'optionnelle'))
            && mots.every((w) => sansAccents(`${o.methode} ${o.chemin} ${o.resume} ${o.famille} ${o.id}`).includes(w)));
    }

    /**
     * Un type d'OpenAPI, en français, par morceaux : « texte, 200 caractères
     * au plus », « ou », « vrai ou faux ». Chaque morceau est traduit à part.
     */
    function dire(t = {}) {
        if (t.oneOf) return t.oneOf.flatMap((x, i) => (i ? ['ou', ...dire(x)] : dire(x)));
        if (t.enum) return [`parmi : ${t.enum.join(', ')}`];
        if (t.type === 'array') return [`liste, ${t.maxItems} éléments au plus :`, ...dire(t.items)];
        if (t.type === 'boolean') return ['vrai ou faux'];
        if (t.type === 'object') return ['objet'];
        if (t.type === 'integer') return [t.maximum != null ? `entier de ${t.minimum ?? 0} à ${t.maximum}` : 'entier'];
        if (t.type === 'number') return ['nombre'];
        return [t.maxLength ? `texte, ${t.maxLength} caractères au plus` : 'texte'];
    }

    /** Une valeur plausible, pour l'exemple. */
    function exemple(t = {}) {
        if (t.oneOf) return exemple(t.oneOf[0]);
        if (t.enum) return t.enum[0];
        if (t.type === 'array') return [exemple(t.items)];
        if (t.type === 'boolean') return true;
        if (t.type === 'object') return {};
        if (t.type === 'integer' || t.type === 'number') return t.minimum || 1;
        return '…';
    }

    /** L'appel, prêt à coller dans un terminal. */
    function curl(o, racine) {
        const l = [`curl${o.methode === 'GET' ? '' : ` -X ${o.methode}`} "${racine}/api/v1${o.chemin}"`];
        if (o.acces !== 'aucune') l.push('-H "Authorization: Bearer $JETON"');
        if (o.corps) {
            const champs = Object.entries(o.corps.properties || {});
            const requis = champs.filter(([c]) => (o.corps.required || []).includes(c));
            const corps = Object.fromEntries((requis.length ? requis : champs.slice(0, 2)).map(([c, t]) => [c, exemple(t)]));
            l.push('-H "Content-Type: application/json"', `-d '${JSON.stringify(corps)}'`);
        }
        return l.join(' \\\n  ');
    }

    /** Une lecture sans paramètre, qui rend du JSON : on peut l'essayer d'ici. */
    const essayable = (o) => o.methode === 'GET' && !/\{/.test(o.chemin)
        && !/stream|^\/(img|opds|docs|koreader)|metrics|export/.test(o.chemin);

    window.MH = window.MH || {};
    window.MH.referenceApi = { operations, filtrer, dire, curl, essayable };   // exposé pour les tests

    // ── La page ─────────────────────────────────────────────
    const $ = (id) => document.getElementById(id);
    const ancre = (o) => o.methode.toLowerCase() + '-' + o.chemin.replace(/[^a-z0-9]+/gi, '-').replace(/-$/, '');
    let tout = [], sujets = [], langue = 'fr';
    const etat = { sujet: '', q: '', acces: '' };

    /** Le chemin, avec ses paramètres mis en évidence. */
    const chemin = (c) => window.MH.html`${c.split(/(\{[^}]+\})/).map((m) => (m.startsWith('{') ? window.MH.html`<span class="ra-param">${m}</span>` : m))}`;

    function detail(o) {
        const { html } = window.MH;
        const ligne = (nom, requis, atomes, ou) => html`<li><code data-no-i18n>${nom}</code>${requis ? html` <b class="ra-requis">requis</b>` : ''}<span>${[ou, ...atomes].filter(Boolean).map((x) => html`<i>${x}</i> `)}</span></li>`;
        const champs = [
            ...o.parametres.map((p) => ligne(p.name, p.required, dire(p.schema), p.in === 'path' ? 'dans l’adresse,' : 'après le « ? »,')),
            ...Object.entries(o.corps?.properties || {}).map(([c, t]) => ligne(c, (o.corps.required || []).includes(c), dire(t), '')),
        ];
        return html`<div class="ra-attend">
                <h4>${champs.length ? 'Ce qu’elle attend' : 'Rien à envoyer'}</h4>
                ${champs.length ? html`<ul class="ra-champs">${champs}</ul>` : ''}
                <h4>Ce qu’elle répond</h4>
                <ul class="ra-reponses">${o.reponses.map(([code, r]) => html`<li><code>${code}</code> <span>${r.description || ''}</span></li>`)}</ul>
                ${o.surPlace ? html`<p class="ra-surplace">Seulement depuis la machine qui héberge le hub.</p>` : ''}
            </div>
            <div class="ra-appel">
                <pre tabindex="0" aria-label="Exemple en curl"><code data-no-i18n>${curl(o, origine())}</code></pre>
                <div class="ra-gestes"><button type="button" class="btn btn-secondary btn-sm" data-copier>Copier</button>
                ${essayable(o) ? html`<button type="button" class="btn btn-ghost btn-sm" data-essayer>Essayer ici</button>` : ''}</div>
                <div class="ra-essai" role="status" aria-live="polite"></div>
            </div>`;
    }

    const rangee = (o) => window.MH.html`<details class="ra-op" id="${ancre(o)}" data-rang="${tout.indexOf(o)}">
        <summary>
            <span class="${'ra-methode ra-m-' + o.methode.toLowerCase()}">${o.methode}</span>
            <span class="ra-quoi"><b lang="${langue}" data-no-i18n>${o.resume}</b><code class="ra-chemin">${chemin(o.chemin)}</code></span>
            <span class="${'ra-acces ra-a-' + o.acces}">${ACCES[o.acces] || o.acces}</span>
        </summary>
        <div class="ra-corps"></div>
    </details>`;

    const phrase = (s) => s[0].toUpperCase() + s.slice(1);

    function peindre() {
        const { html } = window.MH;
        const cherche = !!etat.q.trim();
        const ops = filtrer(tout, { q: etat.q, acces: etat.acces, famille: cherche ? '' : etat.sujet });
        const parSujet = sujets.map((s) => ({ ...s, ops: ops.filter((o) => o.famille === s.name), n: filtrer(tout, { q: etat.q, acces: etat.acces, famille: s.name }).length }));
        const vue = cherche ? 'recherche' : etat.sujet ? 'sujet' : 'sujets';
        $('raPage').dataset.vue = vue;
        // Dès qu'on lit un sujet, la tête se réduit à la recherche ; elle ne bouge pas pendant qu'on tape.
        $('raPage').dataset.tete = etat.sujet ? 'petite' : 'grande';
        $('raDebut').hidden = vue !== 'sujets';
        $('raCompte').textContent = ops.length === tout.length ? `${tout.length} routes` : `${ops.length} sur ${tout.length} routes`;

        const zone = $('raListe');
        $('raSommaire').innerHTML = vue === 'sujets' ? '' : String(html`<a href="#sujets" class="ra-tous">Tous les sujets</a>${parSujet.filter((s) => s.n).map((s) =>
            html`<a href="${'#' + s.cle}" lang="${langue}" data-no-i18n ${window.MH.brut(!cherche && s.name === etat.sujet ? 'aria-current="page"' : '')}><span>${s.titre}</span><small>${s.n}</small></a>`)}`);
        // Au téléphone, les sujets défilent de côté : celui qu'on lit reste en vue.
        const ici = /** @type {HTMLElement} */ ($('raSommaire').querySelector('[aria-current]'));
        if (ici) $('raSommaire').scrollLeft = ici.offsetLeft - 16;
        if (vue === 'sujets') {
            const montres = parSujet.filter((s) => s.n);
            zone.innerHTML = String(html`<h2 class="sr-only">Sujets</h2><ul class="ra-sujets" lang="${langue}" data-no-i18n>${montres.map((s) =>
                html`<li><a href="${'#' + s.cle}"><b>${s.titre}</b><span>${phrase(s.propos)}</span><small>${s.n}</small></a></li>`)}</ul>`);
            return;
        }
        if (!ops.length) {
            window.MH.poserEtatVide(zone, { signe: ['門', 262], titre: 'Aucune route', texte: 'Essaie un autre mot, ou retire le filtre d’accès.',
                actions: [{ libelle: 'Tout revoir', onClick: () => { $('raQ').value = ''; etat.q = ''; choisirAcces(''); } }] });
            return;
        }
        zone.innerHTML = String(html`${parSujet.filter((s) => s.ops.length).map((s) => html`<section class="ra-famille" aria-labelledby="${'ra-t-' + s.cle}">
            <h2 id="${'ra-t-' + s.cle}" lang="${langue}" data-no-i18n>${s.titre}</h2>
            ${cherche ? '' : html`<p class="ra-propos" lang="${langue}" data-no-i18n>${phrase(s.propos)}.</p>`}
            ${s.ops.map(rangee)}
        </section>`)}`);
    }

    function choisirAcces(acces) {
        etat.acces = acces;
        $('raAcces').querySelectorAll('[data-acces]').forEach((b) => b.setAttribute('aria-pressed', String(/** @type {HTMLElement} */ (b).dataset.acces === acces)));
        if (tout.length) peindre();
    }

    /** `#bibliotheque` ouvre un sujet, `#get--me-favorites` une route. */
    function suivreAdresse(venu) {
        const cle = decodeURIComponent(location.hash.slice(1));
        const op = tout.find((o) => ancre(o) === cle);
        const sujet = op ? op.famille : (sujets.find((s) => s.cle === cle) || { name: '' }).name;
        if (venu) { $('raQ').value = ''; etat.q = ''; }
        etat.sujet = sujet;
        if (op && etat.acces) choisirAcces(''); else peindre();
        if (op) {
            const d = /** @type {HTMLDetailsElement} */ ($(cle));
            d.open = true;
            d.scrollIntoView({ block: 'start' });
        } else if (venu) {
            window.scrollTo(0, 0);
            const t = /** @type {HTMLElement} */ ($('raListe').querySelector('h2'));
            if (t) { t.tabIndex = -1; t.focus({ preventScroll: true }); }
        }
    }

    async function copier(texte) {
        try { await navigator.clipboard.writeText(texte); window.MH.toast('Copié'); }
        catch (e) { window.MH.toast('Copie refusée : sélectionne le texte à la main.'); }
    }

    async function essayer(o, zone, bouton) {
        bouton.disabled = true;
        zone.textContent = 'J’appelle…';
        const debut = performance.now();
        try {
            const r = await fetch(racine() + o.chemin, { credentials: 'include', headers: { Accept: 'application/json' } });
            const brut = await r.text();
            let lu = brut;
            try { lu = JSON.stringify(JSON.parse(brut), null, 2); } catch (e) { /* pas du JSON : on montre tel quel */ }
            const MAX = 4000;
            zone.innerHTML = String(window.MH.html`<p><b class="${r.ok ? 'ra-ok' : 'ra-ko'}">${r.status}</b> ${`${Math.round(performance.now() - debut)} ms, ${window.MH.nombre(Math.max(1, Math.round(brut.length / 1024)))} Ko`}</p>
                <pre tabindex="0" aria-label="La réponse"><code data-no-i18n>${lu.slice(0, MAX)}${lu.length > MAX ? '\n…' : ''}</code></pre>`);
        } catch (e) { zone.textContent = 'Le hub ne répond pas.'; }
        finally { bouton.disabled = false; }
    }

    async function demarrer() {
        const zone = $('raListe'), compte = $('raCompte');
        if (!zone || !compte) return;
        // Sur un téléphone seul, il n'y a pas de hub à appeler : on le dit, au lieu d'un « Chargement impossible ».
        if (window.INKO_AUTONOME && !window.INKO_HUB) {
            for (const x of document.querySelectorAll('#raDebut, #raFiltres, .ra-barre, #raSommaire')) x.hidden = true;
            window.MH.poserEtatErreur(zone, { autonome: true }, { onRetry: demarrer });
            return;
        }
        const premier = `curl "${origine()}/api/v1/me/favorites" \\\n  -H "Authorization: Bearer $JETON"`;
        $('raExemple').textContent = premier;
        $('raCopierExemple').addEventListener('click', () => copier(premier));
        // Branché avant de charger : ce qu'on tape pendant l'attente compte aussi.
        $('raQ').addEventListener('input', (e) => { etat.q = /** @type {HTMLInputElement} */ (e.target).value; if (tout.length) peindre(); });
        $('raFiltres').addEventListener('submit', (e) => e.preventDefault());
        $('raAcces').addEventListener('click', (e) => {
            const b = /** @type {Element} */ (e.target).closest('[data-acces]');
            if (b) choisirAcces(/** @type {HTMLElement} */ (b).dataset.acces);
        });
        // Le détail d'une route n'est écrit que lorsqu'on l'ouvre : il y en a plus de trois cents.
        zone.addEventListener('toggle', (e) => {
            const d = /** @type {HTMLDetailsElement} */ (e.target);
            const corps = d.open && d.querySelector('.ra-corps');
            if (corps && !corps.firstChild) corps.innerHTML = String(detail(tout[+d.dataset.rang]));
        }, true);
        zone.addEventListener('click', (e) => {
            const b = /** @type {HTMLButtonElement} */ (/** @type {Element} */ (e.target).closest('[data-copier], [data-essayer]'));
            if (!b) return;
            const d = /** @type {HTMLElement} */ (b.closest('.ra-op')), o = tout[+d.dataset.rang];
            if (b.hasAttribute('data-copier')) copier(curl(o, origine()));
            else essayer(o, d.querySelector('.ra-essai'), b);
        });
        let doc;
        try {
            // L'adresse du hub, pas celle de la page : dans l'application, ce ne sont pas les mêmes.
            const r = await fetch(racine() + '/openapi.json', { credentials: 'same-origin' });
            if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status });
            doc = await r.json();
        } catch (e) {
            compte.textContent = '';
            window.MH?.poserEtatErreur?.(zone, e);
            return;
        }
        langue = window.MH.lang === 'fr' ? 'fr' : 'en';
        tout = operations(doc, langue);
        // L'adresse d'un sujet vient de son nom français : un lien partagé marche dans les deux langues.
        sujets = (doc.tags || []).map((t) => ({ name: t.name, cle: cleDe(t.name), ...(langue === 'en' && t['x-en'] ? { titre: t['x-en'].name, propos: t['x-en'].description } : { titre: t.name, propos: t.description }) }));

        window.addEventListener('hashchange', () => suivreAdresse(true));
        suivreAdresse(false);
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', demarrer);
    else demarrer();
})();
