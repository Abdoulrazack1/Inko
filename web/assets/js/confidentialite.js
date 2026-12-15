// ============================================================
// confidentialite.js — « Ce qui sort de ta machine » (CNF-06)
// ------------------------------------------------------------
// Le relevé tenu par le hub (server/lib/sorties.js) : chaque hôte contacté,
// son rôle quand on le connaît, le dernier appel, et un interrupteur. Couper
// un hôte vaut pour toute l'instance : réservé à l'administrateur.
// ============================================================
(function () {
    'use strict';
    const MH = window.MH;
    const API = window.API;

    /** Le rôle d'un hôte : la source qui l'utilise, ou un service connu. */
    const SERVICES = [
        [/(^|\.)anilist\.co$/, 'AniList (notes, séries proches)'],
        [/(^|\.)github(usercontent)?\.com$/, 'Mises à jour d’Inko et des extensions'],
        [/(^|\.)myanimelist\.net$/, 'MyAnimeList'],
    ];
    function role(hote, sources) {
        for (const s of sources) {
            let h = '';
            try { h = new URL(s.baseUrl).hostname.toLowerCase(); } catch (e) { continue; }
            const racine = h.split('.').slice(-2).join('.');
            if (hote === h || hote.endsWith('.' + racine) || hote === racine) return `Source : ${s.name || s.id}`;
        }
        for (const [re, nom] of SERVICES) if (re.test(hote)) return nom;
        return '—';
    }
    const quand = (iso) => {
        if (!iso) return 'pas depuis le démarrage';
        const d = new Date(iso);
        return `${MH.date ? MH.date(iso) : d.toLocaleDateString()} ${d.toLocaleTimeString(MH.locale ? MH.locale() : 'fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
    };

    async function afficher() {
        const zone = document.getElementById('cfSorties');
        if (!zone) return;
        await (API?.ready || Promise.resolve());
        const fin = (el) => { zone.removeAttribute('aria-busy'); zone.replaceChildren(el); };
        if (window.INKO_AUTONOME && !window.INKO_HUB) {
            const p = document.createElement('p');
            p.textContent = 'Sans hub, le téléphone contacte lui-même les sources embarquées (voir ci-dessus). Ce relevé est tenu par le hub.';
            return fin(p);
        }
        if (!API?.isLoggedIn?.() || API.user?.role !== 'admin') {
            const p = document.createElement('p');
            p.textContent = 'Le relevé et les interrupteurs sont réservés à l’administrateur du hub : couper un site vaut pour tous ses comptes.';
            return fin(p);
        }
        let donnees, sources = [];
        try {
            [donnees, sources] = await Promise.all([API.sorties(), API.sources.list().catch(() => [])]);
        } catch (e) {
            return fin(MH.etatVide({ icone: 'zap', titre: 'Relevé indisponible', texte: e.message, reference: e.rid || undefined, niveau: 3, densite: 'compact',
                actions: [{ libelle: 'Réessayer', onClick: () => { zone.setAttribute('aria-busy', 'true'); afficher(); } }] }));
        }
        const hotes = donnees.hotes || [];
        const tete = document.createElement('div');
        tete.className = 'cf-sorties-tete';
        tete.innerHTML = `<p>Relevé depuis le démarrage du hub, ${MH.esc(quand(donnees.depuis))} · ${hotes.length} site(s).</p>`
            + '<button type="button" class="btn btn-secondary btn-sm" data-actualiser>Actualiser</button>';
        tete.querySelector('[data-actualiser]').addEventListener('click', () => { zone.setAttribute('aria-busy', 'true'); afficher(); });
        if (!hotes.length) {
            const bloc = document.createElement('div');
            bloc.append(tete, MH.etatVide({ icone: 'zap', titre: 'Aucun site contacté depuis le démarrage', niveau: 3, densite: 'compact',
                texte: 'Ouvre le catalogue ou une série : les sites contactés apparaîtront ici.' }));
            return fin(bloc);
        }
        const table = document.createElement('table');
        table.className = 'cf-table';
        table.innerHTML = '<caption class="sr-only">Sites contactés par le hub</caption>'
            + '<thead><tr><th scope="col">Site</th><th scope="col">Rôle</th><th scope="col">Dernier appel</th><th scope="col">Appels</th><th scope="col">Contacté</th></tr></thead>'
            + '<tbody>' + hotes.map((h) => `<tr class="${h.coupe ? 'cf-coupe' : ''}">`
                + `<th scope="row"><code>${MH.esc(h.hote)}</code></th>`
                + `<td>${MH.esc(role(h.hote, sources))}</td>`
                + `<td>${MH.esc(quand(h.dernier))}${h.dernierStatut !== null && h.dernierStatut !== undefined ? ` <span class="cf-statut">(${MH.esc(String(h.dernierStatut))})</span>` : ''}</td>`
                + `<td>${MH.esc(String(h.appels))}${h.echecs ? ` <span class="cf-statut">dont ${MH.esc(String(h.echecs))} en échec</span>` : ''}</td>`
                + `<td><button type="button" class="toggle${h.coupe ? '' : ' on'}" role="switch" aria-checked="${h.coupe ? 'false' : 'true'}" aria-label="Contacter ${MH.esc(h.hote)}" data-hote="${MH.esc(h.hote)}"></button></td>`
                + '</tr>').join('') + '</tbody>';
        table.querySelectorAll('[data-hote]').forEach((b) => b.addEventListener('click', async () => {
            const hote = b.dataset.hote;
            const couper = b.classList.contains('on');
            if (couper) {
                const ok = await MH.confirm(`Le hub ne contactera plus ${hote}. Ce qui en dépend (une source, ses images) cessera de fonctionner jusqu’à ce que tu le rallumes.`,
                    { title: `Couper ${hote} ?`, okText: 'Couper', danger: true });
                if (!ok) return;
            }
            b.disabled = true;
            try {
                const r = await API.couperHote(hote, couper);
                b.classList.toggle('on', !r.coupe);
                b.setAttribute('aria-checked', String(!r.coupe));
                b.closest('tr').classList.toggle('cf-coupe', r.coupe);
                MH.toast?.(r.coupe ? `${hote} coupé` : `${hote} rallumé`);
            } catch (e) { MH.toastErreur?.(e); }
            finally { b.disabled = false; }
        }));
        const enveloppe = document.createElement('div');
        enveloppe.className = 'cf-table-defile';
        enveloppe.tabIndex = 0;
        enveloppe.setAttribute('role', 'region');
        enveloppe.setAttribute('aria-label', 'Sites contactés par le hub');
        enveloppe.append(table);
        const bloc = document.createElement('div');
        bloc.append(tete, enveloppe);
        fin(bloc);
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', afficher);
    else afficher();
    window.MHConfidentialite = { role };
})();
