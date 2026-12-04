## Ce qui change

<!-- Le problème, en une phrase ; puis ce que la PR fait. Cite l'identifiant d'audit s'il y en a un (SEC-05, COV-03…). -->

## Comment c'est vérifié

<!-- Tests ajoutés, mesure avant/après, capture avant/après pour un changement visible. -->

## Avant d'ouvrir

- [ ] `npm test` (front) et `cd server && REQUIRE_DB_TESTS=1 npm test` passent
- [ ] Les fichiers générés sont à jour : `node scripts-ci/gen-precache.js`, `node scripts-ci/gen-openapi.js` (si une route change), `node scripts-ci/check-i18n.js --check`
- [ ] Une nouvelle variable d'environnement est documentée dans `docs/variables-environnement.md`
- [ ] Extension modifiée : version montée, `changelog.json`, `npm run gen-ext-hashes`, fixture réenregistrée (`npm run ext:enregistrer -- <id>`)
- [ ] Une nouvelle source arrive avec sa fixture de contrat (ou une raison dans `SANS_FIXTURE`)
- [ ] Aucun secret, aucune donnée personnelle ; les tests n'écrivent que dans des bases jetables (`inko_test_*`)
