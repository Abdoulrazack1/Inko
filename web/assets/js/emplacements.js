// emplacements.js — la carte « Où sont mes données » (HUB-07)
(function () {
    'use strict';
    const NOMS = {
        base: ['Bibliothèque et progression', 'Arrête Inko avant de copier ce dossier.'],
        sauvegardes: ['Sauvegardes automatiques', 'Elles ne contiennent pas les fichiers importés.'],
        imports: ['Fichiers importés', 'EPUB, CBZ et PDF. Copie ce dossier à part pour les garder.'],
        journal: ['Journal du serveur', 'Utile pour comprendre une panne.'],
    };

    // HUB-08 : la place qui reste sur le disque de chaque dossier.
    function octets(n) {
        const go = n / 1024 ** 3;
        if (go >= 1) return `${go.toLocaleString(MH.locale(), { maximumFractionDigits: go >= 100 ? 0 : 1 })} Go`;
        return `${Math.round(n / 1024 ** 2).toLocaleString(MH.locale())} Mo`;
    }
    function place(d) {
        if (!(d.total > 0) || !(d.libre >= 0)) return '';
        const pct = Math.max(0, Math.min(100, Math.round((1 - d.libre / d.total) * 100)));
        return MH.html`<div class="emplacement-place${d.alerte ? ' alerte' : ''}">
            <span class="emplacement-jauge" role="meter" aria-label="Disque occupé" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span style="--part:${pct}%"></span></span>
            <span>${octets(d.libre)} libres sur ${octets(d.total)}${d.alerte ? ' · presque plein' : ''}</span></div>`;
    }

    function ligne(d, ouvrable) {
        const [nom, aide] = NOMS[d.cle] || [d.cle, ''];
        const ou = d.chemin || `MySQL · ${d.serveur} · ${d.nom}`;
        const note = !d.chemin ? 'Cette base est gérée par ton serveur MySQL.' : d.existe ? aide : 'Pas encore créé.';
        return MH.html`<div class="set-row emplacement">
            <div><div class="set-row-label">${nom}</div><code class="emplacement-ou">${ou}</code><div class="set-row-desc">${note}</div>${MH.brut(place(d))}</div>
            <div class="emplacement-actions">
                ${MH.brut(d.chemin ? MH.html`<button type="button" class="btn btn-secondary btn-sm" data-copier="${d.chemin}" aria-label="Copier le chemin : ${nom}">Copier</button>` : '')}
                ${MH.brut(ouvrable && d.existe ? MH.html`<button type="button" class="btn btn-secondary btn-sm" data-ouvrir="${d.cle}" aria-label="Ouvrir le dossier : ${nom}">Ouvrir</button>` : '')}
            </div></div>`;
    }

    // CNF-09 : ce que lirait quelqu'un qui emporte le disque. Rien si l'on ne sait pas.
    const DISQUE = {
        oui: 'Ce disque est chiffré : sans ton mot de passe, personne ne lit ces dossiers, même avec l’ordinateur en main.',
        encours: 'Ce disque est en train d’être chiffré. Laisse l’ordinateur allumé.',
        suspendu: 'Ce disque est chiffré, mais la protection est suspendue. Elle reprend souvent au prochain redémarrage.',
        non: 'Ce disque n’est pas chiffré : qui prend l’ordinateur peut lire ta bibliothèque et tes fichiers.',
    };
    async function disque(liste) {
        let r;
        try { r = await API.me.disqueChiffre(); } catch (e) { return; }
        if (!DISQUE[r?.etat]) return;
        const windows = /^[A-Z]:$/.test(r.ou?.[0] || '');
        const suite = r.etat !== 'non' ? '' : windows
            ? 'Windows sait le chiffrer. Garde sa clé de récupération ailleurs que sur cet ordinateur.'
            : 'Sous Linux, ce choix se fait à l’installation du système (LUKS).';
        liste.insertAdjacentHTML('beforeend', String(MH.html`<div class="set-row emplacement" data-disque="${r.etat}">
            <div><div class="set-row-label">Si l’ordinateur est volé</div><div class="set-row-desc">${DISQUE[r.etat]} ${suite}</div></div>
            <div class="emplacement-actions">${MH.brut(r.reglable && windows && r.etat !== 'oui' ? '<button type="button" class="btn btn-secondary btn-sm" data-ouvrir="chiffrement">Ouvrir le réglage</button>' : '')}</div></div>`));
    }

    async function monter() {
        const carte = document.getElementById('emplacementsCard'), liste = document.getElementById('emplacementsListe');
        if (!carte || !liste || API.user?.role !== 'admin') return;
        let r;
        // Téléphone appairé : le serveur refuse, la carte reste masquée.
        try { r = await API.me.emplacements(); } catch (e) { return; }
        if (!Array.isArray(r?.dossiers)) return;
        // HUB-08 : le même disque porte souvent plusieurs dossiers ; l'alerte
        // n'est dite qu'une fois, en tête de carte.
        const bas = r.dossiers.filter((d) => d.alerte);
        const alerte = bas.length ? MH.html`<p class="emplacement-alerte" role="status">Le disque est presque plein : il reste ${octets(Math.min(...bas.map((d) => d.libre)))}. Les sauvegardes et les imports risquent d'échouer. Libère de la place, ou déplace les fichiers importés sur un autre disque.</p>` : '';
        liste.innerHTML = String(alerte) + r.dossiers.map((d) => ligne(d, r.ouvrable)).join('');
        carte.hidden = false;
        disque(liste);
        liste.onclick = async (ev) => {
            const b = ev.target.closest('button');
            if (!b) return;
            if (b.dataset.copier) {
                try { await navigator.clipboard.writeText(b.dataset.copier); MH.toast('Chemin copié'); }
                catch (e) {
                    // Presse-papiers refusé : on sélectionne, Ctrl+C suffit.
                    getSelection().selectAllChildren(b.closest('.emplacement').querySelector('code'));
                    MH.toast('Chemin sélectionné : Ctrl+C pour le copier');
                }
            } else if (b.dataset.ouvrir) {
                try { await API.me.emplacementOuvrir(b.dataset.ouvrir); } catch (e) { MH.toastErreur(e); }
            }
        };
    }

    window.MH = window.MH || {};
    window.MH.emplacements = { monter, ligne, octets };
})();
