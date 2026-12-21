// ============================================================
// import-lot.js — exporter ses fichiers et les renommer en lot (FMT-10)
// ------------------------------------------------------------
// Les fichiers importés arrivent avec des noms de toutes les formes :
// « berserk_T3_[scan].cbz », « Berserk - Tome 04 ». Un gabarit les met tous
// au même format, « Berserk v03 », et l'aperçu montre le résultat avant de
// toucher à quoi que ce soit.
//
// Deux gestes partagent ce gabarit :
//   · Renommer change le titre dans Inko ;
//   · Exporter rend les fichiers tels qu'ils ont été importés, sous ce nom.
//     Là où le navigateur sait écrire dans un dossier choisi, ils y sont
//     posés directement ; ailleurs, ils se téléchargent un par un.
// ============================================================
(function () {
    'use strict';
    window.MH = window.MH || {};

    const EXTENSIONS = { cbz: 'cbz', epub: 'epub', pdf: 'pdf' };
    const GABARITS = [
        ['{série} v{tome}', 'Série v01'],
        ['{série} - Tome {tome}', 'Série - Tome 01'],
        ['{auteur} - {titre}', 'Auteur - Titre'],
    ];
    const RE_TOME = /[\s._-]*(?:tome|tomes|vol\.?|volume|t|v|#)\s*0*(\d{1,4})\s*$/i;

    /** La série et le tome qu'un titre laisse deviner, ou null (AMEL-104). */
    function cleSerie(titre) {
        const base = String(titre || '').replace(/\.[a-z0-9]{2,4}$/i, '').trim();
        const m = base.match(RE_TOME);
        if (!m) return null;
        const nom = base.slice(0, m.index).replace(/[\s._-]+$/, '').trim();
        // Un « nom de série » d'un seul caractère vient presque toujours d'une
        // fausse détection (« 1 - 2 »). On préfère ne pas regrouper.
        if (nom.length < 2) return null;
        return { nom, tome: parseInt(m[1], 10) };
    }

    /** « 3 » devient « 03 », « 3.5 » devient « 03.5 » : les fichiers se rangent dans l'ordre. */
    function rang(v, chiffres = 2) {
        const m = String(v ?? '').trim().match(/^0*(\d+)(?:[.,](\d+))?$/);
        return m ? m[1].padStart(chiffres, '0') + (m[2] ? '.' + m[2] : '') : String(v ?? '').trim();
    }

    /** Ce que le gabarit peut employer pour un fichier. */
    function champs(it, chiffres) {
        const m = it.meta || {};
        const devine = cleSerie(it.title);
        const declare = String(m.tome || m.numero || '').trim();
        return {
            série: m.serie || (devine ? devine.nom : ''),
            tome: rang(declare || (devine ? devine.tome : ''), chiffres),
            titre: m.titre || it.title || '',
            auteur: (m.auteurs || [])[0] || '',
            année: m.annee ? String(m.annee) : '',
        };
    }

    /** Un nom que Windows, macOS, Linux et Android acceptent tous. */
    function nomSur(s) {
        const n = String(s).normalize('NFC')
            .replace(/[\u0000-\u001f\u007f]/g, ' ')
            .replace(/\s*[:]\s*/g, ' - ')
            .replace(/[\\/<>"|?*]/g, ' ')
            .replace(/\s+/g, ' ').trim()
            .replace(/^[. ]+/, '').replace(/[. ]+$/, '')
            .slice(0, 150).trim();
        return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(n) ? n + '_' : n;
    }

    /**
     * Applique un gabarit. Rend [{ it, nom, manque }] : `manque` nomme
     * l'information absente, et le fichier garde alors son titre actuel.
     * Deux fichiers n'ont jamais le même nom.
     */
    function noms(items, gabarit) {
        const chiffres = Math.max(2, ...items.map((it) => String(parseInt(champs(it, 1).tome, 10) || 0).length));
        const pris = new Set();
        return items.map((it) => {
            const c = champs(it, chiffres);
            let manque = null;
            const brut = String(gabarit || '').replace(/\{([^{}]+)\}/g, (tout, k) => {
                const cle = Object.keys(c).find((x) => sansAccent(x) === sansAccent(k));
                if (!cle) { manque = manque || tout; return ''; }
                if (!c[cle]) manque = manque || cle;
                return c[cle];
            });
            let nom = manque ? '' : nomSur(brut);
            if (!nom && !manque) manque = 'nom';
            if (manque) nom = nomSur(it.title || '') || 'Sans titre';
            const base = nom, type = it.type;
            for (let n = 2; pris.has((nom + '.' + type).toLowerCase()); n++) nom = `${base} (${n})`;
            pris.add((nom + '.' + type).toLowerCase());
            return { it, nom, manque };
        });
    }
    const sansAccent = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

    // ── Lire le fichier, où qu'il soit ───────────────────────
    async function contenu(it) {
        if (window.INKO_AUTONOME && window.INKO_FICHIERS_LOCAUX) return new Blob([await window.INKO_FICHIERS_LOCAUX.contenu(it.id)]);
        const r = await fetch(API.local.fileUrl(it.id), { credentials: 'include', headers: API.token ? { Authorization: 'Bearer ' + API.token } : {} });
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `Le serveur a répondu ${r.status}.`);
        return r.blob();
    }
    function telecharger(nom, blob) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = nom;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
    }
    async function ecrireDans(dossier, nom, blob) {
        const f = await dossier.getFileHandle(nom, { create: true });
        const w = await f.createWritable();
        await w.write(blob);
        await w.close();
    }

    /** Exporte les fichiers un par un ; rend { faits, rates: [titre] }. */
    async function exporter(lignes, { surAvance, dossier } = {}) {
        const rates = [];
        let faits = 0;
        for (const [i, l] of lignes.entries()) {
            surAvance?.(i + 1, lignes.length);
            const nom = `${l.nom}.${EXTENSIONS[l.it.type] || 'cbz'}`;
            try {
                const blob = await contenu(l.it);
                if (dossier) await ecrireDans(dossier, nom, blob); else telecharger(nom, blob);
                faits++;
            } catch (e) { rates.push(l.it.title); window.MH?.err?.('import-lot.js', e); }
        }
        return { faits, rates };
    }

    // ── La feuille ───────────────────────────────────────────
    function ouvrir(items, { surChangement } = {}) {
        const MH = window.MH;
        let gabarit = window.Storage?.getPref?.('gabaritFichiers') || GABARITS[0][0];
        const choisis = new Set(items.map((it) => String(it.id)));
        const corps = document.createElement('div');
        corps.className = 'im-lot';
        corps.innerHTML = MH.html`
            <label class="im-fiche-champ"><span>Format du nom</span>
                <input class="set-input" id="imLotGabarit" autocomplete="off" spellcheck="false" value="${gabarit}">
                <small>À employer : {série}, {tome}, {titre}, {auteur}, {année}.</small></label>
            <div class="im-lot-exemples" role="group" aria-label="Formats courants">
                ${GABARITS.map(([g, l]) => MH.html`<button type="button" class="btn btn-secondary btn-sm" data-gabarit="${g}">${l}</button>`)}</div>
            <div class="im-lot-tete"><label><input type="checkbox" id="imLotTout" checked> Tout choisir</label>
                <span id="imLotCompte" role="status"></span></div>
            <ul class="im-lot-liste" id="imLotListe"></ul>`;
        const $ = (id) => corps.querySelector('#' + id);
        const selection = () => noms(items.filter((it) => choisis.has(String(it.id))), $('imLotGabarit').value);

        function peindre() {
            const parId = new Map(selection().map((l) => [String(l.it.id), l]));
            $('imLotListe').innerHTML = MH.html`${items.map((it) => {
                const l = parId.get(String(it.id));
                const suite = !l ? 'Non choisi' : l.manque ? `Titre gardé, ${l.manque.startsWith('{') ? `${l.manque} n’existe pas` : `il manque : ${l.manque}`}` : l.nom === it.title ? 'Déjà à ce format' : `→ ${l.nom}`;
                return MH.html`<li><label><input type="checkbox" data-id="${it.id}" ${l ? 'checked' : ''}>
                    <span><span class="im-lot-avant">${it.title}</span><span class="im-lot-apres">${suite}</span></span></label></li>`;
            })}`;
            const n = choisis.size;
            $('imLotCompte').textContent = `${n} fichier${n > 1 ? 's' : ''} choisi${n > 1 ? 's' : ''}`;
            $('imLotTout').checked = n === items.length;
            $('imLotTout').indeterminate = n > 0 && n < items.length;
        }
        corps.addEventListener('change', (e) => {
            const id = e.target.dataset?.id;
            if (e.target.id === 'imLotTout') { choisis.clear(); if (e.target.checked) items.forEach((it) => choisis.add(String(it.id))); }
            else if (id) { if (e.target.checked) choisis.add(id); else choisis.delete(id); }
            else return;
            peindre();
            if (id) corps.querySelector(`[data-id="${CSS.escape(id)}"]`)?.focus();
        });
        $('imLotGabarit').addEventListener('input', peindre);
        corps.querySelector('.im-lot-exemples').addEventListener('click', (e) => {
            const b = e.target.closest('[data-gabarit]');
            if (b) { $('imLotGabarit').value = b.dataset.gabarit; peindre(); }
        });
        peindre();

        let occupe = false;
        const dire = (t) => { $('imLotCompte').textContent = t; };
        const retenir = () => window.Storage?.setPref?.('gabaritFichiers', $('imLotGabarit').value.trim());

        async function renommer(f) {
            if (occupe) return;
            const lignes = selection().filter((l) => !l.manque && l.nom !== l.it.title);
            if (!lignes.length) { dire('Rien à renommer avec ce format.'); return; }
            occupe = true; retenir();
            const faits = [];
            for (const [i, l] of lignes.entries()) {
                dire(`Renommage ${i + 1} sur ${lignes.length}…`);
                try { await API.local.modifier(l.it.id, { title: l.nom }); faits.push(l.it); }
                catch (e) { MH.toastErreur(e); break; }
            }
            occupe = false;
            f.fermer();
            surChangement?.();
            const s = faits.length > 1 ? 's' : '';
            if (faits.length) MH.annuler(`${faits.length} fichier${s} renommé${s}`, { surAnnulation: async () => {
                for (const it of faits) await API.local.modifier(it.id, { title: it.title });
                surChangement?.();
            } });
        }

        async function lancerExport(f) {
            if (occupe) return;
            const lignes = selection();
            if (!lignes.length) { dire('Choisis au moins un fichier.'); return; }
            let dossier = null;
            if (window.showDirectoryPicker) {
                try { dossier = await window.showDirectoryPicker({ mode: 'readwrite' }); }
                catch (e) { if (e.name === 'AbortError') return; }   // refusé pour une autre raison : on télécharge
            }
            occupe = true; retenir();
            const r = await exporter(lignes, { dossier, surAvance: (i, n) => dire(`Export ${i} sur ${n}…`) });
            occupe = false;
            if (r.rates.length) { dire(`${r.faits} exporté${r.faits > 1 ? 's' : ''}, ${r.rates.length} impossible${r.rates.length > 1 ? 's' : ''} : ${r.rates.slice(0, 3).join(', ')}`); return; }
            f.fermer();
            MH.toast?.(`${r.faits} fichier${r.faits > 1 ? 's' : ''} exporté${r.faits > 1 ? 's' : ''}`, 'success');
        }

        return MH.feuille({
            titre: 'Exporter ou renommer', hauteur: 'edition', contenu: corps,
            actions: [{ libelle: 'Renommer', onClick: renommer }, { libelle: 'Exporter', principal: true, onClick: lancerExport }],
        });
    }

    window.MH.importLot = { cleSerie, rang, champs, nomSur, noms, exporter, ouvrir, GABARITS };
})();
