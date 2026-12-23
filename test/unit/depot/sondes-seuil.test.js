// ING-01 — une trouvaille grave nouvelle arrête la demande de fusion, et la
// règle SQL distingue une valeur d'un texte écrit dans le code.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const RACINE = path.join(__dirname, '..', '..', '..');
const { comparer } = require(path.join(RACINE, 'scripts', 'qualite', 'sondes', 'seuil.js'));

const t = (id, fichier, titre, gravite = 'haute') => ({ sonde: 'x', id, fichier, titre, gravite });

test('une nouvelle trouvaille se voit même quand une ancienne disparaît', () => {
    const acceptees = [t('A', 'a.js', 'Fichier obèse (# lignes)'), t('B', 'b.js', 'Route ouverte')];
    const r = comparer([t('A', 'a.js', 'Fichier obèse (2100 lignes)'), t('C', 'c.js', 'Secret', 'critique')], acceptees, ['x']);
    assert.deepEqual(r.nouvelles.map((x) => x.id), ['C']);
    assert.deepEqual(r.perimees.map((x) => x.id), ['B'], 'une exception devenue inutile se retire');
});

test('ce qui n’est pas grave ne bloque pas ; une sonde muette, si', () => {
    const r = comparer([t('A', 'a.js', 'x', 'moyenne'), t('ACCES-SKIP', '', 'Serveur injoignable', 'info')], [t('Z', 'z.js', 'z')], ['autre']);
    assert.equal(r.nouvelles.length, 0);
    assert.equal(r.perimees.length, 0, 'une sonde pas lancée ne périme rien');
    assert.equal(r.muettes.length, 1);
});

test('chaque exception dit pourquoi elle reste', () => {
    const liste = JSON.parse(fs.readFileSync(path.join(RACINE, 'docs', 'audit', 'acceptees.json'), 'utf8'));
    for (const a of liste) {
        assert.ok(a.sonde && a.id && a.titre, JSON.stringify(a));
        assert.ok(a.raison && a.raison.length > 15 && !a.raison.includes('…'), `${a.id} ${a.titre} : la raison manque`);
        if (a.fichier) assert.ok(fs.existsSync(path.join(RACINE, a.fichier)), a.fichier);
    }
});

test('la règle SQL suit les noms jusqu’à leur définition', () => {
    const { RuleTester } = require('eslint');
    const regle = require(path.join(RACINE, 'scripts', 'qualite', 'regles-eslint', 'sql-parametre.js'));
    new RuleTester({ languageOptions: { ecmaVersion: 2023, sourceType: 'commonjs' } }).run('sql-parametre', regle, {
        valid: [
            'db.query("SELECT * FROM t WHERE id = ?", [id]);',
            'const COLS = "a, b"; db.query(`SELECT ${COLS} FROM t`);',
            'const ou = ["a = ?"]; if (q) ou.push("b = ?"); db.query(`SELECT 1 FROM t WHERE ${ou.join(" AND ")}`, p);',
            'db.query(`SELECT 1 FROM t WHERE id IN (${ids.map(() => "?").join(",")})`, ids);',
            'db.query(`UPDATE t SET a = ${oui ? "NOW()" : "NULL"} WHERE id = ?`, [id]);',
            'const ORDRES = { titre: ["Titre", "title"], date: ["Date", "at DESC"] }; db.query(`SELECT 1 FROM t ORDER BY ${ORDRES[tri][1]}`);',
            'const n = Math.min(parseInt(req.query.n, 10), 50); db.query(`SELECT 1 FROM t LIMIT ${n}`);',
            'db.query(`SELECT * FROM ${escapeId(table)} WHERE id = ?`, [id]);',
            'function vis(u) { return u ? { ou: "a = ?", p: [u.id] } : { ou: "a = 1", p: [] }; } const v = vis(req.user); db.query(`SELECT 1 FROM t WHERE ${v.ou}`, v.p);',
            'for (const [table, ids] of [["a", x.a], ["b", x.b]]) db.query(`DELETE FROM ${table} WHERE id IN (?)`, [ids]);',
            'async function run(sql) { await db.query(sql); } run("ALTER TABLE t ADD c INT"); run(`DROP TABLE ${"t"}`);',
        ],
        invalid: [
            { code: 'db.query(`SELECT * FROM t WHERE id = ${id}`);', errors: 1 },
            { code: 'db.query("SELECT * FROM t WHERE nom = \'" + req.body.nom + "\'");', errors: 1 },
            { code: 'const tri = req.query.tri; db.query(`SELECT 1 FROM t ORDER BY ${tri}`);', errors: 1 },
            { code: 'const ou = ["a = ?"]; ou.push("b = " + req.query.b); db.query(`SELECT 1 FROM t WHERE ${ou.join(" AND ")}`);', errors: 1 },
            { code: 'let c = "a"; c = req.query.c; db.query(`SELECT ${c} FROM t`);', errors: 1 },
            { code: 'const cols = Object.keys(req.body); db.query(`INSERT INTO t (${cols.join(",")}) VALUES (?)`, [v]);', errors: 1 },
            { code: 'async function run(sql) { await db.query(sql); } run("ALTER TABLE t"); run("DROP TABLE " + req.query.t);', errors: 1 },
            { code: 'function vis(u) { return { ou: "a = " + u.id, p: [] }; } db.query(`SELECT 1 FROM t WHERE ${vis(req.user).ou}`);', errors: 1 },
            { code: 'const { a } = req.query; db.query(`SELECT ${a}`);', errors: 1 },
            { code: 'pageSql(p, `SELECT * FROM t WHERE x = ${x}`, [], "ORDER BY " + req.query.o);', errors: 2 },
        ],
    });
});
