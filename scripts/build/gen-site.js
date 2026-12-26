#!/usr/bin/env node
// ============================================================
// gen-site.js — le site de présentation et sa démonstration (HUB-11)
// ------------------------------------------------------------
//   node scripts/build/gen-site.js             → dist/site
//   node scripts/build/gen-site.js --servir    → et l'ouvre sur http://127.0.0.1:4173
//   node scripts/build/gen-site.js --captures  → refait aussi site/captures (Playwright)
//
// La démonstration n'est pas une maquette : c'est le paquet du téléphone, sans
// PC, avec `site/demo.js` à la place des sources. Le site suit donc l'app tout
// seul, et le centre d'aide est le sien.
//
// Rien ne met ce dossier en ligne. Il se pose tel quel à la RACINE d'un
// hébergement de fichiers (l'app cherche ses fichiers sous `/assets`).
// ============================================================
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const RACINE = path.join(__dirname, '..', '..');
const SITE = path.join(RACINE, 'site');
const SORTIE = path.join(RACINE, 'dist', 'site');

// Le visiteur n'a rien accepté : la page ne parle qu'à elle-même.
const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; connect-src 'self' data: blob:; worker-src 'self' blob:; frame-src 'none'; object-src 'none'; base-uri 'self'";
const BANDEAU = '<aside class="site-demo" aria-label="Démonstration">Démonstration : rien n’est envoyé, tout reste dans ce navigateur. <a href="/">Découvrir Inko</a></aside>';
// Ce que seule l'app installée sait faire, et les extensions, qui parlent à d'autres sites.
const RETIRES = ['sources-embarquees', 'extensions-navigateur', 'cheerio-navigateur', 'dl-fond', 'widgets', 'synchro', 'pwa'];

function construire(sortie = SORTIE) {
    execFileSync(process.execPath, [path.join(RACINE, 'scripts', 'mobile', 'build-mobile-www.js')], { cwd: RACINE, stdio: 'ignore', env: { ...process.env, INKO_WWW_SORTIE: sortie } });
    for (const inutile of ['extensions', 'fond', 'service-worker.js']) fs.rmSync(path.join(sortie, inutile), { recursive: true, force: true });

    let pages = 0;
    for (const f of fs.readdirSync(sortie).filter((x) => x.endsWith('.html') && x !== 'index.html')) {
        const p = path.join(sortie, f);
        let html = fs.readFileSync(p, 'utf8').replace(/<meta charset="[^"]+">/i, (m) => `${m}\n  <meta http-equiv="Content-Security-Policy" content="${CSP}">\n  <meta name="robots" content="noindex">`);
        html = html.replace(/\s*<script src="assets\/js\/([\w-]+)\.js"[^>]*><\/script>/g, (tout, nom) => (nom === 'compat' ? `\n  <script src="demo.js"></script>${tout}` : RETIRES.includes(nom) ? '' : tout));
        html = html.replace('</head>', '  <link rel="stylesheet" href="demo.css">\n</head>').replace(/<body[^>]*>/, (m) => `${m}\n${BANDEAU}`);
        fs.writeFileSync(p, html);
        pages++;
    }

    for (const f of fs.readdirSync(SITE)) if (f !== 'README.md') fs.cpSync(path.join(SITE, f), path.join(sortie, f), { recursive: true });
    // Les liens d'installation viennent du README : une seule adresse à tenir à jour.
    const lisez = fs.readFileSync(path.join(RACINE, 'README.md'), 'utf8');
    const lien = (re) => { const m = re.exec(lisez); if (!m) throw new Error('README.md : lien introuvable, ' + re); return m[0]; };
    const index = path.join(sortie, 'index.html');
    fs.writeFileSync(index, fs.readFileSync(index, 'utf8')
        .replace('{{CSP}}', "default-src 'none'; img-src 'self'; style-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'")
        .replace('{{WINDOWS}}', lien(/https:\/\/[^\s)"]+\/Inko-Setup\.exe/)).replace('{{ANDROID}}', lien(/https:\/\/[^\s)"]+\.apk/)));

    const { couverture, planche, nombre } = require('../../test/helpers/couvertures-figees');
    fs.mkdirSync(path.join(sortie, 'demo'));
    for (let i = 0; i < nombre; i++) fs.writeFileSync(path.join(sortie, 'demo', `couverture-${i}.svg`), couverture(i));
    for (let i = 0; i < 24; i++) fs.writeFileSync(path.join(sortie, 'demo', `planche-${i}.svg`), planche(i));
    fs.writeFileSync(path.join(sortie, 'robots.txt'), 'User-agent: *\nAllow: /\n');
    return pages;
}

/** Un hébergement de fichiers en miniature, pour les captures et les tests. */
function servir(port = 0, sortie = SORTIE) {
    const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };
    const serveur = require('http').createServer((req, res) => {
        const nom = decodeURIComponent(req.url.split('?')[0]);
        const f = path.join(sortie, nom === '/' ? 'index.html' : nom);
        let contenu = null;
        if (f.startsWith(sortie + path.sep)) try { contenu = fs.readFileSync(f); } catch (e) { /* absent, ou un dossier */ }
        res.writeHead(contenu ? 200 : 404, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
        res.end(contenu || '');
    });
    return new Promise((ok) => { serveur.listen(port, '127.0.0.1', () => ok(serveur)); });
}

/** Les images de la page viennent de la démonstration elle-même. */
async function capturer() {
    const serveur = await servir();
    const navigateur = await require('@playwright/test').chromium.launch();
    const prendre = async (nom, adresse, options, theme) => {
        const ctx = await navigateur.newContext(options);
        await ctx.addInitScript((t) => { localStorage.setItem('mh_prefs', JSON.stringify({ theme: t, readMode_estampes: 'double' })); localStorage.setItem('inko_astuces_vues', JSON.stringify(['accueil', 'bibliotheque', 'chapitre', 'lecture'])); }, theme);
        const page = await ctx.newPage();
        await page.goto(`http://127.0.0.1:${serveur.address().port}/${adresse}`);
        await page.addStyleTag({ content: '.site-demo, .toast, .toast-container, #toast { display: none !important; }' });
        await page.waitForTimeout(2500);
        fs.mkdirSync(path.join(SITE, 'captures'), { recursive: true });
        await page.screenshot({ path: path.join(SITE, 'captures', nom + '.jpg'), type: 'jpeg', quality: 82 });
        await ctx.close();
    };
    const PC = { viewport: { width: 1152, height: 720 }, deviceScaleFactor: 1.25 };
    const TEL = { viewport: { width: 390, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
    await Promise.all([
        prendre('accueil', 'accueil.html', PC, 'light'),
        prendre('bibliotheque', 'bibliotheque.html', PC, 'light'),
        prendre('lecteur', 'chapitre.html?manga=estampes&chapter=estampes~2&source=demo', PC, 'dark'),
        prendre('roman', 'lecture.html?manga=fables&chapter=fables~1&source=demo-textes', { viewport: { width: 864, height: 540 }, deviceScaleFactor: 1.667 }, 'light'),
        prendre('telephone', 'bibliotheque.html', TEL, 'dark'),
    ]);
    await navigateur.close();
    serveur.close();
}

module.exports = { construire, servir, SORTIE };

if (require.main === module) {
    console.log(`✔ dist/site : la présentation et ${construire()} page(s) de démonstration`);
    if (process.argv.includes('--captures')) capturer().then(construire);
    if (process.argv.includes('--servir')) servir(4173).then(() => console.log('→ http://127.0.0.1:4173'));
}
