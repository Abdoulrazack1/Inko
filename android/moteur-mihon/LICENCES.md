# Code repris dans ce module

- `eu/kanade/tachiyomi/**` : repris de [Suwayomi-Server](https://github.com/Suwayomi/Suwayomi-Server)
  (Mozilla Public License 2.0, https://mozilla.org/MPL/2.0/), qui le tient de Tachiyomi et de
  [Mihon](https://github.com/mihonapp/mihon) (Apache License 2.0,
  https://www.apache.org/licenses/LICENSE-2.0). Changements : les liens vers le serveur Suwayomi
  sont retirés. `NetworkHelper.kt`, `CloudflareInterceptor.kt` et `AppInfo.kt` sont écrits pour Inko.
- `app/inko/mihon/PontRx.kt` : repris de Suwayomi-Server (MPL 2.0), même code, autre paquet.
- `app/inko/mihon/NumeroChapitre.kt` : règles de `ChapterRecognition` de Mihon (Apache License 2.0), récrites.
- Le reste de `app/inko/mihon/` est écrit pour Inko.

Inko ne fournit aucun dépôt ni aucune extension, et ne contourne aucune protection :
un site qui refuse les applications reste refusé.
