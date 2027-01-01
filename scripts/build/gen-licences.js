#!/usr/bin/env node
// ============================================================
// gen-licences.js — Licences des composants livrés (audit DOC-05)
// ------------------------------------------------------------
// Chaque livraison (installeur, APK, image Docker) redistribue du code
// d'autrui, dont la licence demande de joindre son texte. Ce script écrit
// `assets/licences.txt` DANS LA COPIE LIVRÉE, à partir de ce qu'elle contient
// vraiment : rien n'est commité, donc rien ne peut être en retard d'une version.
//
//   node scripts/build/gen-licences.js --cible web|android|windows|linux|macos --sortie <fichier>
//
// Un composant inconnu ARRÊTE la construction : mieux vaut un build rouge
// qu'une bibliothèque livrée sans sa licence.
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const RACINE = path.resolve(__dirname, '..', '..');
const lire = (...p) => fs.readFileSync(path.join(...p), 'utf8').replace(/\r\n/g, '\n').trim();
const MIT = (droits) => `${droits}

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;

// Le texte Apache 2.0 est celui du projet, sans les avertissements ajoutés après.
const apache = () => lire(RACINE, 'LICENSE').split(/END OF TERMS AND CONDITIONS/)[0].trim() + '\n\nEND OF TERMS AND CONDITIONS';

// ── Copiées dans web/assets/vendor/ ─────────────────────────────
const VENDOR = {
    'qrcode.min.js': { nom: 'qrcode-generator 2.0.4', licence: 'MIT', url: 'https://github.com/kazuhikoarase/qrcode-generator', texte: () => MIT('Copyright (c) 2009 Kazuhiko Arase') },
    'three.min.js': { nom: 'three.js r147', licence: 'MIT', url: 'https://github.com/mrdoob/three.js', texte: () => MIT('Copyright 2010-2022 Three.js Authors') },
    'jszip.min.js': { nom: 'JSZip 3.10.1 (comprend pako, MIT)', licence: 'MIT, choisie parmi MIT ou GPLv3', url: 'https://github.com/Stuk/jszip', texte: () => MIT('Copyright (c) 2009-2016 Stuart Knightley, David Duponchel, Franz Buchinger, António Afonso') },
    // LEC-14 : les poids seuls ; le calcul est le nôtre (assets/js/agrandir-image.js).
    'anime4k/': { nom: 'Anime4K v3.2, poids du réseau « Upscale Denoise CNN x2 (VL) », tirés de anime4k-webgpu 1.0.0', licence: 'MIT', url: 'https://github.com/bloc97/Anime4K', texte: () => MIT('Copyright (c) 2019 bloc97\nCopyright (c) Anime4KWebBoost Team') },
    'pdf.min.js': { nom: 'PDF.js', licence: 'Apache-2.0', url: 'https://github.com/mozilla/pdf.js', texte: () => 'Copyright 2023 Mozilla Foundation\n\nTexte : voir « Apache License 2.0 » en fin de document.' },
    'pdf.worker.min.js': null,   // même composant que pdf.min.js
    // FMT-01 : décodeur d'archives (CBR, CB7, CBT), chargé à la demande par archives.js.
    'libarchive/': { nom: 'libarchive.js 2.0.2 (libarchive en WebAssembly, avec Comlink)', licence: 'MIT ; libarchive : BSD-2-Clause ; Comlink : Apache-2.0',
        url: 'https://github.com/nika-begiashvili/libarchivejs',
        texte: () => lire(RACINE, 'web', 'assets', 'vendor', 'libarchive', 'LICENSE')
            + '\n\nlibarchive — Copyright (c) 2003-2018 Tim Kientzle and contributors. BSD-2-Clause : https://github.com/libarchive/libarchive/blob/master/COPYING'
            + '\n\nComlink — Copyright 2019 Google LLC. Texte : voir « Apache License 2.0 » en fin de document.' },
};
function vendor() {
    const presents = fs.readdirSync(path.join(RACINE, 'web', 'assets', 'vendor'), { withFileTypes: true })
        .filter((f) => f.isDirectory() || /\.m?js$/.test(f.name)).map((f) => f.name + (f.isDirectory() ? '/' : ''));
    const inconnus = presents.filter((f) => !(f in VENDOR));
    if (inconnus.length) throw new Error(`licence inconnue pour web/assets/vendor/ : ${inconnus.join(', ')}. L'ajouter dans scripts/build/gen-licences.js.`);
    return presents.map((f) => VENDOR[f]).filter(Boolean).map((c) => ({ ...c, texte: c.texte() }));
}

