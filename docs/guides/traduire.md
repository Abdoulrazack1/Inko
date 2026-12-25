# Traduire Inko

Inko est écrit en français. L'anglais, l'espagnol, le portugais, l'allemand et
l'italien sont complets. Ces quatre derniers n'ont pas encore été relus par des
personnes dont c'est la langue : une correction est toujours bienvenue. Une
langue est proposée dans l'app à partir de 90 % ; ce qui lui manque s'affiche
alors en anglais. Aucune connaissance du code n'est demandée.

## Compléter ou corriger une langue

Chaque langue est un seul fichier : `web/assets/i18n/es.json` pour l'espagnol,
`pt.json`, `de.json`, `it.json`. Il contient :

| Partie | Ce qu'elle contient |
|---|---|
| `langue` | le nom de la langue, écrit dans cette langue ; son code pour les dates ; le mot « et » avec ses espaces |
| `strings` | le texte français exact, puis sa traduction |
| `patterns` | les textes qui contiennent un nombre ou un nom |
| `keys` | quelques textes du menu |

Pour savoir ce qui reste, avec l'anglais en regard :

```
node scripts/qualite/check-langues.js --manque es
```

Copie les lignes que tu veux traduire dans `strings`, et remplace l'anglais par
ta traduction. Le texte français, à gauche, ne se touche pas : c'est lui
qu'Inko cherche à l'écran.

Dans `patterns`, `$1` et `$2` sont les trous : « `Page $1 of $2` » devient
« `Página $1 de $2` ». Ils peuvent changer de place, mais il en faut autant.
« `(s)` » après un mot s'accorde tout seul avec le nombre qui précède :
« `$1 capítulo(s)` » donne « 1 capítulo » et « 3 capítulos ». L'allemand a aussi
« `(n)` », « `(en)` », « `(e)` » et « `(se)` ». Quand le mot change autrement, écris
les deux formes : « `$1 {capitolo letto|capitoli letti}` ».

Quand c'est fait :

```
node scripts/qualite/check-langues.js --ecrire
```

La commande range le fichier, retire les textes qui n'existent plus dans l'app,
et signale les erreurs. Pour relire ta traduction à l'écran avant qu'elle soit
proposée, ajoute `?langue=es` à l'adresse d'une page. Il reste à ouvrir une demande de fusion.

## Commencer une nouvelle langue

```
node scripts/qualite/check-langues.js --nouvelle nl Nederlands nl-NL " en "
```

Elle apparaît dans **Paramètres › Lecture et apparence** à partir de 90 %. Ajoute-la
alors aussi au premier écran, `web/bienvenue.html` : un test le rappelle. Les langues qui s'écrivent de droite
à gauche demandent encore du travail dans l'app : ouvre un ticket avant de t'y
mettre.

## L'application Android

Les widgets, les raccourcis et les notifications suivent la langue du téléphone.
Leurs textes sont dans `android/app/src/main/res/values-es/strings.xml` (et
`values-pt`, `values-de`, `values-it`). Là, tous les noms doivent être présents.

## Le ton

- On s'adresse à une seule personne, simplement : « tú », « você », « du », « tu ».
- Des phrases courtes, des mots de tous les jours. Pas de jargon.
- Une même action garde le même mot partout ; voir le
  [lexique](lexique.md).
- Les noms propres ne se traduisent pas : Inko, AniList, WeebCentral.
