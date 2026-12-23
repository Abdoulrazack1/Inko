# Les jetons de style

`jetons.json` est la source unique des couleurs, tailles, rayons, espaces, polices, durées et ombres d'Inko. Il suit le format du W3C ([Design Tokens 2025.10](https://www.w3.org/community/reports/design-tokens/CG-FINAL-format-20251028/)) : un ensemble de base, et un modificateur `edition` à quatre contextes (`clair`, `sombre`, `noir`, `contraste`).

## Changer une valeur

1. Change-la dans `jetons.json`. Pour une couleur, `hex` fait foi : `components` se recalcule tout seul.
2. Lance `node scripts/build/gen-jetons.js`.

| Sortie | Ce qui est écrit |
|---|---|
| `web/assets/css/global.css` | les valeurs des blocs `:root` et `html[data-theme=…]`, sans toucher aux commentaires |
| `android/app/src/main/res/values/colors.xml` | le widget et les écrans de démarrage |
| `web/assets/js/theme.js` | la couleur de la barre du navigateur |
| `design/figma/inko-<édition>.tokens.json` | un fichier par mode, pour Figma |

Un test échoue si une sortie n'a plus la valeur de la source, ou si un jeton est écrit dans la feuille sans être ici. Le nom d'un jeton est celui de sa propriété CSS : `bg2` devient `--bg2`.

`--transition-etat` et `--glass-blur` restent écrits dans la feuille : le format n'a pas de type pour une liste de transitions ni pour un filtre. Les textes qui suivent la largeur de l'écran portent leur formule dans `$extensions.app.inko.fluide`.

## Dans Figma

Panneau **Variables**, crée une collection, puis importe les quatre fichiers de `figma/` ensemble : chacun devient un mode. Figma n'a pas de variable pour les ombres ni les transitions : elles n'y sont pas. Les fichiers de `figma/` se régénèrent : ne les corrige pas à la main.