// ── Polices ─────────────────────────────────────────────────
const POLICES = {
    'archivo-narrow': 'Copyright 2019 The Archivo Narrow Project Authors (https://github.com/Omnibus-Type/ArchivoNarrow)',
    'bitter': 'Copyright 2011 The Bitter Project Authors (https://github.com/solmatas/BitterPro)',
    'ibm-plex-sans': 'Copyright 2019 IBM Corp. All rights reserved. (Reserved Font Name "Plex")',
    'yuji-boku': 'Copyright 2021 The Yuji Project Authors (https://github.com/Kinutafontfactory/Yuji)',
};
function polices() {
    const familles = [...new Set(fs.readdirSync(path.join(RACINE, 'web', 'assets', 'font')).filter((f) => f.endsWith('.woff2')).map((f) => f.replace(/-\d{3}-.*$/, '')))];
    const inconnues = familles.filter((f) => !POLICES[f]);
    if (inconnues.length) throw new Error(`licence inconnue pour la police : ${inconnues.join(', ')}`);
    return [{
        nom: 'Polices ' + familles.join(', '), licence: 'OFL-1.1', url: 'https://openfontlicense.org',
        texte: familles.map((f) => POLICES[f]).join('\n') + '\n\n' + lire(__dirname, 'licences', 'OFL-1.1.txt'),
    }];
}

// ── Paquets npm réellement atteints depuis `noms` ───────────
function npm(dossier, noms) {
    const vus = new Map();
    const visiter = (nom, depuis, facultatif) => {
        let d = depuis, trouve = null;
        for (;;) {
            const essai = path.join(d, 'node_modules', nom);
            if (fs.existsSync(path.join(essai, 'package.json'))) { trouve = essai; break; }
            if (path.resolve(d) === path.resolve(dossier)) break;
            d = path.dirname(d);
        }
        if (!trouve) { if (facultatif) return; throw new Error(`paquet ${nom} absent de ${dossier}/node_modules : lancer « npm ci »`); }
        if (vus.has(trouve)) return;
        const p = JSON.parse(lire(trouve, 'package.json'));
        const licence = typeof p.license === 'string' ? p.license : (p.licenses || []).map((l) => l.type).join(' OR ');
        if (!licence) throw new Error(`${nom}@${p.version} ne déclare aucune licence`);
        const textes = fs.readdirSync(trouve).filter((f) => /^(licen[sc]e|copying|notice)/i.test(f) && fs.statSync(path.join(trouve, f)).isFile()).map((f) => lire(trouve, f));
        const auteur = typeof p.author === 'string' ? p.author : (p.author && p.author.name) || 'les auteurs de ' + nom;
        const depot = typeof p.repository === 'string' ? p.repository : (p.repository && p.repository.url) || '';
        vus.set(trouve, {
            nom: `${p.name} ${p.version}`, licence,
            url: depot.replace(/^git\+/, '').replace(/\.git$/, '') || `https://www.npmjs.com/package/${p.name}`,
            texte: textes.join('\n\n') || (/\bMIT\b/.test(licence) ? MIT(`Copyright (c) ${auteur}`) : `Copyright (c) ${auteur}`),
        });
        for (const n of Object.keys(p.dependencies || {})) visiter(n, trouve, false);
        for (const n of Object.keys(p.optionalDependencies || {})) visiter(n, trouve, true);
    };
    noms.forEach((n) => visiter(n, dossier, false));
    return [...vus.values()].sort((a, b) => a.nom.localeCompare(b.nom));
}
const serveur = () => npm(path.join(RACINE, 'server'), Object.keys(JSON.parse(lire(RACINE, 'server', 'package.json')).dependencies));

