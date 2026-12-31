// livre-distant.js — un livre que le hub va chercher, rendu comme un fichier choisi sur le disque
//
// Deux chemins : une adresse donnée par le lecteur (PAGE-13), ou un fichier
// proposé par une source sur la fiche d'un livre. Sans PC, le téléphone va le
// chercher lui-même (import-adresse-seul.js).
(function () {
    'use strict';
    const entetes = (jeton) => (jeton ? { Authorization: 'Bearer ' + jeton } : {});

    /** `dire` reçoit l'avancée, de 0 à 1, quand le poids est annoncé. */
    async function lire(r, dire) {
        if (!r.ok) throw Object.assign(new Error((await r.json().catch(() => ({}))).error || 'Téléchargement impossible.'), { status: r.status });
        const nom = decodeURIComponent(r.headers.get('X-Nom-Fichier') || 'livre.epub'), poids = Number(r.headers.get('Content-Length')) || 0;
        if (!dire || !poids || !r.body) return new File([await r.blob()], nom);
        const lecteur = r.body.getReader(), morceaux = [];
        for (let recu = 0; ;) {
            const { done, value } = await lecteur.read();
            if (done) return new File(morceaux, nom);
            morceaux.push(value);
            dire(Math.min(1, (recu += value.length) / poids));
        }
    }

    const parAdresse = async ({ base, jeton, adresse, dire }) => lire(await fetch(base + '/library/import/adresse', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', ...entetes(jeton) }, body: JSON.stringify({ adresse }),
    }), dire);

    /** Un fichier d'une source. Seule une source du téléphone donne son adresse (`f.url`) : le hub garde les siennes. */
    async function prendre({ base, jeton, source, id, f, nom, dire }) {
        if (f.url) {
            await window.MH.charger('assets/js/import-adresse-seul.js');
            return new File([await window.InkoImportAdresse.prendre(f.url, dire)], nom);
        }
        const chemin = `/sources/${encodeURIComponent(source)}/mangas/${encodeURIComponent(id)}/files/${encodeURIComponent(f.id)}`;
        return lire(await fetch(base + chemin, { credentials: 'include', headers: entetes(jeton) }), dire);
    }

    window.InkoLivreDistant = { parAdresse, prendre };
})();
