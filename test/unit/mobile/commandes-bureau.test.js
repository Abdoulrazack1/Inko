// Une commande de l'application de bureau doit être déclarée à quatre endroits
// pour répondre à l'interface : main.rs, build.rs, capabilities/, et l'appel.
// Un oubli ne se voit pas à la compilation : Tauri refuse l'appel, sans bruit.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
const TAURI = path.join(ROOT, 'desktop-tauri', 'src-tauri');
const lire = (...p) => fs.readFileSync(path.join(...p), 'utf8');

const triees = (l) => [...new Set(l)].sort();
const servies = triees(lire(TAURI, 'src', 'main.rs').match(/generate_handler!\[([^\]]+)\]/)[1]
    .split(',').map((c) => c.trim().split('::').pop()).filter(Boolean));

test('chaque commande servie est déclarée dans build.rs', () => {
    const liste = lire(TAURI, 'build.rs').match(/COMMANDES: &\[&str\] = &\[([^\]]+)\]/)[1];
    assert.deepStrictEqual(triees([...liste.matchAll(/"([a-z_]+)"/g)].map((m) => m[1])), servies);
});

test('chaque commande servie est permise à la fenêtre principale, et à elle seule', () => {
    for (const f of fs.readdirSync(path.join(TAURI, 'capabilities'))) {
        const c = JSON.parse(lire(TAURI, 'capabilities', f));
        const permises = triees(c.permissions.filter((p) => typeof p === 'string' && p.startsWith('allow-')).map((p) => p.slice(6).replace(/-/g, '_')));
        if (c.windows.includes('main')) {
            assert.deepStrictEqual(permises, servies);
            assert.deepStrictEqual(c.remote.urls, ['http://127.0.0.1:8088/*'], 'l’interface est servie par le serveur local');
        } else assert.deepStrictEqual(permises, [], `${f} : aucune commande de l’application`);
    }
});

test('l’interface n’appelle que des commandes servies', () => {
    const dossiers = [path.join(ROOT, 'web', 'assets', 'js'), path.join(ROOT, 'desktop-tauri', 'ui')];
    const appels = dossiers.flatMap((d) => fs.readdirSync(d).filter((f) => f.endsWith('.js'))
        .flatMap((f) => [...lire(d, f).matchAll(/invoke\('([a-z_]+)'/g)].map((m) => m[1])));
    assert.ok(appels.length >= 5);
    for (const c of triees(appels)) assert.ok(servies.includes(c), c);
});

test('« Quitter Inko » arrête le serveur, même sans détruire la fenêtre', () => {
    // `app.exit` n'envoie pas `Destroyed` : node gardait son port et l'app ne se rouvrait plus.
    const rs = lire(TAURI, 'src', 'main.rs');
    assert.match(rs, /RunEvent::Exit = event \{ arreter_serveur\(app\);/);
    assert.match(rs, /WindowEvent::Destroyed = event \{ arreter_serveur\(/);
    // Seule la MariaDB de nos resources, jamais celle de l'utilisateur (DESK-04).
    assert.match(rs, /\$_\.Path\.StartsWith\('\{base\}/);
});

test('un lien vers le web s’ouvre dans le navigateur, depuis les deux fenêtres', () => {
    for (const f of ['default.json', 'lecteur.json']) assert.ok(JSON.parse(lire(TAURI, 'capabilities', f)).permissions.includes('shell:allow-open'), f);
});
