# Documentation d'Inko

Tout ce qui n'est pas le code est ici, rangé selon la question qu'on se pose.

| Je veux… | Je vais voir | Dedans |
|---|---|---|
| **utiliser, installer, dépanner** | [`guides/`](guides/) | [aide et FAQ](guides/aide.md), [variables d'environnement](guides/variables-environnement.md), [notifications push](guides/notifications-push.md), [magasins Android](guides/magasins-android.md), [signature Android](guides/android-signature.md), [lexique des termes de l'interface](guides/lexique.md), [traduire Inko](guides/traduire.md), [site de présentation](guides/site.md) |
| **faire tourner Inko en production** | [`guides/exploitation.md`](guides/exploitation.md) | mises à jour, alertes, retour arrière, migrations, incidents |
| **comprendre comment c'est construit** | [`conception/`](conception/) | [architecture](conception/architecture.md), [dette technique](conception/dette-technique.md), [autonomie mobile](conception/autonomie-mobile.txt) |
| **savoir où en est la qualité** | [`audit/`](audit/) | l'[audit en cours](audit/AUDIT-2026-11-24.md), ses [rapports générés](audit/rapports/), les [audits précédents](audit/archives/) |
| **voir les décisions d'interface** | [`ux/`](ux/) | rapport et stratégie UX, relevés, captures |
| **faire connaître Inko** | [`communication/`](communication/) | la [stratégie de lancement](communication/strategie-lancement.md), puis des brouillons de textes et une vidéo (à réécrire avant usage) |

## Conventions

- Les fichiers sont en **français**, nommés d'après leur contenu, sans date
  dans le nom sauf pour un audit (qui est un instantané).
- Les rapports de `audit/rapports/` sont **générés** par des scripts ou des
  tests de bout en bout : ne pas les éditer à la main, relancer la commande
  indiquée en tête de chaque fichier.
- Un document qui décrit un comportement du code cite le fichier concerné ; si
  le code bouge, le document bouge dans la même PR.
