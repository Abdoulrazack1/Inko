// ============================================================
// test/unit/mobile/compat.test.js — les fonctions absentes du WebView d'Android 8
// ------------------------------------------------------------
// esbuild abaisse la SYNTAXE pour Chrome 61, pas les FONCTIONS. Constaté sur
// émulateur API 26 : « Promise.allSettled is not a function » à l'ouverture
// de l'accueil. Ces tests simulent un moteur sans ces fonctions.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..', '..');
const SRC = fs.readFileSync(path.join(ROOT, 'web', 'assets', 'js', 'compat.js'), 'utf8');

/** Un contexte où les fonctions récentes ont été retirées. */
function moteurAncien() {
    const ctx = vm.createContext({});
    vm.runInContext(`
        delete Promise.allSettled; delete Object.fromEntries;
        delete Array.prototype.flat; delete Array.prototype.flatMap; delete Array.prototype.at;
        delete String.prototype.matchAll; delete String.prototype.replaceAll;
        var window = globalThis;
    `, ctx);
    vm.runInContext(SRC, ctx);
    return ctx;
}

test('Promise.allSettled rend le statut de chaque promesse', async () => {
    const ctx = moteurAncien();
    const r = await vm.runInContext('Promise.allSettled([Promise.resolve(1), Promise.reject(new Error("x"))])', ctx);
    assert.equal(r[0].status, 'fulfilled');
    assert.equal(r[0].value, 1);
    assert.equal(r[1].status, 'rejected');
});

test('Object.fromEntries, flat, at, replaceAll', () => {
    const ctx = moteurAncien();
    assert.deepEqual(JSON.parse(vm.runInContext('JSON.stringify(Object.fromEntries([["a",1],["b",2]]))', ctx)), { a: 1, b: 2 });
    assert.equal(vm.runInContext('[1,[2,[3]]].flat(2).length', ctx), 3);
    assert.equal(vm.runInContext('[1,2,3].at(-1)', ctx), 3);
    assert.equal(vm.runInContext('"a-b-c".replaceAll("-", "+")', ctx), 'a+b+c');
});

test('matchAll parcourt toutes les correspondances (les #tags du journal)', () => {
    const ctx = moteurAncien();
    const n = vm.runInContext('[..."un #tag et #autre".matchAll(/#(\\w+)/g)].map(m => m[1]).join(",")', ctx);
    assert.equal(n, 'tag,autre');
});

test('compat.js est injecté EN PREMIER dans les pages de l’APK', () => {
    const build = fs.readFileSync(path.join(ROOT, 'scripts', 'mobile', 'build-mobile-www.js'), 'utf8');
    const i = build.indexOf("'<script src=\"assets/js/compat.js\"></script>'");
    const j = build.indexOf("'<script src=\"assets/js/natif.js\"></script>'");
    assert.ok(i > 0 && i < j, 'avant natif.js, donc avant tout le reste');
});

test('les familles de lettres `\\p{…}` se lisent sans le moteur', () => {
    const ctx = vm.createContext({});
    vm.runInContext(`
        var window = globalThis;
        const Vrai = RegExp;
        window.RegExp = function (m, f) { if (/\\\\p\\{/.test(String(m))) throw new SyntaxError('Invalid escape'); return new Vrai(m, f); };
        window.RegExp.prototype = Vrai.prototype;
    `, ctx);
    vm.runInContext(SRC, ctx);
    const lire = (code) => vm.runInContext(code, ctx);
    assert.equal(lire(`'« Élan ç’est 12 漢字 »'.match(new RegExp("[\\\\p{L}\\\\p{N}][\\\\p{L}\\\\p{M}\\\\p{N}'’-]*", 'gu')).join('|')`), 'Élan|ç’est|12|漢字');
    assert.equal(lire(`'été'.normalize('NFD').replace(new RegExp('\\\\p{M}', 'gu'), '')`), 'ete');
    assert.equal(lire(`new RegExp('a') instanceof RegExp`), true);
});

// Le garde-fou : `replaceChildren` est entré dans seize scripts sans que rien
// ne le dise, et la bibliothèque restait vide sur Android 8.
test('chaque fonction trop récente pour Android 8 a son complément', () => {
    const RECENTES = {
        replaceChildren: /\.replaceChildren\(/, toggleAttribute: /\.toggleAttribute\(/, hasOwn: /Object\.hasOwn\(/,
        allSettled: /\.allSettled\(/, any: /Promise\.any\(/, fromEntries: /\.fromEntries\(/, groupBy: /\.groupBy\(/,
        flat: /\.flat\(/, flatMap: /\.flatMap\(/, at: /\.at\(/, findLast: /\.findLast\(/, findLastIndex: /\.findLastIndex\(/,
        toSorted: /\.toSorted\(/, toReversed: /\.toReversed\(/, matchAll: /\.matchAll\(/, replaceAll: /\.replaceAll\(/,
        trimStart: /\.trimStart\(/, trimEnd: /\.trimEnd\(/, finally: /\.finally\(/, queueMicrotask: /\bqueueMicrotask\(/,
        RelativeTimeFormat: /RelativeTimeFormat/, ListFormat: /ListFormat/, AbortController: /new AbortController/, ResizeObserver: /new ResizeObserver/,
        'AbortSignal.timeout': /AbortSignal\.(timeout|any)\(/, '(?<!': /\(\?<[!=]/, '\\p{…} autre que L, N, M': /\\p\{(?![LNM]\})/,
    };
    const dir = path.join(ROOT, 'web', 'assets', 'js');
    const manques = [];
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.js') && x !== 'compat.js')) {
        const code = fs.readFileSync(path.join(dir, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
        for (const [nom, re] of Object.entries(RECENTES)) {
            if (re.test(code) && !new RegExp(`'${nom.replace(/[^\w]/g, '\\$&')}'|window\\.${nom.replace(/[^\w]/g, '\\$&')} =`).test(SRC)) manques.push(`${f} : ${nom}`);
        }
    }
    assert.deepEqual(manques, []);
});

// La fiche de chaque série affichait « Chargement impossible » sur Android 8 :
// un `:has()` y lève une erreur au lieu de ne rien trouver.
test('aucun sélecteur cherché par un script ne lève sur Android 8', () => {
    const dir = path.join(ROOT, 'web', 'assets', 'js');
    const trouves = [];
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.js') && x !== 'compat.js')) {
        fs.readFileSync(path.join(dir, f), 'utf8').split('\n').forEach((l, i) => {
            if (/(querySelector(All)?|matches|closest)(\?\.)?\(.*:(has|is|where)\(/.test(l)) trouves.push(`${f}:${i + 1}`);
        });
    }
    assert.deepEqual(trouves, []);
    assert.match(SRC, /:focus-visible/);
});

test('le service worker, où compat.js n’existe pas, se passe des fonctions récentes', () => {
    const code = fs.readFileSync(path.join(ROOT, 'web', 'service-worker.js'), 'utf8').replace(/(^|\s)\/\/.*$/gm, '$1');
    assert.doesNotMatch(code, /\.(allSettled|any|fromEntries|flat|flatMap|at|replaceAll|findLast|hasOwn)\(|structuredClone|AbortSignal\./);
});
