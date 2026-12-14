## Ce que change cette PR

<!-- En une ou deux phrases : le problème, et ce qui est différent après. -->

Issue liée : <!-- Closes #… -->

## Comment c'est vérifié

<!-- Tests ajoutés, scénario testé à la main, plateforme(s) essayée(s). -->

## Avant de demander la fusion

- [ ] `npm run lint` et `npm test` passent
- [ ] Asset modifié chargé par une page → `npm run gen-precache`
- [ ] Extension modifiée → `npm run gen-ext-hashes`
- [ ] Nouvelle page → `npm run gen-meta`
- [ ] Cette branche part de `main`, pas d'une autre PR (sinon : fusionner la précédente d'abord)
- [ ] Changement visible pour l'utilisateur → une ligne sous `## Non publié` dans `CHANGELOG.md`
- [ ] Migration de base → la version précédente tourne encore sur le nouveau schéma ([docs/exploitation.md](../docs/exploitation.md), section 4)
- [ ] Aucune donnée personnelle ni secret dans le diff
