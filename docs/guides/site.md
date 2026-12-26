# Site de présentation et démonstration

Une page qui présente Inko, et l'application elle-même à essayer dans le
navigateur, sans rien installer. **Rien ne la met en ligne** : aucun workflow ne la
publie, c'est à faire à la main le jour voulu.

```bash
npm run gen-site                 # construit dist/site
npm run gen-site -- --servir     # et l'ouvre sur http://127.0.0.1:4173
npm run gen-site -- --captures   # refait aussi les images de la page
```

## Ce qu'il y a dedans

| Fichier | Rôle |
|---|---|
| `site/index.html`, `site/site.css` | la page de présentation, sans script |
| `site/demo.js` | les œuvres de la démonstration, à la place des sources |
| `site/captures/` | les images de la page, prises dans la démonstration |
| `scripts/build/gen-site.js` | l'assemblage |

La démonstration est le paquet du téléphone, sans PC. Elle suit donc l'application
sans travail en plus, et le centre d'aide du site est celui de l'application.

- **Aucune donnée** : les séries sont inventées et leurs planches dessinées dans le
  dépôt. Les estampes et les fables sont du domaine public.
- **Aucun autre site contacté** : une règle de sécurité posée dans chaque page
  l'interdit au navigateur, et les extensions ne sont pas copiées.
- **Rien n'est envoyé** : ce que fait le visiteur reste dans son navigateur.

Les liens de téléchargement sont lus dans le `README.md` : une nouvelle version n'a
rien à changer ici.

## Le mettre en ligne, un jour

`dist/site` se dépose tel quel sur un hébergement de fichiers, **à la racine d'un
nom de domaine**. Une adresse comme `exemple.github.io/Inko/` ne convient pas :
l'application cherche ses fichiers sous `/assets`.
