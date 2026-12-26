// parametres-sauvegardes.js — les sauvegardes : copie de l’appareil, copies du hub et leur vérification
window.MHParametres = window.MHParametres || {};
window.MHParametres.sauvegardes = function (L) {
    'use strict';
    const MH = window.MH, API = window.API;

    // ── FILE HORS-LIGNE (audit AMEL-79) ─────────────────────
    function renderFileSync() {
        const carte = document.getElementById('syncCard');
        const liste = document.getElementById('syncList');
        const sous  = document.getElementById('syncSub');
        if (!carte || !liste || !API.offlineQueue) return;
        const q = API.offlineQueue();
        // Rien en attente = rien a dire. Une carte « 0 action » ferait croire
        // a un probleme la ou tout va bien.
        if (!q.length) { carte.hidden = true; return; }
        carte.hidden = false;
        if (sous) {
            sous.textContent = navigator.onLine
                ? `${q.length} action(s) en attente d'envoi.`
                : `${q.length} action(s) gardées hors-ligne : elles partiront au retour du réseau.`;
        }
        liste.innerHTML = q.slice(0, 20).map(e => `
            <div class="set-row">
                <div>
                    <div class="set-row-label">${MH.esc(e.label)}</div>
                    <div class="set-row-desc">${MH.esc(L.ilYA(e.at))}</div>
                </div>
            </div>`).join('');

        const b = document.getElementById('btnFlushSync');
        if (b && !b.dataset.lie) {
            b.dataset.lie = '1';
            b.addEventListener('click', async () => {
                if (!navigator.onLine) { L.toast('Toujours hors-ligne'); return; }
                b.disabled = true;
                try { await API.flushOffline(); } finally { b.disabled = false; renderFileSync(); }
            });
        }
    }

    // ── SAUVEGARDES (audit AMEL-73) ─────────────────────────
    // Restauration en trois temps : voir ce qui existe, previsualiser CE QUI
    // VA ENTRER, puis confirmer. Un bouton « restaurer » sans apercu demande
    // de faire confiance a un nom de fichier.
    // FEA-03 : avant quoi un instantané a été pris. Après un retrait
    // malheureux, c'est « avant un retrait en lot » qu'on cherche.
    const AVANT_SAUVEGARDE = {
        retrait: 'avant un retrait en lot', restauration: 'avant une restauration',
        import: 'avant un import', maj: 'avant une mise à jour', migration: 'avant une migration de la base',
        retour: 'avant un retour en arrière',
    };
    // Ce que la restauration CHANGERAIT, pas seulement ce que le fichier contient.
    function phraseRetour(p) {
        const r = p.retour;
        if (!r) return null;   // serveur antérieur à FEA-03
        if (!r.favorites && !r.readChapters) return '';
        const morceaux = [];
        if (r.favorites) {
            const noms = (r.apercu || []).map(t => `« ${t} »`).join(', ');
            const reste = r.favorites - (r.apercu || []).length;
            morceaux.push(`${r.favorites} série(s) de retour${noms ? ' : ' + noms : ''}${reste > 0 ? ` et ${reste} autre(s)` : ''}`);
        }
        if (r.readChapters) morceaux.push(`${r.readChapters} chapitre(s) de nouveau marqué(s) lu(s)`);
        return morceaux.join(' ; ') + '.';
    }
    // SAU-08 : revenir à un jour précis enlève aussi : on nomme ce qui part.
    function phraseDepart(d) {
        const morceaux = [];
        if (d.favorites) {
            const reste = d.favorites - (d.apercu || []).length;
            morceaux.push(`${d.favorites} série(s) ajoutée(s) depuis, retirée(s) : ${(d.apercu || []).map(t => `« ${t} »`).join(', ')}${reste > 0 ? ` et ${reste} autre(s)` : ''}`);
        }
        if (d.modifiees) morceaux.push(`${d.modifiees} série(s) avec leur statut et leur catégorie d’alors`);
        return morceaux.length ? morceaux.join(' ; ') + '.' : '';
    }
    window.MH._phraseDepart = phraseDepart;
    window.MH._phraseRetour = phraseRetour;   // exposé pour les tests

    // SAU-05 : la carte reste visible pour qui peut sauvegarder, même sans aucune copie.
    function brancherSauvegarde(carte) {
        const b = document.getElementById('btnSauvegarder');
        if (!b || (API.user?.role !== 'admin' && !API.user?.local)) return;
        b.hidden = false; carte.hidden = false;
        b.onclick = async () => {
            b.disabled = true;
            try { await API.me.backupCreer(); MH.toast?.('Sauvegarde faite'); await renderBackups(); } catch (e) { MH.toastErreur(e); }
            b.disabled = false;
        };
    }

    // SAU-11 : ce que dit la dernière restauration à blanc de chaque fichier.
    function etatVerification(v) {
        if (!v) return ' · <span class="bk-verif">pas encore vérifiée</span>';
        return v.ok ? ` · <span class="bk-verif ok">vérifiée ${MH.esc(MH.date ? MH.date(v.le) : String(v.le).slice(0, 10))}</span>`
            : ` · <span class="bk-verif ko">ne se restaure pas entièrement</span>`;
    }
    function detailVerification(r) {
        const p = (r.problemes || [])[0];
        if (!p) return 'vérification incomplète';
        if (p.erreur) return (p.compte ? p.compte + ' : ' : '') + p.erreur;
        const e = (p.ecarts || [])[0];
        return e ? `${p.compte} : table ${e.table}, ${e.relu} ligne(s) revenue(s) sur ${e.attendu}` : 'écart inconnu';
    }

    async function renderBackups() {
        const carte = document.getElementById('backupCard');
        const liste = document.getElementById('backupList');
        const sous  = document.getElementById('backupSub');
        if (!carte || !liste) return;
        let d;
        try { d = await API.me.backups(); } catch (e) { return; }
        if (!d || !Array.isArray(d.items)) return;
        brancherSauvegarde(carte);
        if (!d.items.length) return;   // ROB-03   // rien a montrer : une section vide n'informe pas
        carte.hidden = false;

        if (sous) {
            sous.textContent = d.surAppareil ? 'Une copie par jour, gardée sur cet appareil. Désinstaller Inko les efface : exporte ta bibliothèque pour la garder ailleurs.' : `${d.items.length} sauvegarde(s) · ${d.encrypted ? 'chiffrées (AES-256-GCM)' : 'en clair sur le disque'}`
                + ` · dossier ${d.directory}`;
        }
        if (d.surAppareil) carte.querySelector('p.sub').textContent = 'Les fichiers que tu as importés (EPUB, CBZ, PDF) ne sont pas dans ces copies.';
        liste.innerHTML = d.items.map(b => `
            <div class="set-row" data-bk="${MH.esc(b.file)}">
                <div>
                    <div class="set-row-label">${MH.esc(new Date(b.at).toLocaleString((typeof MH !== 'undefined' && MH.locale ? MH.locale() : 'fr-FR')))}${b.encrypted ? ' · chiffree' : ''}${AVANT_SAUVEGARDE[b.avant] ? ` <span class="bk-avant">${MH.esc(AVANT_SAUVEGARDE[b.avant])}</span>` : ''}</div>
                    <div class="set-row-desc">${d.surAppareil ? '' : MH.esc(b.file) + ' · '}${Math.max(1, Math.round(b.size / 1024))} Ko${d.surAppareil ? '' : etatVerification(b.verification)}</div>
                </div>
                <div class="bk-actions">
                    ${API.user?.role === 'admin' ? `<button class="btn btn-ghost btn-sm" data-bk-verif="${MH.esc(b.file)}">Vérifier</button>` : ''}
                    <button class="btn btn-ghost btn-sm" data-bk-revenir="${MH.esc(b.file)}" data-enc="${b.encrypted ? '1' : ''}">Revenir à ce jour</button>
                    <button class="btn btn-secondary btn-sm" data-bk-restore="${MH.esc(b.file)}" data-enc="${b.encrypted ? '1' : ''}">Restaurer</button>
                </div>
            </div>`).join('');

        // SAU-11 : relire et restaurer à blanc, à la demande (administrateur).
        liste.querySelectorAll('[data-bk-verif]').forEach(b => {
            b.addEventListener('click', async () => {
                b.disabled = true;
                const avant = b.textContent;
                b.textContent = 'Vérification…';
                try {
                    const r = await API.me.backupVerifier(b.dataset.bkVerif);
                    L.toast(r.ok ? `Sauvegarde relue et restaurée à blanc : ${r.comptes} compte(s), ${r.lignes} ligne(s), tout est revenu.`
                        : `Problème : ${detailVerification(r)}`, r.ok ? 4500 : 9000);
                    renderBackups();
                } catch (e) { MH.toastErreur(e); }
                finally { b.disabled = false; b.textContent = avant; }
            });
        });

        // SAU-08 : la bibliothèque redevient exactement celle de ce jour-là.
        liste.querySelectorAll('[data-bk-revenir]').forEach(b => {
            b.addEventListener('click', async () => {
                const file = b.dataset.bkRevenir;
                let phrase = null;
                if (b.dataset.enc) {
                    phrase = await MH.prompt('Cette sauvegarde est chiffrée.', {
                        title: 'Phrase secrète', placeholder: 'BACKUP_PASSPHRASE', okText: 'Continuer' });
                    if (phrase === null) return;
                }
                b.disabled = true;
                try {
                    const p = await API.me.backupPreview(file, phrase);
                    if (!p.depart) { L.toast('Cette sauvegarde est trop ancienne pour revenir en arrière. « Restaurer » reste possible.', 5000); return; }
                    const change = [phraseRetour(p), phraseDepart(p.depart)].filter(Boolean).join(' ');
                    const ok = await MH.confirm(`Revenir à ta bibliothèque du ${MH.date(p.createdAt || Date.now())} ?`, {
                        okText: 'Revenir à ce jour', danger: true,
                        message: `${change || 'Les séries sont les mêmes ; la progression, les notes et les signets reviendront à ce jour.'} `
                            + 'Séries, progression, chapitres lus, notes et signets seront ceux de ce jour. '
                            + 'Ta bibliothèque d’aujourd’hui est sauvegardée avant : tu pourras y revenir de la même façon.' });
                    if (!ok) return;
                    await API.me.backupRevenir(file, phrase);
                    L.toast('Ta bibliothèque est revenue à ce jour. Celle d’avant est dans la liste.', 6000);
                    renderBackups();
                } catch (e) { MH.toastErreur(e); }
                finally { b.disabled = false; }
            });
        });

        liste.querySelectorAll('[data-bk-restore]').forEach(b => {
            b.addEventListener('click', async () => {
                const file = b.dataset.bkRestore;
                let phrase = null;
                if (b.dataset.enc) {
                    phrase = await MH.prompt('Cette sauvegarde est chiffree.', {
                        title: 'Phrase secrète', placeholder: 'BACKUP_PASSPHRASE', okText: 'Continuer' });
                    if (phrase === null) return;
                }
                b.disabled = true;
                try {
                    const p = await API.me.backupPreview(file, phrase);
                    const retour = phraseRetour(p);
                    if (retour === '') {
                        L.toast('Rien ne reviendrait : tout ce que contient cette sauvegarde est déjà dans ta bibliothèque.', 5000);
                        return;
                    }
                    const ok = await MH.confirm(
                        `Restaurer ta sauvegarde du ${MH.date(p.createdAt || Date.now())} ?`,
                        { okText: 'Restaurer',
                            message: (retour ? retour + ' ' : '')
                                + (p.actuel ? `Tu as aujourd'hui ${p.actuel.favorites} série(s) suivie(s). ` : '')
                                + `Elle contient ${p.mine.favorites} favori(s), ${p.mine.readChapters} chapitre(s) lu(s), `
                                + `${p.mine.progress} progression(s), ${p.mine.ratings} note(s), ${p.mine.lists} liste(s). `
                                + "La restauration FUSIONNE : rien de ce que tu as aujourd'hui ne sera supprimé." });
                    if (!ok) return;
                    const r = await API.me.backupRestore(file, phrase);
                    const n = r.imported || {};
                    // DAT-14 : l'état d'avant a été photographié ; on le dit, c'est le filet.
                    L.toast(`Restauré : ${n.favorites || 0} favoris, ${n.readChapters || 0} chapitres lus`
                        + (r.sauvegarde ? ' · état précédent sauvegardé (voir la liste ci-dessus)' : ''), r.sauvegarde ? 6000 : 3500); if (r.sauvegarde) renderBackups();
                } catch (e) { MH.toastErreur(e); }
                finally { b.disabled = false; }
            });
        });
    }

    return { renderBackups, renderFileSync };
};
