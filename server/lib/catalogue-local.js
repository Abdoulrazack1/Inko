// ============================================================
// lib/catalogue-local.js — les titres de Gutenberg, sur place
// ------------------------------------------------------------
// FEA-10 : chercher un livre demandait à chaque fois un aller-retour vers
// Gutendex, souvent lent, parfois muet. Project Gutenberg publie son
// catalogue complet dans un flux officiel, prévu pour cet usage. À la
// demande de l'administrateur, on en garde une copie réduite (numéro,
// langue, titre, auteurs, sujets) : la recherche devient immédiate et
// marche sans réseau. Ouvrir un livre, elle, demande toujours la source.
//
// Rien n'est téléchargé sans ce geste.
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { Readable, Transform } = require('stream');
const { dossierDonnees } = require('./dossiers');

const FLUX = 'https://www.gutenberg.org/cache/epub/feeds/pg_catalog.csv.gz';
const AGENT = 'Inko (+https://github.com/Abdoulrazack1/Inko)';
// Le flux pèse 5,6 Mo, 21 Mo une fois ouvert (décembre 2026).
const MAX_OCTETS = 100 * 1024 * 1024;
const DELAI_MS = 120_000;
// Sous ce nombre, le flux a changé de forme ou s'est coupé : on garde l'ancien.
const MIN_LIVRES = 10_000;
const REPOS_MS = 10 * 60_000;

// Les sources servies par ce catalogue, et la langue à laquelle elles se limitent.
const SOURCES = { gutenberg: null, 'gutenberg-fr': 'fr' };

const dossier = () => dossierDonnees('catalogues', 'INKO_CATALOGUES_DIR');
const fichier = () => path.join(dossier(), 'gutenberg.json');

const plat = (t) => String(t).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Lit du CSV morceau par morceau (guillemets doublés, retours à la ligne dans un champ). */
function lecteurCsv(surLigne) {
    let champ = '', ligne = [], cite = false, guillemet = false;
    const finChamp = () => { ligne.push(champ); champ = ''; };
    const finLigne = () => { finChamp(); if (ligne.length > 1) surLigne(ligne); ligne = []; };
    return {
        lire(texte) {
            for (const c of texte) {
                if (guillemet) {                         // un « " » vient d'être lu dans un champ cité
                    guillemet = false;
                    if (c === '"') { champ += '"'; continue; }
                    cite = false;
                }
                if (cite) { if (c === '"') guillemet = true; else champ += c; }
                else if (c === '"' && !champ) cite = true;
                else if (c === ',') finChamp();
                else if (c === '\n') finLigne();
                else if (c !== '\r') champ += c;
            }
        },
        finir() { if (champ || ligne.length) finLigne(); },
    };
}

/** « Hugo, Victor, 1802-1885; Autre, Nom [Translator] » → « Hugo, Victor, Autre, Nom » */
function auteurs(brut) {
    const dates = /,\s*(\d{1,4}\??( BCE)?)?\s*-\s*(\d{1,4}\??( BCE)?)?\s*$/;
    return String(brut).split(';')
        .map(a => a.replace(/\[[^\]]*\]/g, '').trim().replace(dates, '').trim())
        .filter(Boolean).slice(0, 4).join(', ');
}

/** Transforme le flux CSV en liste réduite : [id, langues, titre, auteurs, sujets]. */
async function reduire(flux) {
    const livres = [];
    let col = null;
    const csv = lecteurCsv((l) => {
        if (!col) {
            col = Object.fromEntries(l.map((n, i) => [n.trim().replace(/^﻿/, ''), i]));
            if (['Text#', 'Type', 'Title', 'Language'].some(n => !(n in col))) throw new Error('catalogue Gutenberg : colonnes inattendues');
            return;
        }
        const id = l[col['Text#']];
        if (l[col.Type] !== 'Text' || !/^\d+$/.test(id)) return;       // ni audio ni image
        livres.push([
            id,
            (l[col.Language] || '').split(';').map(x => x.trim()).filter(Boolean).join(','),
            (l[col.Title] || '').replace(/\s+/g, ' ').trim() || 'Sans titre',
            auteurs(l[col.Authors] || ''),
            (l[col.Subjects] || '').split(';').map(s => s.trim()).filter(Boolean).slice(0, 4).join(' · '),
        ]);
    });
    const decode = new TextDecoder();
    for await (const morceau of flux) csv.lire(decode.decode(morceau, { stream: true }));
    csv.lire(decode.decode());
    csv.finir();
    return livres;
}

