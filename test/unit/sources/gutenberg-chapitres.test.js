// M41 : un livre de Gutenberg se lit chapitre par chapitre. Sans réseau : les
// textes imitent la mise en page de vrais fichiers (table des matières, titres
// sur deux paragraphes, numéros seuls, livres sans titres).
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const LES_DEUX = ['gutenberg', 'gutenberg-fr'];
const fichier = (id) => path.join(__dirname, '..', '..', '..', 'extensions-community', id, 'index.js');
const prose = (n, mot = 'Il marchait') => Array.from({ length: n }, (_, i) => `${mot} le long du quai numéro ${i}, sans se presser, et regardait les bateaux rentrer au port avant la nuit.`).join('\n\n');

/** Ouvre un livre par l'extension, avec ce texte pour toute réponse du site. */
async function avecLivre(id, texte, suite, encodage = 'utf8') {
    const vrai = cp.execFile, demandes = [];
    cp.execFile = (cmd, args, o, cb) => {
        const url = args[args.length - 1];
        demandes.push(url);
        cb(null, url.includes('gutendex') ? JSON.stringify({ id: 7, title: 'Le Livre', formats: {} })
            : Buffer.from(`The Project Gutenberg eBook\n\nTitle: Le\n Livre\n\nCharacter set encoding: ${encodage === 'utf8' ? 'UTF-8' : 'ISO-8859-1'}\n\n*** START OF THE PROJECT GUTENBERG EBOOK LE LIVRE ***\n\n${texte}\n\n*** END OF THE PROJECT GUTENBERG EBOOK LE LIVRE ***\n\nLICENCE`.replace(/\n/g, '\r\n'), encodage));
    };
    try {
        delete require.cache[fichier(id)];
        return await suite(require(fichier(id)), demandes);
    } finally { cp.execFile = vrai; delete require.cache[fichier(id)]; }
}
const titres = (texte) => avecLivre('gutenberg', texte, async (x) => (await x.getChapters('7')).results.map((c) => c.title));

test('les deux sources découpent avec le même code', () => {
    const bloc = (id) => /\/\/ ── Découper un livre[\s\S]*?\/\/ ── Fin du découpage/.exec(fs.readFileSync(fichier(id), 'utf8').replace(/\r\n/g, '\n'))[0];
    assert.equal(bloc('gutenberg'), bloc('gutenberg-fr'));
});

test('sommaire, chapitres et ancien « livre complet », un seul téléchargement', async () => {
    const texte = `CONTENTS\n\nCHAPTER I. Le départ\nCHAPTER II. La mer\nCHAPTER III. Le retour\n\nCHAPTER I. Le départ\n\n${prose(5)}\n\nCHAPTER II. La mer\n\n${prose(5, 'Elle nageait')}\n\nCHAPTER III. Le retour\n\n${prose(5)}`;
    for (const id of LES_DEUX) {
        await avecLivre(id, texte, async (x, demandes) => {
            const r = await x.getChapters('7');
            assert.deepEqual(r.results.map((c) => [c.id, c.chapter, c.title]), [['7:1', 1, 'CHAPTER I. Le départ'], ['7:2', 2, 'CHAPTER II. La mer'], ['7:3', 3, 'CHAPTER III. Le retour']]);
            const deux = await x.getText('7:2');
            assert.match(deux.content, /Elle nageait/);
            assert.doesNotMatch(deux.content, /Il marchait|LICENCE|Project Gutenberg/);
            const tout = await x.getText('7:full');
            assert.equal(tout.title, 'Le Livre');
            assert.match(tout.content, /Elle nageait[\s\S]*Il marchait/);
            await assert.rejects(x.getText('7:4'), /introuvable/);
            await assert.rejects(x.getText('7:0'), /introuvable/);
            assert.equal(demandes.length, 1, 'ni second téléchargement, ni Gutendex (C51)');
        });
    }
});

test('parties et numéros seuls : « Première partie · II », la table des matières écartée', async () => {
    const corps = ['PREMIÈRE PARTIE', 'DEUXIÈME PARTIE'].map((p) => `${p}\n\n` + ['I', 'II', 'III'].map((n) => `${n}\n\n${prose(4)}`).join('\n\n')).join('\n\n');
    assert.deepEqual(await titres(`TABLE\n\nPREMIÈRE PARTIE\nI\nII\nIII\nDEUXIÈME PARTIE\nI\nII\nIII\n\n${corps}`),
        ['PREMIÈRE PARTIE · I', 'PREMIÈRE PARTIE · II', 'PREMIÈRE PARTIE · III', 'DEUXIÈME PARTIE · I', 'DEUXIÈME PARTIE · II', 'DEUXIÈME PARTIE · III']);
});

