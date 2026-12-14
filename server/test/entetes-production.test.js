// OPS-05 : en production, l'application émet bien sa CSP — et le script qui
// vérifie une instance déployée juge correctement ce qu'il lit.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { spawnSync } = require('child_process');

const { juger } = require('../../scripts-ci/qualite/verifier-entetes');

/** Les en-têtes posés par `securityHeaders` sous un environnement donné. */
function entetesSous(env) {
    const code = `
        const { securityHeaders } = require(${JSON.stringify(path.join(__dirname, '..', 'middleware', 'security.js'))});
        const h = {};
        const res = { setHeader: (k, v) => { h[k.toLowerCase()] = String(v); }, getHeader: (k) => h[k.toLowerCase()], removeHeader: (k) => { delete h[k.toLowerCase()]; } };
        securityHeaders({ headers: {}, method: 'GET', url: '/' }, res, () => { process.stdout.write(JSON.stringify(h)); });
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
    assert.strictEqual(dir(h['content-security-policy'], 'script-src-attr'), "script-src-attr 'none'");
    assert.match(h['permissions-policy'], /microphone=\(\)/);
    assert.match(h['permissions-policy'], /geolocation=\(\)/);
    assert.match(h['permissions-policy'], /camera=\(self\)/);

    const dev = entetesSous({ NODE_ENV: 'development' });
    assert.strictEqual(dev['content-security-policy-report-only'], h['content-security-policy'],
        'le développement observe exactement la politique livrée');
    const coupee = entetesSous({ NODE_ENV: 'production', DISABLE_CSP: '1' });
    assert.strictEqual(coupee['content-security-policy'], undefined, 'DISABLE_CSP ne bloque plus rien…');
    assert.ok(coupee['content-security-policy-report-only'], '… mais continue de signaler');
});