/** Arrête la lecture au-delà de `max` octets. */
function borne(max) {
    let recu = 0;
    return new Transform({
        transform(m, _e, suite) {
            recu += m.length;
            if (recu > max) suite(new Error('catalogue Gutenberg : trop volumineux'));
            else suite(null, m);
        },
    });
}

let enCours = null;
/** Télécharge et remplace le catalogue. Deux demandes simultanées n'en font qu'une. */
function telecharger({ demander = fetch, min = MIN_LIVRES, max = MAX_OCTETS } = {}) {
    enCours ??= (async () => {
        const r = await demander(FLUX, { headers: { 'User-Agent': AGENT }, signal: AbortSignal.timeout(DELAI_MS) });
        if (!r.ok || !r.body) throw new Error('catalogue Gutenberg : réponse ' + r.status);
        const source = Readable.fromWeb(r.body), ouvert = zlib.createGunzip(), limite = borne(max);
        source.on('error', (e) => ouvert.destroy(e));
        ouvert.on('error', (e) => limite.destroy(e));
        const livres = await reduire(source.pipe(ouvert).pipe(limite));
        if (livres.length < min) throw new Error(`catalogue Gutenberg incomplet (${livres.length} livres)`);
        fs.mkdirSync(dossier(), { recursive: true });
        // Écrit à côté puis renommé : une coupure laisse l'ancien intact.
        const tmp = fichier() + '.tmp';
        fs.writeFileSync(tmp, JSON.stringify({ date: new Date().toISOString(), livres }));
        fs.renameSync(tmp, fichier());
        oublier();
        return etat();
    })().finally(() => { enCours = null; });
    return enCours;
}

let charge = null, repos = null;
function oublier() { charge = null; clearTimeout(repos); }

function lire() {
    // Une vingtaine de mégaoctets : rendus quand plus personne ne cherche.
    clearTimeout(repos);
    repos = setTimeout(oublier, REPOS_MS);
    repos.unref();
    if (charge) return charge;
    charge = { date: null, livres: [], cles: [] };
    try {
        const { date, livres } = JSON.parse(fs.readFileSync(fichier(), 'utf8'));
        charge = { date, livres, cles: livres.map(l => plat(l[2] + ' ' + l[3])) };
    } catch (e) {
        if (e.code !== 'ENOENT') console.warn('[catalogue] Gutenberg illisible, ignoré :', e.message);
    }
    return charge;
}

function etat() {
    const { date, livres } = lire();
    return date
        ? { present: true, date, titres: livres.length, octets: fs.statSync(fichier()).size }
        : { present: false };
}

function supprimer() { fs.rmSync(fichier(), { force: true }); oublier(); return etat(); }

/** Même forme que les résultats des extensions Gutenberg. */
function enSerie([id, langues, title, author, sujets]) {
    const cover = `https://www.gutenberg.org/cache/epub/${id}/pg${id}.cover.medium.jpg`;
    return {
        id, title, titleAlt: '', author, description: sujets, status: 'completed',
        year: null, demographic: null, tags: sujets ? sujets.split(' · ') : [],
        cover, coverLarge: cover, coverThumb: cover, contentRating: 'safe',
        langs: langues.split(',').filter(Boolean),
    };
}

/**
 * Cherche dans le catalogue local. `null` quand il n'a pas de réponse (autre
 * source, pas de catalogue, aucun titre) : c'est alors à la source de répondre.
 */
function chercher(source, /** @type {any} */ { q, limit = 12, offset = 0 } = {}) {
    if (!Object.hasOwn(SOURCES, source) || !q) return null;
    const mots = plat(q).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    if (!mots.length) return null;
    const langue = SOURCES[source];
    const { livres, cles } = lire();
    const phrase = mots.join(' ');
    const trouves = [];
    for (let i = 0; i < livres.length; i++) {
        if (langue && !livres[i][1].split(',').includes(langue)) continue;
        if (!mots.every(m => cles[i].includes(m))) continue;
        // Le titre exact, puis ce qui commence pareil, puis le reste ; à
        // égalité, le plus petit numéro (souvent l'édition la plus connue).
        const titre = plat(livres[i][2]).split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(' ');
        trouves.push([titre === phrase ? 0 : titre.startsWith(phrase) ? 1 : 2, i]);
    }
    if (!trouves.length) return null;
    trouves.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const de = +offset || 0;
    return { total: trouves.length, local: true, results: trouves.slice(de, de + (+limit || 12)).map(([, i]) => enSerie(livres[i])) };
}

module.exports = { telecharger, supprimer, etat, chercher, _internes: { lecteurCsv, auteurs, oublier } };
