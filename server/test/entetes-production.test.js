// OPS-05 : en production, l'application émet bien sa CSP — et le script qui
// vérifie une instance déployée juge correctement ce qu'il lit.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { spawnSync } = require('child_process');

const { juger } = require('../../scripts/qualite/verifier-entetes');

/** Les en-têtes posés par `securityHeaders` sous un environnement donné. */
function entetesSous(env, chemin = '/') {
    const code = `
        const { securityHeaders } = require(${JSON.stringify(path.join(__dirname, '..', 'middleware', 'security.js'))});
        const h = {};
        const res = { setHeader: (k, v) => { h[k.toLowerCase()] = String(v); }, getHeader: (k) => h[k.toLowerCase()], removeHeader: (k) => { delete h[k.toLowerCase()]; } };
        securityHeaders({ headers: {}, method: 'GET', url: ${JSON.stringify(chemin)}, path: ${JSON.stringify(chemin)} }, res, () => { process.stdout.write(JSON.stringify(h)); });
    `;
    const r = spawnSync(process.execPath, ['-e', code], {
        env: { ...process.env, NODE_ENV: '', APP_VERSION: '', DISABLE_CSP: '', DISABLE_HSTS: '', CORS_ORIGINS: 'https://inko.exemple.fr', ...env },
        encoding: 'utf8',
    });
    assert.strictEqual(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
}

test('production : CSP, HSTS et nosniff sont émis, et le vérificateur ne trouve rien à redire', () => {
    const h = entetesSous({ NODE_ENV: 'production' });
    assert.match(h['content-security-policy'], /default-src 'self'/);
    assert.match(h['content-security-policy'], /frame-ancestors 'self'/);
    assert.match(h['strict-transport-security'], /max-age=15552000/);
    assert.deepStrictEqual(juger(h), []);
});

test('app de bureau : le canal de Tauri est permis, et nulle part ailleurs', () => {
    // Sans lui, un fichier ouvert par double-clic arrivait en liste de nombres, illisible.
    assert.match(entetesSous({ APP_VERSION: '2.9.0' })['content-security-policy'], /connect-src [^;]*ipc: http:\/\/ipc\.localhost/);
    assert.doesNotMatch(entetesSous({ NODE_ENV: 'production' })['content-security-policy'], /ipc/);
});

test('développement : pas de CSP — c’est ce que le vérificateur doit signaler sur une instance publique', () => {
    const h = entetesSous({ NODE_ENV: 'development' });
    assert.strictEqual(h['content-security-policy'], undefined);
    const p = juger(h);
    assert.ok(p.some(x => x.startsWith('content-security-policy absent')), p.join(' | '));
});

test('vérificateur : en-têtes révélateurs et CSP trop faible', () => {
    const p = juger({
        'content-security-policy': "script-src 'self'",
        'strict-transport-security': 'max-age=60',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
        'x-frame-options': 'DENY',
        'x-powered-by': 'Express',
        server: 'nginx/1.25.3',
    });
    assert.ok(p.some(x => /content-security-policy présent mais insuffisant/.test(x)));
    assert.ok(p.some(x => /strict-transport-security présent mais insuffisant/.test(x)));
    assert.ok(p.some(x => /^x-powered-by/.test(x)));
    assert.ok(p.some(x => /^server/.test(x)));
    assert.ok(!juger({ server: 'Caddy', 'content-security-policy': "default-src 'self'; object-src 'none'; frame-ancestors 'self'", 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' }, { https: false }).length,
        'Caddy sans version, en http : rien à redire');
});

// SEC-03 — plus de script en ligne ni de gestionnaire en attribut ; la même
// politique en développement, en Report-Only ; les permissions inutiles refusées.
test('SEC-03 : script-src sans unsafe-inline, attributs on… interdits, Permissions-Policy', () => {
    const h = entetesSous({ NODE_ENV: 'production' });
    const dir = (csp, nom) => (csp.split(';').map(d => d.trim()).find(d => d.startsWith(nom + ' ')) || '');
    assert.doesNotMatch(dir(h['content-security-policy'], 'script-src'), /unsafe-inline/);
    // FMT-01 : le WebAssembly seul ; eval() et new Function() restent refusés.
    assert.match(dir(h['content-security-policy'], 'script-src'), /'wasm-unsafe-eval'/);
    assert.doesNotMatch(dir(h['content-security-policy'], 'script-src'), /'unsafe-eval'/);
    assert.strictEqual(dir(h['content-security-policy'], 'script-src-attr'), "script-src-attr 'none'");
    assert.match(h['permissions-policy'], /microphone=\(\)/);
    // A11-09 : le micro, seulement dans les pages des commandes vocales.
    for (const p of ['/chapitre.html', '/lecture.html', '/accueil.html', '/parametres.html']) assert.match(entetesSous({ NODE_ENV: 'production' }, p)['permissions-policy'], /microphone=\(self\)/, p);
    for (const p of ['/profil.html', '/api/me', '/x/chapitre.html']) assert.match(entetesSous({ NODE_ENV: 'production' }, p)['permissions-policy'], /microphone=\(\)/, p);
    assert.match(h['permissions-policy'], /geolocation=\(\)/);
    assert.match(h['permissions-policy'], /camera=\(self\)/);

    const dev = entetesSous({ NODE_ENV: 'development' });
    assert.strictEqual(dev['content-security-policy-report-only'], h['content-security-policy'],
        'le développement observe exactement la politique livrée');
    const coupee = entetesSous({ NODE_ENV: 'production', DISABLE_CSP: '1' });
    assert.strictEqual(coupee['content-security-policy'], undefined, 'DISABLE_CSP ne bloque plus rien…');
    assert.ok(coupee['content-security-policy-report-only'], '… mais continue de signaler');
});

// SEC-03 — les balises <style> : aucune, sauf celles des pages autonomes, par
// empreinte. Modifier l'une d'elles sans mettre l'empreinte à jour laisserait
// la page sans habillage dans l'app installée ; ce test le dit avant.
test('SEC-03 : style-src-elem sans unsafe-inline, empreintes des pages à jour, aucun <style> créé par un script', () => {
    const fs = require('fs'), path = require('path'), crypto = require('crypto');
    const racine = path.join(__dirname, '..', '..');
    const csp = entetesSous({ NODE_ENV: 'production' })['content-security-policy'];
    const elem = csp.split(';').map(d => d.trim()).find(d => d.startsWith('style-src-elem '));
    assert.doesNotMatch(elem, /unsafe-inline/);
    const voulues = [];
    for (const p of fs.readdirSync(path.join(racine, 'web')).filter(f => f.endsWith('.html'))) {
        const html = fs.readFileSync(path.join(racine, 'web', p), 'utf8').replace(/\r\n/g, '\n');
        for (const m of html.matchAll(/<style>([\s\S]*?)<\/style>/g)) {
            const e = "'sha256-" + crypto.createHash('sha256').update(m[1]).digest('base64') + "'";
            voulues.push(e);
            assert.ok(elem.includes(e), `${p} : empreinte absente de la CSP, attendue ${e}`);
        }
    }
    assert.equal((elem.match(/sha256-/g) || []).length, voulues.length, 'aucune empreinte périmée');
    const js = path.join(racine, 'web', 'assets', 'js');
    const fautifs = fs.readdirSync(js).filter(f => f.endsWith('.js') && f !== 'theme.js' && /createElement\(['"]style['"]\)/.test(fs.readFileSync(path.join(js, f), 'utf8')));
    assert.deepStrictEqual(fautifs, [], 'passer par MH.poserStyle');
});

test('la page des scripts personnels est la seule à exécuter du texte, et elle n’a ni origine ni réseau (ROM-12)', () => {
    for (const env of [{ NODE_ENV: 'production' }, { NODE_ENV: 'production', DISABLE_CSP: '1' }, { NODE_ENV: 'development' }]) {
        for (const chemin of ['/assets/bac-a-sable.html', '/assets/bac-a-sable']) {
            const csp = entetesSous(env, chemin)['content-security-policy'];
            assert.match(csp, /^default-src 'none';/);
            assert.match(csp, /; sandbox allow-scripts$/);          // pas de allow-same-origin
            assert.doesNotMatch(csp, /connect-src|img-src|https?:/); // tout tombe sur 'none'
        }
    }
    const ordinaire = entetesSous({ NODE_ENV: 'production' }, '/lecture.html')['content-security-policy'];
    assert.doesNotMatch(ordinaire, /'unsafe-eval'/);
    // Le cadre ne peut pas partir ailleurs en emportant le texte.
    assert.match(ordinaire, /frame-src 'self' https:\/\/www\.youtube\.com/);
});
