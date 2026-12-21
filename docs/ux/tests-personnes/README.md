# Tests avec des personnes (UXD-30)

À chaque version, cinq personnes essaient Inko pendant qu'on les regarde, sans les aider. Cinq suffisent pour trouver l'essentiel des problèmes ; au-delà, on revoit surtout les mêmes.

## Avant

- Prendre des personnes qui n'ont jamais vu l'écran testé. Au moins une sur téléphone, une au clavier seul.
- Préparer une installation de démonstration, jamais la vraie base.
- Ouvrir aussi la page en pseudo-langue (`?langue=pseudo`) : les textes sont allongés de 40 %, ce qui montre les boutons qui débordent avant toute traduction.

## Pendant (20 minutes)

Donner les tâches une à une, à voix haute, sans dire où cliquer :

1. Trouver une série et l'ajouter à la bibliothèque.
2. Lire le premier chapitre, puis reprendre au même endroit le lendemain.
3. Télécharger trois chapitres pour les lire sans réseau.
4. Changer le thème et la taille du texte.
5. Retrouver une série qu'on a retirée par erreur.

Noter pour chacune : réussie ou non, le temps, et chaque hésitation (avec la page et ce que la personne a dit).

## Après

La personne remplit le questionnaire SUS ci-dessous, de 1 (pas du tout d'accord) à 5 (tout à fait d'accord).

1. Je pense que j'utiliserais Inko souvent.
2. Je l'ai trouvé inutilement compliqué.
3. Je l'ai trouvé facile à utiliser.
4. Je pense que j'aurais besoin d'aide pour m'en servir.
5. Les fonctions sont bien reliées entre elles.
6. J'ai trouvé trop d'incohérences.
7. La plupart des gens apprendraient vite à s'en servir.
8. Je l'ai trouvé pénible à utiliser.
9. Je me suis senti·e en confiance.
10. J'ai dû apprendre beaucoup de choses avant de m'en servir.

Les réponses vont dans `docs/ux/tests-personnes/<version>.csv`, une ligne par personne (un code, pas un nom) :

```
# code, q1 … q10
P1, 4, 2, 4, 1, 4, 2, 5, 1, 4, 2
```

Puis : `node scripts/qualite/sus.js docs/ux/tests-personnes/<version>.csv`. Au-dessus de 68, Inko est jugé plus facile que la moyenne. Le score d'une version se compare à celui de la précédente, pas à un absolu.