// ── Windows : Node, MariaDB, crates Rust ────────────────────
function node() {
    // À côté du programme sous Windows, un dossier plus haut ailleurs.
    const bin = path.dirname(process.execPath);
    const f = [path.join(bin, 'LICENSE'), path.join(bin, '..', 'LICENSE')].find((x) => fs.existsSync(x));
    if (!f) throw new Error(`texte de licence de Node introuvable près de ${bin}`);
    return { nom: `Node.js ${process.version}`, licence: 'MIT et licences des composants inclus', url: 'https://github.com/nodejs/node', texte: lire(f) };
}
function mariadb(dossier, version) {
    return {
        nom: `MariaDB Server ${version}`, licence: 'GPL-2.0',
        url: `https://archive.mariadb.org/mariadb-${version}/source/`,
        texte: `Binaires officiels, non modifiés, lancés comme programme séparé.\nCode source complet de cette version :\n  https://archive.mariadb.org/mariadb-${version}/source/mariadb-${version}.tar.gz\n\n`
            + lire(dossier, 'COPYING') + '\n\n── Composants inclus dans MariaDB ──\n\n' + lire(dossier, 'THIRDPARTY'),
    };
}
function rust(plateforme = 'x86_64-pc-windows-msvc') {
    const sortie = execFileSync('cargo', ['metadata', '--locked', '--format-version', '1', '--filter-platform', plateforme], {
        cwd: path.join(RACINE, 'desktop-tauri', 'src-tauri'), maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit'],
    });
    return crates(JSON.parse(sortie.toString('utf8')));
}
function crates(meta) {
    const propres = new Set(meta.workspace_members);
    return meta.packages.filter((p) => !propres.has(p.id)).map((p) => {
        const d = path.dirname(p.manifest_path);
        const textes = fs.readdirSync(d).filter((f) => /^(licen[sc]e|copying|notice)/i.test(f) && fs.statSync(path.join(d, f)).isFile()).map((f) => lire(d, f));
        if (!p.license && !textes.length) throw new Error(`crate ${p.name} sans licence`);
        return { nom: `${p.name} ${p.version}`, licence: p.license || 'voir le texte', url: p.repository || `https://crates.io/crates/${p.name}`, texte: textes.join('\n\n') || `Copyright (c) ${(p.authors || []).join(', ') || 'les auteurs de ' + p.name}` };
    });
}

