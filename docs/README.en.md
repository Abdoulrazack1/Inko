<div align="center">

<img src="../web/assets/img/icon.svg" width="96" alt="Inko">

# Inko

**Manga, light novels and books in one app — local, no account, no ads.**

[Français](../README.md) · **English**

</div>

Inko is a personal reader in the spirit of Mihon / Tachiyomi, built for the
computer **and** the phone. You install it and you read: your library, your
progress and your reading journal stay with you. An open extension system
brings the sources; everything else (reader, tracking, notifications, offline
reading, statistics) is built in.

The interface is available in French and English. This page is a summary in
English; the full documentation, including the parts not translated here, is
in the [French README](../README.md).

## Why Inko

Like Mihon, **Inko has no login screen**. Each installation is personal: on
first launch the app creates your local profile, and everything belongs to
you. The only external account is **optional**: AniList, to sync progress,
statuses and ratings.

- Manga **and** novels **and** books in the same library
- A native Windows app, an Android app, and an installable web app (PWA)
- Real offline reading, even when the computer that hosts Inko is off
- New-chapter notifications, a private reading journal, statistics
- Local EPUB / CBZ / PDF import
- Moving a series to another source without losing your reading history
- No ads, no telemetry

## Install

### Windows

1. Download [`Inko-Setup.exe`](https://github.com/Abdoulrazack1/Inko/releases/latest/download/Inko-Setup.exe) and run it.
2. Windows may show "unknown publisher": the installer is **not signed**.
   Compare its checksum with
   [`SHA256SUMS`](https://github.com/Abdoulrazack1/Inko/releases/latest/download/SHA256SUMS)
   first, then choose **More info → Run anyway**.
   ```powershell
   Get-FileHash .\Inko-Setup.exe -Algorithm SHA256
   ```

Requires Windows 10 or 11 (WebView2). No database to install: Inko ships its
own **MariaDB** when no MySQL server answers. Updates are offered inside the
app.

### Android

Download the APK from the
[releases page](https://github.com/Abdoulrazack1/Inko/releases) (tags
`mobile-v*`), allow installing from unknown sources, then open the app.
Requires Android 8 (API 26) or later.

The phone works **on its own**: it keeps its own library and queries the
sources it can run itself. When the computer that hosts Inko is reachable, it
syncs with it. To pair it, open **Settings → Devices → Connect a device** on
the computer and scan the code (single use, valid two minutes).

### Without installing: the PWA

Open an Inko instance in a browser, then "Install app" / "Add to home screen".

### From source

Requires Node **22 or later** and MySQL 8 or MariaDB.

```bash
git clone https://github.com/Abdoulrazack1/Inko.git
cd Inko
npm install
cd server && npm install
cp .env.example .env        # then adjust DB_* if needed
npm run init-db             # creates the database and the schema
npm start                   # http://localhost:8088 — no account to create
```

Every environment variable is listed (in French) in
[`docs/guides/variables-environnement.md`](guides/variables-environnement.md).

### Docker

```bash
docker compose up -d        # Node 22 backend + MySQL 8, with a HEALTHCHECK
```

The published image is built for amd64 and arm64. Synology, Unraid and Raspberry Pi
setup is described (in French) in [docs/guides/docker-nas.md](guides/docker-nas.md).

## Sources and extensions

Content sources are **independent modules** (`server/extensions/<id>/index.js`),
installed and updated from the **Sources** page. Updates come from a pinned
release of this repository and are **checked against a SHA-256 checksum**
before anything is written to disk.

| Source | Type | Language |
|---|---|:---:|
| MangaDex | manga (images) | multi |
| Weeb Central | manga (images) | en |
| SushiScan | manga (images) | fr |
| NovelFull | novel | en |
| NovelBin | novel | en |
| Royal Road | novel | en |
| Chireads | novel | fr |
| Project Gutenberg | book | multi |
| Livres en français | book | fr |
| Wikisource | book | fr |
| Wikisource (anglais) | book | en |
| Internet Archive | book (images) | multi |
| Gallica | book (images) | fr |

**A source depends on a third-party website**, which can change its pages,
limit access, or put an anti-bot check in front of them at any time. The
**Sources** page shows the live state, and its **Try** button runs the whole
chain (search, details, chapters, pages or text) on one series and tells you
which step fails. Inko does not bypass anti-bot protections.

### Writing an extension

- The contract: [`server/lib/source-interface.js`](../server/lib/source-interface.js),
  with runnable examples in
  [`server/extensions/exemples.js`](../server/extensions/exemples.js).
- Editor autocompletion, no build step:
  [`extensions-community/extension.d.ts`](../extensions-community/extension.d.ts)
  (`// @ts-check` + `/** @type {import('../extension').Source} */`).
- Offline contract tests: each source is replayed against frozen responses
  (`test/fixtures/extensions/`). A red live check with a green contract test
  means the **site** changed; a red contract test means the **code** did.
  Record a fixture with `npm run ext:enregistrer -- <id>`.

## Legal

Inko is a **reading framework**. It does not host, copy or distribute any
work. The extensions it ships describe *how to query* a website; nothing is
downloaded until a user explicitly asks to read it, and requests are made on
that user's behalf. See [`NOTICE.md`](../NOTICE.md) (French) for the full notice.

## Documentation

These documents are in French:

- [Architecture](conception/architecture.md): components, critical flows, design decisions
- [Help / FAQ](guides/aide.md): a source stops working, backups, pairing a phone
- [Current audit](audit/AUDIT-2026-11-24.md)
- [Security policy](../.github/SECURITY.md): report a vulnerability privately via
  [GitHub security advisories](https://github.com/Abdoulrazack1/Inko/security/advisories/new)

## Contributing

Issues and pull requests are welcome, in English or in French. Please read
[`CONTRIBUTING.md`](../.github/CONTRIBUTING.md) and the
[code of conduct](../.github/CODE_OF_CONDUCT.md). To report a broken source, attach the
report of the **Try** button.

## License

[Apache 2.0](../LICENSE).
