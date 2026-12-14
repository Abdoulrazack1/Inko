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
- [ ] Changement visible pour l'utilisateur → entrée dans `CHANGELOG.md`
- [ ] Migration de base → la version précédente tourne encore sur le nouveau schéma ([docs/guides/exploitation.md](../docs/guides/exploitation.md), section 4)
- [ ] Aucune donnée personnelle ni secret dans le diff
