// ============================================================
// reference-api.js — l'OpenAPI du hub, lisible par un humain (DOC-09)
// ------------------------------------------------------------
// `server/openapi.json` est généré depuis les routes et vérifié en CI,
// mais il n'était lisible que par un outil. Cette page le rend : par
// famille, avec la méthode, le chemin, le niveau d'accès, la phrase qui
// documente la route, ses paramètres et ses réponses.
//
// Pas de Redoc ni de Swagger UI : une bibliothèque de 1 Mo, chargée
// depuis un CDN que la CSP refuse et qui manque hors ligne, pour afficher
// une liste. Le rendu tient ici, et suit le thème de l'application.
// ============================================================
(function () {
    'use strict';
    const esc = (s) => (window.MH?.esc ? window.MH.esc(s) : String(s ?? ''));
    const METHODES = ['get', 'post', 'put', 'patch', 'delete'];
    const ACCES = {
        aucune: 'Public',
        optionnelle: 'Session facultative',
        session: 'Session',
        admin: 'Administrateur',
    };

    /** Aplatit `paths` en une liste d'opérations, triée par famille puis chemin. */
    function operations(doc) {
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
                    resume: op.summary && op.summary !== `${m.toUpperCase()} ${chemin}` ? op.summary : '',
                    parametres: op.parameters || [],
                    reponses: Object.entries(op.responses || {}),
                    id: op.operationId || '',
                });
            }
        }
        return ops.sort((a, b) => a.famille.localeCompare(b.famille) || a.chemin.localeCompare(b.chemin)
            || METHODES.indexOf(a.methode.toLowerCase()) - METHODES.indexOf(b.methode.toLowerCase()));
    }

    /** Filtre : texte (chemin, résumé, identifiant), famille, accès. */
    function filtrer(ops, { q = '', famille = '', acces = '' } = {}) {
        const mots = String(q).toLowerCase().split(/\s+/).filter(Boolean);
        return ops.filter(o => (!famille || o.famille === famille) && (!acces || o.acces === acces)
            && mots.every(w => `${o.methode} ${o.chemin} ${o.resume} ${o.id}`.toLowerCase().includes(w)));
    }

    /** Le chemin, avec ses paramètres mis en évidence. */
    function cheminBalise(chemin) {
        return esc(chemin).replace(/\{([^}]+)\}/g, '<span class="ra-param">{$1}</span>');
    }

    function rendreOperation(o) {
        const params = o.parametres.length
            ? `<table class="ra-table"><thead><tr><th>Paramètre</th><th>Où</th><th>Type</th><th>Détail</th></tr></thead><tbody>${
                o.parametres.map(p => `<tr><td><code>${esc(p.name)}</code>${p.required ? ' <span class="ra-requis">requis</span>' : ''}</td>`
                    + `<td>${esc(p.in)}</td><td>${esc(p.schema?.type || '')}${p.schema?.maximum ? ` ≤ ${esc(p.schema.maximum)}` : ''}</td>`
                    + `<td>${esc(p.description || '')}</td></tr>`).join('')
            }</tbody></table>`
            : '';
        const reponses = o.reponses.length
            ? `<ul class="ra-reponses">${o.reponses.map(([code, r]) => `<li><code>${esc(code)}</code> ${esc(r.description || '')}</li>`).join('')}</ul>`
            : '';
        return `<details class="ra-op" id="${esc(o.methode.toLowerCase() + '-' + o.chemin.replace(/[^a-z0-9]+/gi, '-'))}">
            <summary>
                <span class="ra-methode ra-m-${esc(o.methode.toLowerCase())}">${esc(o.methode)}</span>
                <code class="ra-chemin">${cheminBalise(o.chemin)}</code>
                <span class="ra-acces ra-a-${esc(o.acces)}">${esc(ACCES[o.acces] || o.acces)}</span>
            </summary>
            <div class="ra-corps">
                ${o.resume ? `<p class="ra-resume">${esc(o.resume)}</p>` : ''}
                ${params}${reponses}
            </div>
        </details>`;
    }

    function rendre(ops, zone) {
        const groupes = new Map();
        for (const o of ops) {
            if (!groupes.has(o.famille)) groupes.set(o.famille, []);
            groupes.get(o.famille).push(o);
        }
        zone.innerHTML = [...groupes].map(([famille, liste]) => `<section class="ra-famille">
            <h2>${esc(famille)} <span class="ra-n">${liste.length}</span></h2>
            ${liste.map(rendreOperation).join('')}
        </section>`).join('');
    }

    async function demarrer() {
        const zone = document.getElementById('raListe');
        const compte = document.getElementById('raCompte');
        if (!zone || !compte) return;
        let doc;
        try {
            const r = await fetch('/api/openapi.json', { credentials: 'same-origin' });
            if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status });
            doc = await r.json();
        } catch (e) {
            compte.textContent = '';
            window.MH?.poserEtatErreur?.(zone, e);
            return;
        }
        const tout = operations(doc);
        const selFamille = document.getElementById('raFamille');
        for (const f of [...new Set(tout.map(o => o.famille))]) selFamille.insertAdjacentHTML('beforeend', `<option value="${esc(f)}">${esc(f)}</option>`);

        const q = document.getElementById('raQ');
        const selAcces = document.getElementById('raAcces');
        const appliquer = () => {
            const ops = filtrer(tout, { q: q.value, famille: selFamille.value, acces: selAcces.value });
            compte.textContent = ops.length === tout.length
                ? `${tout.length} routes · version ${doc.info?.version || '?'}`
                : `${ops.length} route(s) sur ${tout.length}`;
            rendre(ops, zone);
        };
        q.addEventListener('input', appliquer);
        selFamille.addEventListener('change', appliquer);
        selAcces.addEventListener('change', appliquer);
        document.getElementById('raFiltres')?.addEventListener('submit', (e) => e.preventDefault());
        appliquer();
        // Une ancre (#get--me-favorites) ouvre la route qu'elle désigne.
        const cible = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1)));
        if (cible && cible.tagName === 'DETAILS') { cible.open = true; cible.scrollIntoView({ block: 'start' }); }
    }

    window.MH = window.MH || {};
    window.MH.referenceApi = { operations, filtrer };   // exposé pour les tests
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', demarrer);
    else demarrer();
})();