test('un titre par paragraphe dans la table, et le nom du chapitre sous son numéro', async () => {
    const noms = ['Un juste', 'La chute', 'En chemin'];
    const table = noms.map((_, i) => `Chapitre ${i + 1}`).join('\n\n');
    assert.deepEqual(await titres(`${table}\n\n${noms.map((n, i) => `Chapitre ${i + 1}\n\n${n}\n\n${prose(4)}`).join('\n\n')}`),
        ['Chapitre 1 · Un juste', 'Chapitre 2 · La chute', 'Chapitre 3 · En chemin']);
});

test('« I said… » n’est pas un titre ; sans titres, un long livre se coupe en parties', async () => {
    const texte = Array.from({ length: 900 }, (_, i) => (i % 3 ? `Il marchait le long du quai numéro ${i}, sans se presser, et regardait les bateaux rentrer.` : 'I said nothing.')).join('\n\n');
    const t = await titres(texte);
    assert.ok(t.length >= 2 && t.every((x, i) => x === `Partie ${i + 1} sur ${t.length}`), t.join(' | '));
    assert.deepEqual(await titres(prose(6)), ['Livre complet']);
});

test('rien ne se perd au découpage, accents d’un vieux fichier compris', async () => {
    const texte = `Dédicace à ma mère.\n\n${['I', 'II', 'III', 'IV'].map((n) => `${n}\n\nOÙ L'ON VOIT LA MER\n\n${prose(4)}`).join('\n\n')}`;
    await avecLivre('gutenberg-fr', texte, async (x) => {
        const nu = (h) => h.replace(/<[^>]+>|\s/g, '');
        const { results } = await x.getChapters('7');
        const morceaux = [];
        for (const c of results) morceaux.push((await x.getText(c.id)).content);
        assert.equal(results.length, 4);
        assert.equal(nu(morceaux.join('')), nu((await x.getText('7:full')).content));
        assert.match(morceaux[0], /Dédicace à ma mère/);
    }, 'latin1');
});

test('C48 : les lignes coupées à 70 signes se recollent, les vers et les adresses restent', async () => {
    const roman = 'Il marchait le long du quai sans se presser, et regardait les bateaux\nrentrer au port avant la nuit, pendant que les gens de la ville\nfermaient leurs volets.';
    const vers = 'Oui, je viens dans son temple adorer l’Éternel sans détour ni remords ;\nJe viens, selon l’usage antique et solennel, au milieu de la foule en deuil,\nCélébrer avec vous la fameuse journée.';
    const adresse = 'À Monsieur le directeur du port,\nquai des Brumes,\nau Havre.';
    for (const id of LES_DEUX) {
        await avecLivre(id, [roman, vers, adresse].join('\n\n'), async (x) => {
            const p = (await x.getText('7:full')).content.split('</p>');
            assert.doesNotMatch(p[0], /<br>/);
            assert.match(p[0], /les bateaux rentrer au port/);
            assert.equal(p[1].match(/<br>/g).length, 2, 'un vers garde sa ligne');
            assert.equal(p[2].match(/<br>/g).length, 2);
        });
    }
});

test('_l’italique_ de Gutenberg se voit, un tiret bas dans un mot reste', async () => {
    const texte = 'La ville s’appelle _Valdberghoff-trarbk-\ndikdorff_, près de <là>.\n\nLe fichier mon_livre_2 et la note __.\n\n_Tout un titre_\n\n' + 'Une phrase de remplissage. '.repeat(40);
    for (const id of LES_DEUX) await avecLivre(id, texte, async (x) => {
        const h = (await x.getText('7:full')).content;
        assert.match(h, /<em>Valdberghoff-trarbk-(?:<br>| )dikdorff<\/em>, près de &lt;là&gt;/);
        assert.match(h, /mon_livre_2 et la note __\./);
        assert.match(h, /<p><em>Tout un titre<\/em><\/p>/);
    });
});