// ── Android : bibliothèques Maven, tirées des build.gradle ──
// Toutes sous Apache 2.0 sauf mention. Une bibliothèque hors de ces groupes
// arrête la construction, jusqu'à ce que sa licence soit vérifiée ici.
const MAVEN = [
    [/^androidx\./, 'Apache-2.0', 'https://developer.android.com/jetpack/androidx', 'The Android Open Source Project'],
    [/^org\.conscrypt:/, 'Apache-2.0', 'https://github.com/google/conscrypt', 'The Android Open Source Project'],
    [/^org\.apache\.cordova:/, 'Apache-2.0', 'https://github.com/apache/cordova-android', 'The Apache Software Foundation'],
    [/^org\.jetbrains\.kotlinx:/, 'Apache-2.0', 'https://github.com/Kotlin/kotlinx.coroutines', 'JetBrains s.r.o.'],
    [/^com\.google\.firebase:/, 'Apache-2.0', 'https://github.com/firebase/firebase-android-sdk', 'Google LLC'],
    [/^io\.ionic\.libs:/, 'MIT', 'https://github.com/ionic-team/ion-android-filesystem', 'Ionic'],
];
function maven() {
    const base = path.join(RACINE, 'node_modules', '@capacitor');
    const gradles = [path.join(RACINE, 'android', 'app', 'build.gradle'),
        ...fs.readdirSync(base).flatMap((d) => [path.join(base, d, 'android', 'build.gradle'), path.join(base, d, 'capacitor', 'build.gradle')])].filter((f) => fs.existsSync(f));
    const libs = new Set();
    for (const f of gradles) {
        for (const m of lire(f).matchAll(/^\s*(?:implementation|api)[\s(]+["']([\w.-]+:[\w.-]+)(?::[^"']*)?["']/gm)) if (!m[1].startsWith('com.capacitorjs:')) libs.add(m[1]);
    }
    return [...libs].sort().map((lib) => {
        const r = MAVEN.find(([motif]) => motif.test(lib));
        if (!r) throw new Error(`licence inconnue pour la bibliothèque Android ${lib}. La vérifier puis l'ajouter dans scripts/build/gen-licences.js.`);
        return { nom: lib, licence: r[1], url: r[2], texte: r[1] === 'MIT' ? MIT(`Copyright (c) ${r[3]}`) : `Copyright ${r[3]}\n\nTexte : voir « Apache License 2.0 » en fin de document.` };
    });
}

// ── Mise en forme : un même texte n'est écrit qu'une fois ───
function rediger(sections) {
    const TRAIT = '='.repeat(32);
    const sortie = ['INKO — LICENCES DES COMPOSANTS LIVRÉS', '', 'Inko est sous licence Apache 2.0. Cette copie contient aussi les composants',
        'ci-dessous, chacun sous sa propre licence.', ''];
    for (const { titre, composants } of sections) {
        sortie.push(TRAIT, titre.toUpperCase(), TRAIT, '');
        const parTexte = new Map();
        for (const c of composants) {
            const cle = c.texte.replace(/\s+/g, ' ');
            if (!parTexte.has(cle)) parTexte.set(cle, { texte: c.texte, liste: [] });
            parTexte.get(cle).liste.push(c);
        }
        for (const { texte, liste } of parTexte.values()) {
            for (const c of liste) sortie.push(`• ${c.nom} — ${c.licence}`, `  ${c.url}`);
            sortie.push('', texte, '', '-'.repeat(32), '');
        }
    }
    sortie.push(TRAIT, 'APACHE LICENSE 2.0', TRAIT, '', apache(), '');
    return sortie.join('\n');
}

function generer(cible, { mariadbDossier, mariadbVersion } = {}) {
    const sections = [{ titre: 'Interface', composants: [...vendor(), ...polices()] }];
    if (cible === 'windows') {
        sections.push({ titre: 'Programmes embarqués', composants: [node(), mariadb(mariadbDossier, mariadbVersion)] },
            { titre: 'Serveur (npm)', composants: serveur() }, { titre: 'Fenêtre Windows (Rust)', composants: rust() });
    } else if (cible === 'linux' || cible === 'macos') {
        // PLT-04 : MariaDB vient du système, elle n'est pas dans le paquet.
        sections.push({ titre: 'Programmes embarqués', composants: [node()] }, { titre: 'Serveur (npm)', composants: serveur() }, { titre: 'Fenêtre (Rust)', composants: rust(cible === 'linux' ? 'x86_64-unknown-linux-gnu' : 'aarch64-apple-darwin') });
    } else if (cible === 'android') {
        const deps = Object.keys(JSON.parse(lire(RACINE, 'package.json')).dependencies);
        sections.push({ titre: 'Application Android', composants: [...npm(RACINE, [...deps, ...require('../mobile/romans-moteur/construire').PAQUETS]), ...maven()] });
    } else if (cible !== 'web') throw new Error(`cible inconnue : ${cible}`);
    return rediger(sections);
}

module.exports = { generer, vendor, polices, serveur, maven, mariadb, crates, rediger };

if (require.main === module) {
    const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
    const sortie = arg('--sortie');
    if (!sortie) { console.error('✖ --cible web|android|windows|linux|macos --sortie <fichier>'); process.exit(2); }
    const texte = generer(arg('--cible') || 'web', { mariadbDossier: arg('--mariadb'), mariadbVersion: arg('--mariadb-version') });
    fs.mkdirSync(path.dirname(sortie), { recursive: true });
    fs.writeFileSync(sortie, texte);
    console.log(`✔ licences : ${(texte.match(/^• /gm) || []).length} composant(s), ${Math.round(texte.length / 1024)} Ko`);
}
