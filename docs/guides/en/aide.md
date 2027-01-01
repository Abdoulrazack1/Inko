# Help: frequently asked questions

The English version of `docs/guides/aide.md`, section by section and in the same
order. The names in bold are the ones shown on the buttons and settings. The
line under each title names the French section and its fingerprint: when the
French text changes, `node scripts/build/gen-aide.js` says which section to
bring up to date here.

## A source has stopped responding
<!-- de : une-source-ne-repond-plus 49ca6855 -->

1. Open the **Sources** page and click **Try** on the source in question. The
   sandbox runs the whole chain on one series (search, details, chapters, pages
   or text) and says **which step** breaks.
2. Open the source's website in a browser. If it doesn't load, or shows a
   maintenance page, the site itself is down: Inko can't do anything about it,
   and the source will come back with it.
3. When a source fails several times in a row, Inko pauses it for a minute
   instead of making every page wait. The error message then offers **Search
   elsewhere**, which looks for the same work in the other sources.
4. If the site works and Inko fails, open an issue titled “A source has stopped
   working” and paste the report from the **Try** button.

Some sources (NovelBin, Royal Road) turn applications away with an anti-robot
page. Inko doesn't bypass these protections: the source stays marked as
unavailable.

## Move a series to another source
<!-- de : passer-une-serie-sur-une-autre-source 8f6670ba -->

On the series page, open the series menu › **Change source…**. You choose what
follows: favourite, progress, chapters read, notes, score out of 10, bookmarks;
the place of the series in your lists follows too. Chapters are matched by
number, and the result says which ones don't exist on the new source. It offers
**Undo migration**, which puts everything back as it was.

## Archive a series without removing it
<!-- de : archiver-une-serie-sans-la-retirer 2e2aa1ba -->

In the library, right-click (or long-press) a series, then **Archive**. It
leaves the views and is no longer checked, but its progress, its chapters read
and its notes stay. To find it again: **⋯** menu, **Archived series**, then
**Return to the library** on the series.

## Stop skipping lines when reading a novel
<!-- de : ne-plus-sauter-de-ligne-en-lisant-un-roman abcced44 -->

In the novel reader, **Settings** (**S** key), **Reading** section:
- **Reading ruler**: a clear band two lines high follows the mouse or your
  finger, and the rest of the page darkens.
- **Bionic reading**: the start of each word stays sharp, the end fades. The eye
  catches the start and guesses the rest. Search, selection and reading aloud
  don't change.

## Read a footnote without losing your line
<!-- de : lire-une-note-de-bas-de-page-sans-perdre-sa-ligne b5ee2245 -->

In a novel or an EPUB book, tap a note marker (such as **[1]**): the note opens
in a bubble right next to it. Esc, a tap elsewhere or a scroll closes it. **Go
to the note** takes you down to the note, as before.

## Rename a character in a novel
<!-- de : renommer-un-personnage-dans-un-roman 36df4d86 -->

When a translation changes a character's name along the way, select the name in
the text, then tap **Replace…** and type the name you want. It is replaced in
every chapter of the series. Only whole words are replaced, respecting capital
letters: “Lin” doesn't touch “Linda”. In the reading settings, **Name
replacements…** shows the list, one line per replacement (`Old → New`), for the
series or for the whole source. Delete a line to go back to the original text.

## Use my own CSS or script in novels
<!-- de : mettre-mon-css-ou-mon-script-dans-les-romans d66f3f03 -->

On a computer, open a chapter, then **Aa › Reading › Personal CSS and
script…**.

- **My CSS** changes the look of the chapter's text, and nothing else: the bars
  don't move. For example `p { text-indent: 1.5em; }`.
- **My script** receives the paragraphs and returns the ones to show. It
  contains a function `chapitre(paragraphes, infos)`; `infos` gives the `serie`,
  the number of the `chapitre`, its `titre`, the `source` and the `langue`.

A script can't see your account or your files, and can't go on the Internet.
After two seconds it is cut off and the chapter is shown as before. **Reset
everything**, at the top of the window, removes both. They stay on this
computer and don't move to your other devices.

## Change the language of the menus
<!-- de : changer-la-langue-des-menus 7be0adf9 -->

Open **Settings › Reading and appearance**, then choose under **Interface
language**. The page changes right away, without losing your place. On first
launch, the assistant asks the same question.

Inko speaks French, English, Spanish, Portuguese, German and Italian. This help
centre is in French and in English: the other languages show it in English.

This setting doesn't affect chapters. Their language is chosen just above, with
**Reading language**.

## Have someone try Inko
<!-- de : faire-essayer-inko-a-quelqu-un 049ea340 -->

To find out whether Inko is simple, lend it to someone who doesn't know it:
**Settings**, **Help**, **Have someone try Inko**.

There are five timed things to do, then ten sentences to rate from 1 to 5. Inko
turns them into a **score out of 100**: 68 is average, above 80 is very good. The
score of each version is kept, to see whether the next one does better.

Don't help during the test. Five people are enough to find most of the sticking
points. Nothing is sent: **Export** gives a table.

## Put Inko on an iPhone or an iPad
<!-- de : mettre-inko-sur-un-iphone-ou-un-ipad 656102a2 -->

There is no app to download: Inko goes on the home screen.

1. Open the address of your Inko in **Safari**.
2. Tap **Share**, then **Add to Home Screen**, then **Add**.
3. Open Inko from its new icon: it fills the screen.

Downloads and notifications need an **https** address. Without it, you can read as
long as the computer answers. Notifications also need iOS 16.4 or later.

## Turn pages with a headset or a watch
<!-- de : tourner-les-pages-avec-un-casque-ou-une-montre f2b093de -->

In the Android app: **Settings**, **This phone**, then **Turn pages with a headset
or a watch**.

- **Next** and **previous** change the page, in comics and novels.
- An earbud with a single button moves one page forward.
- A watch paired with the phone shows these buttons in its music controls.

While you read, these buttons no longer control the music. They go back to it as
soon as you leave the page. The **volume keys** turn pages too.

## Listen to a novel, even with the screen off
<!-- de : ecouter-un-roman-ecran-eteint-compris 76d4cbba -->

In the novel reader, or in an EPUB book from your files, tap the loudspeaker.
The voice starts at the first visible paragraph, follows the text word by word
and moves on to the next chapter by itself; the finished one is marked as read.

- **In the Android app**, turn the screen off or switch apps: the voice carries
  on. The lock screen shows pause, previous paragraph, next paragraph and next
  chapter. Headset buttons work too. Unplugging the headset or getting a call
  pauses it.
- **In a browser or the Windows app**, the page must stay open.

To start from a precise spot, select a few words, then **Listen from here**. If
you stop, the voice picks up at the same word next time.

Leaving the reader stops the voice: the reader is what fetches the chapters.

## Change the voice, its speed, or have it stop on its own
<!-- de : changer-la-voix-sa-vitesse-ou-l-arreter-toute-seule c03d71b9 -->

While listening, tap the sliders in the small bar at the bottom. There you
choose the **speed**, the **voice** and its pitch, and **Stop on its own**:
after 15 minutes to 1 hour, or at the end of the chapter. Every change is heard
right away.

The voice and its pitch are remembered per language: the one you choose for a
novel in French won't read a novel in English. On Android, **Add a voice** opens
the phone's settings, where you can download others.

If the hub's administrator has connected a voice engine, the list starts with
**Hub voices**: they sound far more natural. The sentence being spoken is shown
in the text. **Keep this chapter's audio** stores it on the device, to listen
without a network. If the hub stops responding, a voice on the device carries on
from the same place.

## Read a novel with my own font
<!-- de : lire-un-roman-avec-ma-propre-police 6cc1ba26 -->

In the novel reader, open the settings (**S** key), then **Import a font…**
under the four fonts on offer. Choose a TTF, OTF, WOFF or WOFF2 file of 5 MB at
most, for example OpenDyslexic or Atkinson Hyperlegible. It appears next to
**Airy** and stays on this device only. **Remove my font** deletes it and goes
back to the original font.

## Adjust the text of a novel
<!-- de : regler-le-texte-d-un-roman dd4e5e9e -->

In the novel reader or in an imported book, **Aa** (**S** key) opens the
settings. Each choice applies right away, behind them:

- **Paper and text**: the colour of the paper, the size, the font.
- **Layout**: alignment, line spacing, line width, space between paragraphs,
  margins, hyphenation of long words.
- **Reading**: scrolling or pages, reading ruler, bionic reading, text clean-up.
  An imported book doesn't have this section.

**Same as Inko** follows the app's theme, light by day and dark by night if you
set it that way. The other papers only change the reading.

## Read a novel in Japanese, Chinese, Korean or Arabic
<!-- de : lire-un-roman-en-japonais-chinois-coreen-ou-arabe bffda4ab -->

Nothing to set: Inko recognises the script of the text, even when the source
announces another language.

- **Arabic and Hebrew**: the text reads from right to left. In page mode, what
  comes next is on the left: **←** arrow, or a tap on the left edge.
- **Japanese and Chinese**: lines break in the right places, and the time left
  counts characters.
- **Korean**: words are never cut in the middle.

The same goes for an imported book (EPUB, MOBI, FB2), even if the file announces
another language.

## Read a CBZ or a PDF page by page
<!-- de : lire-un-cbz-ou-un-pdf-page-par-page c3da196a -->

Open the file, then **Aa** (**S** key):

- **Display**: scrolling, one page, or two pages side by side. The first page,
  the cover, stays alone.
- **Reading direction**: to the right for a comic, to the left for a manga.

Inko remembers your choice for each file. To turn the page: the arrow keys,
**Space**, a click on either side of the page, or a swipe on a phone. **F** goes
full screen.

## Find a reader setting
<!-- de : trouver-un-reglage-du-lecteur 884ffc0a -->

In the reader, **Settings** (**S** key) opens on four sections:

- **Page**: reading mode and direction, fit, gap, double pages.
- **Image**: background, brightness, warm light, colours, quality.
- **Gestures**: where to tap to turn the page, scrolling, keyboard.
- **Reading**: when to count a chapter as read, a reminder to stop.

At the bottom, **For this series only** keeps the background, the direction, the
fit and the colours for the open series, without touching the others.

## Read on a tablet or with the phone turned sideways
<!-- de : lire-sur-une-tablette-ou-en-tournant-le-telephone 432a39c8 -->

On a tablet lying flat, manga opens as a double page by itself, like a book.
Turn it upright and you go back to one page at a time. To keep a single page,
choose “Page” in the reader's settings.

With the phone on its side, the page takes the full width so that speech bubbles
stay readable. Tap “next”: you move down within the page, and it only turns once
you reach the bottom. To see the whole page again, uncheck “Wide page in
landscape” in the reader's settings, “Page” section.

A novel read in “Pages” mode opens on two columns as soon as the screen is wide
enough.

## Slide the pages when turning them
<!-- de : faire-glisser-les-pages-en-les-tournant c1cbd174 -->

In the reader, **Settings** (**S** key), **Gestures** section, **From one page
to the next**: **Direct** (the page changes at once), **Slide** (it comes from
the side you read towards) or **Fade**. If animations are reduced, on the device
or in **Settings**, pages always change at once.

## Invite someone to my hub
<!-- de : inviter-quelqu-un-sur-mon-hub 1001cac4 -->

In **Settings**, on the **Accounts and reports** card (administrators of a hub
with several accounts), **Account creation** offers three choices: **Open**, **By
invitation** or **Closed**. By invitation, **Create an invitation link** gives a
link valid for 1, 7 or 30 days, and only once. Copy it right away: it won't be
shown again. The person opens it, and the sign-up form is already filled in with
their code. **Remove** cancels a link that hasn't been used yet.

## Export my downloads as CBZ
<!-- de : exporter-mes-telechargements-en-cbz a6216c10 -->

In **Downloads**, **Export as CBZ** under a series creates an archive that every
comic reader can open (as can Komga or Kavita), with a ComicInfo.xml file:
title, number of chapters and pages, source, language. For several series, tap
**Select**, tick them, then **Export as CBZ**: you get one archive containing a
CBZ per series. Nothing is downloaded again: only the pages already on the
device are included, and novels are left out.

## Follow a reading path
<!-- de : suivre-un-parcours-de-lecture 52fa4a14 -->

**Catalogue › Trending › Reading paths** offers classics to read in order:
mysteries, science fiction, sport, webtoons, novels… A series marked
**Finished** in your library counts by itself. For a work read elsewhere, tap
**Already read**.

**Follow this path** puts the next step on your home page, on all your devices.
**On your home page** takes it off.

## Arrange my home page
<!-- de : composer-mon-accueil ac98fa3c -->

At the bottom of the home page, **Customise the home page** lets you hide and
reorder the blocks. **Add a shelf from my library** adds one more: a category, a
tag, a status, the series furthest behind, or the ones left aside (chapters are
waiting and nothing has been read for 30 days). Eight shelves at most; ✕ removes
one, **Reset** goes back to the original home page.

## Group my library
<!-- de : regrouper-ma-bibliotheque b205a8f5 -->

Next to the sorting, the **No grouping** list lets you split the library into
sections: by status, by source, by author, by category, or manga and novels. The
sorting you chose applies within each section. Tap a section's title to fold or
unfold it; Inko remembers. The author is the one entered on the series page
(**Edit details**).

## Act on several series at once
<!-- de : agir-sur-plusieurs-series-d-un-coup 5b578df8 -->

In the **Library**, tap **Select**, then the series you want (or **All**). A bar
appears at the bottom; actions that don't fit in it, such as status, tags or
export, are behind **More**:

- **Mark as read** marks every chapter of the chosen series. **Cancel**, right
  after, only removes what was just marked.
- **Download…** queues the next 5 or 10 unread chapters of each series, or all
  of them. Novels are downloaded from their reader.
- **Export** saves a table (CSV) of the chosen series, to open in a spreadsheet.

## Create a list and sort it
<!-- de : creer-une-liste-et-la-ranger 1b220d31 -->

**My lists › New list**, then **Add a series** from its page. **Continue** opens
the first series already started, and the line under the title counts the ones
you have finished.

From the catalogue, a series page or the library, **Add to a list** shows your
lists: tap one to put the series in it, tap it again to take it out. In the
library, choose several series then **List…** to file them all at once.

**Organise** shows one row per series: drag the handle to move it (on the
keyboard, up or down arrow), the bin removes it. **My order** keeps this
arrangement; the other sortings don't touch it.

A **smart list** fills itself with the series from your library that match your
criteria. Its criteria are set behind **⋯ › Set the criteria**. Below your
lists, four are ready-made: **To catch up on**, **Left aside**, **Favorites**
and **To start**. Tap the one you want, then save.

## Fill a list together
<!-- de : remplir-une-liste-a-plusieurs 5d875a9b -->

From a list, **⋯ › Invite someone** shows the accounts on your hub. **Can
edit**: add, remove and sort series. **Can view**: see it, up to date, without
touching it. The person is told by the bell, and the list appears in their **My
lists** with your name.

Under each series, you can see who added it. The list's name, the guests and its
deletion stay with its author; a guest can leave whenever they want (**⋯ › Leave
the list**).

## Follow or report someone's list
<!-- de : suivre-ou-signaler-la-liste-de-quelqu-un 4bb10766 -->

On a list's public page, **Follow** puts it in **My lists › Followed lists**:
it's the original, which updates when its author adds series (to make your own
version, **Copy to my lists**). **Unfollow** removes it. **⋯ › Report** sends the
list to the hub's administrators with the reason you give; they can make it
private.

**On the phone, without a PC**: **My lists › Open a link**, then paste the link
you received. **Follow** and **Copy to my lists** work the same way. The phone
asks the PC of the person sharing it for the list: if it is off, you see your
last copy. An address starting with `192.168` only opens on the same Wi-Fi as
that PC.

## Show a list to someone next to me
<!-- de : montrer-une-liste-a-quelqu-un-a-cote-de-moi 39af6735 -->

Open the list, then **⋯ › Share**. If it is private, Inko offers to make it
public. A QR code appears: the person scans it with their phone's camera and the
list opens, without an account. The link is also shown below, with **Copy the
link** and **Send…**. **⋯ › Make private** closes it: the link no longer opens.

## Find sharper images
<!-- de : trouver-des-images-plus-nettes 126d481c -->

A blurry page often comes from the source, not from your screen. In the reader,
**Settings › Look for sharper images** measures the chapter in every source that
has the series, and opens the best one next to yours.

The width of the images is written in pixels: the larger it is, the finer the
image. **Sharper** only appears if the difference shows. If the series is in
your library, **Use this source** moves your reading there; you can undo it.

## Remember a series left aside
<!-- de : me-souvenir-d-une-serie-laissee-de-cote ef9db2e5 -->

On the page of a series you haven't opened for two weeks, **Where were you?**
shows the last five pages you saw again (or, for a novel, the last sentences
read) and your last note.

Nothing there goes past where you stopped: not one page more, nor the note of a
later chapter. Tap a page to go back to it. The cross hides this reminder until
the next break; **⋯ › Where was I?** shows it whenever you want.

## Remind me to pick a series up again
<!-- de : me-rappeler-de-reprendre-une-serie 0c01046f -->

On the page of a series in your library, the library button offers **Remind
me…**: in one week, two weeks, one month or three months, or when 5, 10, 20 or 50
unread chapters are waiting. The reminder arrives in your notifications, then
clears itself. A new choice replaces the old one; **Remove the reminder** cancels
it.

## Note when I started and finished a series
<!-- de : noter-quand-j-ai-commence-et-fini-une-serie 52888156 -->

On a series page, under **My review**, the **My dates** block keeps the day you
started it, the day you finished it, and the number of rereads. If you have
already read some chapters, Inko suggests these dates from your reading:
**Resume** fills them in, and you can correct them before **Save my dates**. They
follow your account and its exports.

## Send my journal to Obsidian or Readwise
<!-- de : envoyer-mon-journal-vers-obsidian-ou-readwise 88952555 -->

In the **Journal**, **⋯** menu, then **Send to Obsidian or Readwise**. Once
connected, each note leaves by itself half a minute after you write it.

- **A folder**: give the path of your Obsidian vault, or of any folder, on the
  computer that hosts Inko. Inko creates an **Inko** subfolder there with one
  file per series. It only writes between its two markers: add your links and
  remarks above or below, they stay. You can also rename the file. If you delete
  the markers, Inko leaves the file as it is and tells you. It never deletes
  anything in this folder.
- **Readwise**: paste the token from the page *readwise.io/access_token*. Your
  highlighted passages arrive with your comment as a note. A note corrected in
  Inko is corrected there; a note you delete stays there.

## See which genres I read most
<!-- de : voir-quels-genres-je-lis-le-plus 38fc29da -->

In **Statistics**, the **What you read** block shows your top five genres, with
their share of the chapters you have read. A genre opens its page in the
catalogue. It takes three genres for the block to appear. The genres are those
of the series pages already opened on this device. To the right of the year's
map, the total for each day of the week says when you read most.

## Know how long it takes me to catch up
<!-- de : savoir-combien-de-temps-il-me-faut-pour-rattraper a4442315 -->

In **Statistics**, the **Reading speed** block gives your average time per
chapter, measured over the last three months, then the time you would need to
read every overdue chapter of your current series, and the longest ones to catch
up: “You have 3 h 20 left”. It takes at least three days of reading in Inko to
get a figure. Chapters marked as read in bulk don't count.

## See what my reading time goes to
<!-- de : voir-a-quoi-je-passe-mon-temps-de-lecture ed8f9466 -->

In **Statistics**, the **Time by series, source, genre and author** block shows
the time spent reading, as a table. The **Series**, **Source**, **Genre** and
**Author** buttons change the grouping; the choice is remembered. Time counts
when you read in Inko: manga, novels and imported files. It stops when the page
goes to the background, or after ten minutes without a gesture. The genres are
those of the series pages already opened on this device, and a series with two
genres counts in both. The author comes from the series' details in your library.

## Set several reading goals
<!-- de : me-fixer-plusieurs-objectifs-de-lecture 031cfd78 -->

On the **Statistics** page, under the weekly goal and the yearly challenge, **Add
a goal** offers others: chapters, hours or finished series, per week, per month
or per year, for everything you read, for manga and webtoons, or for novels only.
Hours always count everything: reading time doesn't know which series is open.
Six goals at most; **Remove** can be undone with **Cancel**.

## Add a profile picture
<!-- de : mettre-une-photo-de-profil 59397faf -->

On your profile, **Edit** then **Import a photo…**: choose an image, drag it and
adjust the zoom to pick what stays in the circle, then **Use this photo**. It is
shrunk on your device before being sent; the original photo doesn't leave your
device. **Remove the photo** puts your letter or emoji back. If your profile is
private, only you see the photo.

## Has someone tried to get into my account?
<!-- de : quelqu-un-a-t-il-essaye-d-entrer-dans-mon-compte c2aadd07 -->

**Settings**, **Active sessions** card, **Sign-in log** row, then **View**. The
last 100 sign-ins are there, successful or not, with the device, the address and
the time. If attempts have failed in the last 30 days, the row says so. An
address you don't know: change your password, then **Close the others**.

## Clear what I have read or looked at
<!-- de : effacer-ce-que-j-ai-lu-ou-regarde 6a3d9b5c -->

**Settings**, **Clear my traces** row, then **Choose…**. You tick what goes: what
this device keeps in memory (covers and pages seen, fine reading positions, where
reading aloud stopped), your reading history, your notifications. Your library,
your lists, your notes, your downloaded chapters and your settings stay.

## I mix up green and red
<!-- de : je-confonds-le-vert-et-le-rouge 0179888f -->

**Settings**, **Appearance** card, **Signal colours** row: **Red-green** replaces
green with blue and red with vermilion, **Blue-yellow** replaces blue with
purple. Only the colours that say “done”, “error”, “information” and “warning”
change; the accent colour stays the one you chose.

## Choose what my public profile shows
<!-- de : choisir-ce-que-mon-profil-public-montre b0735bd3 -->

Open “Profile”, then “Public profile”. Switches there say what others can see.
Your figures, your public lists, your library: the page changes at once.
“Private profile” only lets your username show.

“Choose my series” makes up your showcase. Tap the covers in the order you want
to show them. The first twelve open your profile, and all of them stay at the top
of your library.

“Public preview” shows you the page as someone who isn't signed in sees it.

## Be told about new chapters on my phone
<!-- de : etre-prevenu-des-nouveaux-chapitres-sur-mon-telephone 017bd4b4 -->

In the Android app, open **Settings › Devices** and turn on **New chapter notifications**. The phone then asks your hub itself what has come out, every fifteen minutes at most, even with the app closed.

Without a PC, it looks through your sources by itself, when you open the app and then several times a day when it is closed. Android picks the moment, and waits if the battery is low. The pace is chosen in **Notifications**, **⋯** menu, **When to notify me**. To silence a series, open its page.

To spare your data plan, turn on **Check only on Wi-Fi**: on mobile data, it waits. A connection shared from another phone doesn't count as Wi-Fi.

Which series to check, and how often? That is set in the library, on the updates tab, category by category. With a PC, the hub takes care of it: your phone doesn't contact any site.

## Get my notifications on Discord, Telegram or ntfy
<!-- de : recevoir-mes-notifications-sur-discord-telegram-ou-ntfy a3fc8e93 -->

On the **Notifications** page, open **Where to get them** (on a phone, in the
**⋯** menu), then **Add a channel**. Discord, Telegram, ntfy, Gotify and webhooks
work with or without a PC. Email needs a PC. A test is sent right away: if it
doesn't arrive, nothing is kept and Inko says what to correct.

Without a PC, the phone does the sending, as soon as it finds a new chapter.

## Remind me of a notification later
<!-- de : me-rappeler-une-notification-plus-tard 21e6b5b2 -->

On the **Notifications** page, each row has two buttons. **Later** makes it
disappear and brings it back, unread, in 1 hour, 3 hours, tomorrow or in a week.
**Archive** files it under the **Archived** filter: it is no longer deleted,
neither by **Clear read ones** nor after 30 days. **Put back** returns it to the
list.

## I removed series by mistake
<!-- de : j-ai-retire-des-series-par-erreur d25a9fba -->

Right after a removal, the message at the bottom of the screen offers **Cancel**:
the series come back with everything that went with them. On the server, a removed
series stays in a bin for **30 days** before being deleted. Before removing 10
series or more at once, Inko also makes a full backup.

## Back up and restore
<!-- de : sauvegarder-et-restaurer 908086cb -->

- **Settings › Data › Export my data**: a JSON file of your whole account.
  **Export an encrypted backup**: the same, protected by a phrase you choose.
- **Settings › Data › Import a backup**: reads one of these files back. Restoring
  **merges**: nothing you have today is deleted, and the state before it is
  itself backed up.
- **Settings › Automatic backups**: the hub makes a backup every day. Each row
  has a **Restore** button that first shows what it contains.
- **On a phone without a PC**, the same card keeps one copy a day when something
  has changed, and one before each import or return. **Return to this day** gives
  you back that day's library. These copies stay in the app: uninstalling it
  deletes them. **Export my data** puts one elsewhere.
- With a PC, each daily backup is at once **read back and restored as a trial**:
  the hub puts it back in the database under a temporary account, compares it
  with the file table by table, then undoes everything. The list says “checked”
  or “doesn't restore completely”; in the second case, administrators get a
  notification. The **Check** button runs the trial again on any backup
  (administrator).
- The files you imported yourself (EPUB, CBZ, PDF) are **not** in these backups.
  **Settings › Where my data is** gives their folder: copy it separately.
- **Settings › Where my data is** also says whether the disk is encrypted. If it
  isn't, whoever takes the computer can read your library. Windows can encrypt
  it: **Open the setting** takes you there. Keep its recovery key somewhere other
  than on this computer: without it, nobody can read the disk, you included.
- **Settings › Where my data is** also shows the free space on each folder's
  disk. Under 2 GB free (or 5% of the disk), the card writes it in red and
  administrators get a notification, once a day at most: free some space before
  backups fail.

If the app no longer starts, you can also restore from the command line, on the
PC that hosts Inko:

```powershell
cd server
node scripts/restore-backup.js --list
node scripts/restore-backup.js <file> --user <id> --dry-run
node scripts/restore-backup.js <file> --user <id>
```

`--dry-run` shows what would be restored without writing anything.

### Keep a copy somewhere other than this PC

All these backups live on the disk they protect. So that a failing disk or a
stolen PC doesn't take everything, open **Settings › Copy to another server**
(administrator) and choose where they go as well:

- **Nextcloud or NAS**: the folder's WebDAV address, your username and your
  password;
- **S3 storage** (Scaleway, OVH, Amazon, Backblaze B2, Cloudflare R2, or a MinIO
  of your own): the service's address, the bucket's name and a key. Create a key
  limited to this bucket, with the right to read, write, list and delete.

The copies are encrypted with a phrase you choose. Write it down somewhere other
than on this PC: without it, nobody can read them. **Copy now** tries the
setting, and **Retrieve the latest copy** brings it to a new PC.

For Google Drive or OneDrive, use the folder their app keeps in sync: point to it
with the `BACKUP_COPIE_DIR` variable. It also accepts an external disk or a
network share. Each backup is copied there, **always encrypted**, with the same
rotation. In the desktop app, the key is that of the installation; on a server,
also set `BACKUP_PASSPHRASE`, and keep this phrase somewhere other than on the
server. The state of the last copy is shown in **Settings › Instance health**.

To restore from a copy, give its full path to `restore-backup.js`.

## Go back to the original settings
<!-- de : revenir-aux-reglages-d-origine bd05d151 -->

In **Settings**, a changed setting carries a **↺** that puts it back to its
original value. **Reset reading** and **Reset appearance** do the same for the
whole section, and **Reset everything** (Appearance card, “Take all my settings
with me”) for all of them. A sheet first lists what will change. Your account,
your library and your notes aren't touched.

## Change device
<!-- de : changer-d-appareil 426ca3dc -->

**Settings › Data › Change device** guides the move from one PC or hub to
another:

1. On the old device, **I'm leaving from here** shows what goes and creates the
   file, protected by a passphrase if you want.
2. On the new one, sign in, then **I'm arriving here**: choose the file, look at
   what it contains, import.
3. Inko then compares the file with your account, category by category, and lists
   the sources to install so that all your series open.

Files imported by hand (EPUB, CBZ, PDF) don't travel with it: copy their folder
separately. To move a whole hub with all its accounts, copy an automatic backup
instead and restore it there.

## Connect a tracking service
<!-- de : relier-un-service-de-suivi e18ef01b -->

**Settings › Linked accounts** connects, besides AniList: MyAnimeList,
MangaUpdates, Kitsu, Shikimori, Bangumi and MangaBaka.

- **MangaUpdates, Kitsu**: username and password. The password is used once, to
  open the session; Inko doesn't keep it.
- **Bangumi, MangaBaka**: a personal token, created in your account on the
  service, to paste into Inko.
- **MyAnimeList, Shikimori**: the service's page opens, you accept, and you come
  back to Inko. The hub's administrator must first create the application (free)
  and enter its identifier: the **Set up** button on the same row explains what
  to do.

Tokens stay encrypted on the hub and don't leave in the export.

**On the phone, without a PC**, everything connects the same way. For
MyAnimeList and Shikimori, tap **Set up**, create your application (free) on the
service's site with the return address shown, `inko://suivi-retour`, then paste
its identifier into Inko. Updates leave while Inko is open. If you connect a PC
later, sign in to your services on the PC: it takes over.

### What I read leaves by itself

The library's menu opens the **Tracking services** page. Once your series are
matched, a chapter read, a status or a score goes to the service within the
minute. Inko never moves your progress back there: if you are further along on
it, nothing changes.

- **Sync queue** shows what is waiting, what has left and what didn't go through,
  with the reason. If the service is down, Inko tries again later and later for a
  day and a half; after that, **Retry** sends it again.
- The switch at the top of this tab stops automatic sending, service by service.
- **Differences** puts the two versions side by side: tap the one you keep.

AniList has its own sync, set in **Settings › Linked accounts**.

## Bring my Goodreads, Hardcover or MyAnimeList list
<!-- de : reprendre-ma-liste-goodreads-hardcover-ou-myanimelist 79d22e28 -->

**Settings › Data › Bring a list from elsewhere** reads the file these sites let
you download:

- **Goodreads**: “My Books”, then “Import and export”.
- **Hardcover, StoryGraph, Open Library**: the export of your library, in your
  account settings.
- **MyAnimeList, AniList, Mihon**: the export of your list or the app's backup.

Inko looks for each title in its sources. A book is only added if the title and
the author match; its status, score, review and dates follow. The others are
listed at the end: many recent novels aren't in any of Inko's sources. Importing
the same file twice doesn't create duplicates.

## Listen to an audiobook
<!-- de : ecouter-un-livre-audio c7539331 -->

In **Library › My files**, add an **M4B**, an **M4A** or **MP3** files (1 GB at
most per file). Inko reads the title, the author, the narrator, the length, the
cover and the chapters from the file. A book cut into several MP3s makes a single
card: the parts follow one another by themselves. If they have no tags, put them
in a folder named after the book and choose **A folder**: the number in the file
name gives the order.

Tap the cover to listen. You can skip thirty seconds, change chapter, set the
**speed** from 0.5 to 3, and ask it to stop in a few minutes or at the end of the
chapter with the **timer**. On the keyboard: space to play or pause, the arrows
to go back and forward, `N` and `P` to change chapter. The lock screen and the
headset control playback too.

Your place is kept on your account: you pick up at the same spot on another
device. After a long break, Inko goes back ten seconds to put you back in the
story. Listening time counts in your statistics.

The sound comes from the hub as you listen, so you must be able to reach it. On a
phone without a hub, the book is kept on the device and can be listened to
anywhere. A book protected by its shop (AAX) isn't read.

## Read my own files
<!-- de : lire-mes-propres-fichiers 41f957a4 -->

**Library › Import a file** accepts EPUB, PDF and CBZ, and also CBR, CB7 and CBT:
those are converted to CBZ on your device before being filed, pages in order. The
series, the number, the authors and the genres that the file declares
(ComicInfo.xml in a CBZ, details of an EPUB) are kept: volumes of the same series
are filed together. A file's **Details** button lets you correct everything:
title, cover, series, authors, genres, summary, and notes only you can see.

**MOBI**, **AZW3** and **FB2** books (older e-readers, Kindle) become EPUBs on
your device, with their table of contents, their images, their cover and their
notes. A book locked by its shop (DRM) isn't opened: Inko tells you so and files
nothing. The KFX format isn't read.

Your own texts can be imported too: a **.txt**, a **Markdown** (.md) or a
**Word** document (.docx) becomes an EPUB on your device before being filed.
Headings divide the chapters (in a .txt, a line on its own such as “Chapter 3”);
bold, italics, lists and quotes are kept. Images and tables in a Word document
aren't. In a folder imported whole, .txt and .md files are left aside (they are
often “read me” files): choose them one by one.

**A web address** fetches a book from its link (the link to the file, not to the
page that presents it). It also works on a phone without a PC.

**Import a whole folder** takes every readable file in a folder, subfolders
included (you can also drag it onto the import area). Those already in Inko are
skipped: if the import stopped along the way, run the same folder again and it
picks up where it was. An archive protected by a password can't be opened. A CBR
imported before this conversion existed must be deleted, then imported again.

**Settings › Watched folders** (administrator, on the computer that hosts Inko)
follows a whole folder without copying anything: its CBZ, EPUB, PDF and
audiobooks appear in **My files**, sorted by series and by volume. The series
comes from ComicInfo.xml or from the EPUB's details, otherwise from the
subfolder's name (“Lanfeust/Lanfeust T03.cbz”). Inko reads the folder again every
quarter of an hour: an added file appears, a deleted file disappears. **Read
again** does it right away. CBR, CB7 and CBT files aren't followed: import them
with **Import a file**, which converts them.

**On Android**, a book received by mail, in WhatsApp or found in **Files** opens
directly: **Open with › Inko**, or **Share › Inko**. It is added to your files if
it wasn't there, then opens in the reader. Share several files at once to add
them together.

**In the Windows app**, double-clicking a CBZ, CBR, CB7, CBT or EPUB opens it in
Inko: it is imported if it wasn't already, then opens in the reader. Dragging one
or more files onto the window does the same. An `inko://serie?id=…&source=…` link
(in a message, a shortcut) opens Inko on that page. To make Inko open these files
by default: right-click a file, **Open with › Choose another app**, **Inko**,
**Always**.

## Print my journal or my statistics
<!-- de : imprimer-mon-journal-ou-mes-statistiques 4dc055ef -->

In the **Reading journal**, **⋯ › Print** menu. In **Statistics**, the **Print**
button, at the bottom. For any other page: **Ctrl + K**, then **Print this page**,
or **Ctrl + P**.

Only the content comes out, on a white background, even if you use a dark theme.
Choose **Save as PDF** in the print window to keep a file. The Android app doesn't
print: use a computer.

## Read several series side by side on Windows
<!-- de : lire-plusieurs-series-cote-a-cote-sous-windows 79b30527 -->

In the Windows app, on a series page, the **⋯** menu of a chapter offers **Read in
another window**. Each series has its own, four at most, and each one reopens
where you left it. Another chapter of the same series replaces the one that is
open.

To make this the default: **Settings › Read in another window**.

## Open in Inko a series seen on another site
<!-- de : ouvrir-dans-inko-une-serie-vue-sur-un-autre-site b8a508ec -->

**Settings › From your browser** gives two tools, already set for your Inko.
**The bookmark** is dragged to the bookmarks bar: tap it on a series page. **The
extension** (Chrome, Edge, Brave, Opera) adds a button, a right-click on a link
or a word, and the shortcut **Alt + Shift + I**.

If the site is one of your sources, the series page opens. Otherwise, Inko looks
for the title read on the page. The extension only reads a page when you tap its
button. To change Inko's address: right-click the button, **Options**. On a
phone, the browser's **Share** menu does the same, once Inko is installed on the
home screen.

## Send a book to my e-reader
<!-- de : envoyer-un-livre-a-ma-liseuse 552c86ad -->

On the **My files** page, or in **Downloads**, open **⋯ › Send to my e-reader**.
A comic is converted to EPUB, at the size of an e-reader's screen.

- **With a PC** whose hub can send email: write your e-reader's address, and the
  book arrives there by itself.
- **In the Android app, without a PC**: **Send** opens the share sheet. Choose
  the Kindle app, an email or your online storage.
- Anywhere: **Save the file**, then copy it with a cable.

## Where do the files I export on my phone go?
<!-- de : ou-vont-les-fichiers-que-j-exporte-sur-mon-telephone 2854e9d3 -->

In the Android app, an exported backup, table or book goes to **Downloads**,
**Inko** folder. An image goes to your photos, **Inko** album. Before Android 10,
the phone asks you where to put each file.

## Read my library on an e-reader
<!-- de : lire-ma-bibliotheque-sur-une-liseuse 7daf6b3f -->

An e-reader or an app that speaks **OPDS** (KOReader, Moon+ Reader, Librera,
Panels, Thorium) can browse your library and read from it. In **Settings ›
E-readers (OPDS)**, tap **Open access**: you get an address, your name and a
token that serves as a password. Add them on the e-reader, under **OPDS
catalogues**. It must be on the same network as your hub, or be able to reach its
public address.

There you find what to resume, what is new, your library, your lists, your files,
and a search. In a series, a chapter can be read in two ways:

- **page by page**, if the e-reader allows it: in KOReader, tap the chapter then
  **Stream pages**;
- **whole**, by downloading it: a CBZ for a manga, an EPUB for a novel. It can
  then be read without a network.

Read page by page, the chapter also moves forward in Inko. Opening an old chapter
again never takes you back. If you want the e-reader to change nothing, turn off
**Keep my page**, on the same card.

A profile's limits also apply on the e-reader: allowed sources, rating, hours.

## Read my library in Mihon or Komikku
<!-- de : lire-ma-bibliotheque-dans-mihon-ou-komikku 5d3f521c -->

Inko answers like a **Komga** server. In **Settings › E-readers (OPDS)**, **Open
access** (or **New token**) gives the **Komga server** address: it ends with
`/api/komga`. In Mihon or Komikku, install the **Komga** extension, open its
settings, then copy this address, your name, and the token as the password. The
phone must be on the same network as your hub.

There you find the manga, webtoons and comics in your library, except archived
series; your lists are **collections** there. Novels have no pages: read them
through OPDS.

With the app's **Komga** tracking, what you read there is marked as read in Inko.
Tracking that lags behind never erases a reading. **Keep my page**, on the same
card, turns this off.

## Sync a Kobo e-reader
<!-- de : synchroniser-une-liseuse-kobo 962faf30 -->

A Kobo can take its books from Inko, without a cable or an extra app. In
**Settings › Devices and app › Kobo e-reader**, **Connect** gives a line to copy
into a file on the e-reader. You do it once:

1. plug the Kobo into a computer;
2. open `.kobo/Kobo/Kobo eReader.conf` (the `.kobo` folder is hidden);
3. under `[OneStoreServices]`, write down the `api_endpoint` line, then replace it
   with Inko's;
4. eject the Kobo, and tap **Sync**.

Your imported EPUBs arrive on the e-reader, on the same network as your hub. Your
page follows both ways, to the start of the chapter, including with KOReader. A
book deleted on the Kobo stays in Inko and doesn't come back to it.

**While the Kobo is connected to Inko, your Kobo store purchases no longer arrive
on it.** To go back to the store, put the old `api_endpoint` line back, then
**Remove** in Inko.

## Keep my page with KOReader
<!-- de : garder-ma-page-avec-koreader 0fcd9db8 -->

In **Settings › E-readers (OPDS)**, **Open access** (or **New token** for a token
created before this feature) gives a name, a token and the address of the sync
server. In KOReader, **Progress sync** plugin: **Custom sync server** with this
address (it ends with `/api/koreader`), then **Login** with the same name and the
token as the password. Don't choose **Register**: the account already exists in
Inko.

For a file imported into Inko, the position goes both ways: opened again in Inko,
the book resumes at the page read on the e-reader if it is more recent, and
KOReader offers the page read in Inko. For an EPUB, you resume at the start of the
chapter. **Close access** also stops the sync.

**Without a PC**, the Android app connects to the same server as your e-reader:
**Settings › Devices and app › KOReader**, then **Sign in** with the name and
password chosen in KOReader. The server offered is KOReader's; your own works
too. The same file must be on the e-reader and in **My files**. Only the file's
fingerprint and your page are sent, never the title.

## Follow new chapters in a feed reader or a calendar
<!-- de : suivre-mes-nouveautes-dans-un-lecteur-de-flux-ou-un-agenda 14f9444d -->

In **Settings**, **Feeds and calendar** card, tap **Create the addresses**. You
get two addresses, shown only once:

- **New chapters (RSS)**: to add to a feed reader (Feedly, NetNewsWire,
  Thunderbird). Each new chapter found by the background check appears there.
- **Releases (ICS)**: to add to a calendar, under “Subscribe by URL”. Series with
  a steady pace have their next likely release there.

The calendar or the reader must be able to reach the hub: on the same network, or
through your server's public address. Whoever knows an address can read these two
feeds, nothing else; **Turn off the addresses** makes them useless at once.

## Connect my Suwayomi, Komga or Kavita server
<!-- de : relier-mon-serveur-suwayomi-komga-ou-kavita 7f23e7e3 -->

The works on your server join Inko's catalogue, with tracking and downloads.
Nothing is changed on your server.

1. Open your server in a browser and copy its address. Usually: Suwayomi
   `http://192.168.1.20:4567`, Komga `http://192.168.1.20:25600`, Kavita
   `http://192.168.1.20:5000`. The number at the start is the address of the
   computer it runs on: `localhost` only works if that is also Inko's.
2. In Inko, open **Sources**, scroll down to **My servers**, then **Connect a
   server**.
3. Choose the server and paste its address.
   - **Suwayomi**: the username and password stay empty, unless you set one in
     its settings.
   - **Komga** and **Kavita**: paste an API key. It is created from your account,
     in Komga as in Kavita.
   - **Books (OPDS)**: Calibre-Web, COPS and the others, in OPDS 1 or 2. The
     address often ends with `/opds`. An EPUB can be read right away; a PDF, a CBZ
     or a Kindle book is added to **My files**.
4. With Suwayomi, then tick the sources to show. Its library is always added.

**Suwayomi has no sources?** They are installed in Suwayomi, not in Inko: add an
extension repository in its settings, install the extensions you want, then come
back here and tap **Edit** to tick them.

**“Connect” fails?** Check that the address opens from the computer Inko runs on,
that both are on the same network and that its firewall lets this port through.

Every account on your hub will see these works.

## Keep the same library on two hubs
<!-- de : garder-la-meme-bibliotheque-sur-deux-hubs 0bd74fbb -->

Inko can run in two places: the living-room computer and a NAS, home and a
laptop. Your account on one and your account on the other stay in agreement.

1. On the first hub, in **Settings › Hub › API tokens**, create a “Read and
   write” token with no expiry, and copy it.
2. On the second, in **Settings › Hub**, **A second hub** card, give the address
   of the first and paste the token. You need an administrator account.

A backup is made on both, then the two libraries are merged: nothing is deleted
the first time. After that everything happens by itself, every half hour, as long
as both are on.

**What travels**: your series, their status and category, your progress and
chapters read, your scores, your reviews, your bookmarks, your reading dates and
your volumes. **What stays in place**: lists, settings, imported files and
service accounts.

If the same series has changed on both sides, the most recent change wins when
Inko knows its time, otherwise the one on the hub where you set this up; the card
tells you which ones. And if many series were about to disappear at once, nothing
is done without your agreement.

## Connect Inko to Home Assistant
<!-- de : relier-inko-a-home-assistant ea3e08b6 -->

In **Settings › Hub**, **Home Assistant** card, tap **Prepare**. Inko creates a
read-only token and gives you three pieces to paste, then all that is left is to
restart Home Assistant:

- **The secret**, in `secrets.yaml`. It won't be shown again.
- **The sensors**, in `configuration.yaml`: unread chapters, minutes read today,
  days in a row, and “Inko being read”.
- **The lamp**, if you like: it turns on in the evening when you open a chapter
  and off five minutes after. Replace `light.salon` with yours.

Home Assistant must be able to reach the hub: on the same network, or through
your server's public address. No title is sent, only numbers. To cut the link,
revoke the “Home Assistant” token.

## Show what you are reading on Discord
<!-- de : montrer-ce-que-tu-lis-sur-discord 9fbfcc0a -->

Your Discord profile can say “Watching Inko”, with the series and the chapter.
It is off until you turn it on.

1. Open `discord.com/developers/applications` and create an application. Its name
   is the one Discord will show: “Inko”, for example.
2. Copy its **Application ID**.
3. In **Settings › Hub**, **Discord presence** card, paste it, then turn on
   **Show what I'm reading**.
4. Tap **Try**, with Discord open on this computer: a test line appears on your
   profile for a minute.

Only what you read on the computer that hosts Inko is shown, not what you read on
your phone. Nothing is sent in private reading, nor for a series that is hidden,
archived or from an adult source. If a source mixes genres, Discord says “A
manga”, with no title. You can also turn off **Include the title** for
everything. The status disappears ten minutes after the last page.

## Create a child profile
<!-- de : creer-un-profil-enfant 0cacedde -->

On a hub with several accounts, the administrator opens **Settings › Accounts and
reports**, looks for the child's account and chooses **Make it a child profile**.
There you set:

- **the highest rating**: *Child* (works for all ages), *Teen* (everything except
  adult works) or *No age limit*;
- **the allowed sources**: all of them, or a list. This is the real protection:
  not every source rates its works, and a work without a rating stays visible;
- **the reading hours**, for example from 8 am to 8 pm;
- **a code** of 4 to 8 digits, asked when switching to another profile on a
  shared device (**Who's reading?**).

The hub applies these limits itself: typing an address by hand doesn't get around
them. As long as a child profile exists, reading requires signing in. An
administrator can't be a child profile. On a phone without a PC, the phone
applies them: see **Share a phone between several people**.

## Share a phone between several people
<!-- de : partager-son-telephone-a-plusieurs c0a1c8e5 -->

In the Android app, without a PC, several people can read on the same phone.
**Settings › Profiles on this device › Switch profile** opens “Who's reading?”,
and **Add a profile** only asks for a name.

- Everyone has their own library, progress, notes and settings.
- “Who's reading?” comes back every time the app opens. **Ask who's reading on
  every opening** removes it.
- **Manage** lets you remove a profile: its library is then erased from the phone.
- Downloaded chapters and imported files are common to the device.

Tick **Child profile** when creating it, or **Manage › Make it a child profile**,
to limit the sources, the age and the reading hours. On a child profile:

- the **code** is asked to switch to another profile. Nobody can find it for you:
  write it down;
- Settings and Sources are changed from another profile;
- chapters and files kept by the others can't be seen.

These limits hold inside Inko. They don't replace Android's parental controls,
which protect the whole phone.

## Go to a given chapter
<!-- de : aller-a-un-chapitre-precis 1fbede0e -->

On a series page, **Chapters** tab, type a number in the search field then
**Enter**: the whole list scrolls to that chapter, framed. If the source doesn't
have it, the page says so and takes you to the nearest one. A word filters the
list as before.

Without leaving the image reader, the **list** button in the bar (or the **C**
key) opens all the chapters on the side, the current one in the middle, those
already read in grey. Type a number or a word from the title to filter, then
**Enter** to open the first one found. The button under the field reverses the
order; **Esc** closes it.

## See all the pages of a chapter
<!-- de : voir-toutes-les-planches-d-un-chapitre 693ae808 -->

In the reader, **▦ Grid** under the page (or the **G** key) shows all the pages of
the chapter at once, the current one framed. Tap a page to go to it; **Esc** closes
the grid.

## Read with a controller or a remote
<!-- de : lire-a-la-manette-ou-a-la-telecommande b0fcc3c0 -->

Connect a controller (Xbox, PlayStation, Switch Pro, 8BitDo) over USB or
Bluetooth, then press a button: Inko announces it. In both readers, the D-pad ◀ ▶
(or LB and RB) turns the pages in the reading direction, ▲ ▼ scrolls, the LT and
RT triggers change chapter, and the left stick scrolls continuously. In the image
reader, A turns the page, X and Y zoom, B leaves the zoom or the immersive mode,
Start opens the settings. The “next track” and “channel up” keys of a TV remote
also change chapter.

## Read by voice
<!-- de : lire-a-la-voix 9663be00 -->

**Settings**, **Reading**, **Voice commands**. The browser asks for the
microphone once. Then, in both readers, say:

- “**next page**”, “**previous page**”;
- “**next chapter**”, “**previous chapter**”;
- “**scroll down**”, “**scroll up**”;
- “**zoom in**”, “**zoom out**” for the pages;
- “**settings**”, then “**close**”;
- “**library**” or “**home**”.

On the home page, “**resume**” opens your last read. A button with a microphone
stays visible as long as Inko is listening: tap it, or say “**stop listening**”.

Your voice doesn't leave the device. So the setting only appears in browsers that
can recognise it on the spot, such as Chrome on a computer. Commands exist in
French and in English.

## Read on a television
<!-- de : lire-sur-une-television 0dc0fac9 -->

Open Inko in the television's browser, at your hub's address, or install the
Android app on an Android TV or a Google TV. The television is recognised:
everything is shown larger.

- The remote's **arrows** go from one button to the next;
- **OK** opens, **Back** goes back;
- the left arrow, at the edge of the page, leads to the menu;
- a **controller** does the same: the D-pad, A to open, B to go back.

In a reader, the arrows turn the pages. **OK** leads to the buttons at the top,
and the down arrow returns to the page.

If the television isn't recognised, or if a computer is plugged into it, turn on
**Settings › Appearance › TV mode**. This choice stays on this device: your phone
doesn't change.

## Act on a passage of a novel
<!-- de : agir-sur-un-passage-d-un-roman 9a0ccb15 -->

Select a passage: a bar offers **Highlight** (the passage stays highlighted and
goes into your journal), **Annotate** (a note that starts with the quote),
**Quote** (copies the passage with the title and the chapter), **Translate**,
**Share** and **Hide this passage**. On a single word, **Define** opens Wiktionary
in the language of the text. **Translate** uses the hub or the browser when either
can translate; otherwise, the passage opens in DeepL.

## Translate a chapter of a novel
<!-- de : traduire-un-chapitre-de-roman 2d06f917 -->

In the novel reader, **⋯ › Translate chapter** puts the translation next to the
original, without ever replacing it. Choose the two languages and the layout:
**Side by side** on a large screen, **Under each paragraph**, or **Translation
only**. What you have before your eyes is translated first. **Also translate the
next chapters of this series** carries on by itself.

The translation comes from the hub if its administrator has connected an engine to
it, otherwise from your browser when it can translate on the device (Chrome and
Edge on a computer). If the hub's engine is somewhere other than at home, its name
is shown before the text leaves. A translated chapter stays on the device and
opens again without a network. **Remove**, above the text, puts the page back as
it was.

## Play a background sound while reading
<!-- de : mettre-un-son-de-fond-pendant-la-lecture 2f09479d -->

In both readers, **⋯ › Ambience** puts a quiet sound behind your reading: rain,
storm, wind, sea, wood fire, summer night, train, space or bells. Inko picks it
from the series' genres. Tap another sound and it is remembered for this series,
or **No sound for this series**.

These sounds are made by your device: they don't use the Internet and work
offline. They get quieter when reading aloud speaks, and stop when you change tab.
You can also choose a **music station**: that one comes from the Internet, and
stops when you leave the reader.

## Find out who is who in a novel
<!-- de : retrouver-qui-est-qui-dans-un-roman fc31cdfe -->

A name comes back and you no longer know who it is? Select it and tap **Who is
this?**: you find the sentence where you first read it, and the last one. **⋯ ›
Characters** shows the whole notebook: characters, places and other names, with
the chapter where you last saw them.

The notebook fills by itself, one chapter at a time, when you open it. It stops at
the line you are reading: nothing from later on appears in it. If you start using
Inko in the middle of a series, **Scan them** goes through the earlier chapters.

Names are found by simple rules, on your device, and they are sometimes wrong. In
an entry, change the type, say that two names are **the same person**, write your
note, or **Remove from the list**. These corrections follow your account. Nothing
is collected in private reading, and **Settings › Clear my traces** empties the
device's notebook.

## Read and listen to the same book
<!-- de : lire-et-ecouter-le-meme-livre 5200158e -->

Some EPUBs contain their narration, read by a person. Import the book and open it:
the audio button then plays this voice. The sentence being heard is highlighted
and the page follows it. Tap a sentence to take the sound there, or stop listening
and read on: you are already in the right place.

The speed is changed in the listening bar. An EPUB without narration is read with
your device's voices, as before. If you have the text and the audiobook
separately, a free tool such as Storyteller can combine them into a single EPUB.

## Connect a voice engine to the hub
<!-- de : relier-un-moteur-de-voix-au-hub ab63e2d5 -->

Kokoro is a free voice engine that runs at home, and speaks eight languages
including French and English. Start it on a machine on your network:

`docker run -d -p 8880:8880 ghcr.io/remsky/kokoro-fastapi-cpu`

Then, in **Settings › Hub**, **Hub engines** card, tap **Connect** next to
**Natural voices** and give its address. Inko makes it say a few words before
keeping it. Any engine that answers the same interface will do.

Each reader then chooses their voice while listening to a novel. A sentence
already spoken is kept on the hub, 500 MB at most: the same chapter isn't prepared
twice. On a small machine, the voice may take a while between two sentences;
**Keep this chapter's audio** prepares it in advance.

## Connect a translation engine to the hub
<!-- de : relier-un-moteur-de-traduction-au-hub 948af430 -->

LibreTranslate is a free translator that runs at home. Start it on a machine on
your network:

`docker run -d -p 5000:5000 -e LT_LOAD_ONLY=fr,en,ja libretranslate/libretranslate`

Then, in **Settings › Hub**, **Hub engines** card, tap **Connect** and give its
address. Inko tries it before keeping it. Every account can then translate a
chapter, even far from home: the hub is the one talking to the engine. Allow a
gigabyte of memory for three languages; on a small hub, a chapter takes one to two
minutes.

## Search for an author, an ISBN or a category
<!-- de : chercher-un-auteur-un-isbn-ou-une-categorie dd7d6b45 -->

Under the field of the **Search** page, choose what you are typing:

- **Title** or **Author**: Inko keeps only the works whose title, or author,
  contains these words.
- **ISBN**: the 10 or 13 digits on the back of the book. Inko asks Open Library
  which book has that number, then looks for it in your sources. An ISBN typed
  without choosing anything is recognised by itself.
- **Category**: mystery, poetry, travel… Only a few sources can search this way:
  Project Gutenberg, Books in French, Gallica and Internet Archive.

## Download a book as EPUB or PDF
<!-- de : telecharger-un-livre-en-epub-ou-en-pdf f4b1007c -->

When a library is allowed to give a book away, its page shows **Download the
book**, with the available formats. This is the case for Project Gutenberg, Books
in French, Internet Archive and the OPDS catalogues you have connected.

- **Add to my files**: the book joins the **My files** page and opens in Inko, like
  a file you had imported.
- **Save**: it goes to your device's downloads.

**Nothing shows?** The source gives no file, or doesn't say that this book may be
distributed. It can then be read online.

## Search by story
<!-- de : chercher-par-l-histoire 744b9683 -->

“A story about cooking in a fantasy world”: on the Search page, tap **By story**
and tell what you are looking for, in your language. Inko compares your sentence
with the summaries of the most followed works in your sources.

The two buttons appear when the administrator has connected an engine. Ollama is
free and runs at home:

`docker run -d -p 11434:11434 --name ollama ollama/ollama`

`docker exec ollama ollama pull bge-m3`

Then, in **Settings › Hub**, **Hub engines** card, connect **Search by story** and
tap **Collect**: the hub reads the summaries, taking its time so as not to disturb
the sources. You can close the page. **Update** adds new works later. Only sources
that give a summary in their lists, such as MangaDex, are there, and no adult
works.

## Copy or translate the text of a speech bubble
<!-- de : copier-ou-traduire-le-texte-d-une-bulle c11df8d6 -->

In a manga, open a page's menu (long press, or right-click) and tap **Read a
speech bubble**. Draw a frame around it: the text appears in a field, where you
can correct a misread letter, then **Copy**, **Translate** or **Search the web**.
Only what the frame surrounds is read. The language you choose is remembered for
the series.

## Make an old scan sharper
<!-- de : rendre-un-vieux-scan-plus-net de140d5e -->

A small image stretched on a large screen is blurry. In the reader, **Settings ›
Image › Redraw small scans** draws the lines twice as fine and removes the squares
from images compressed too much. Pages already large enough don't change.

To judge first, open a page's menu (long press, or right-click) at the spot that
interests you and tap **Sharpness: before and after**.

Everything is computed on your device, with its graphics card. On an old phone,
each page may take a few seconds and a little battery. The original image isn't
changed: that is the one you save or share.

## Have the text of the pages read out
<!-- de : faire-lire-le-texte-des-planches 4772144c -->

In the reader, press **T**, or **⋯ › Text on the page**: the page's text is shown
panel by panel, in reading order. **Listen** says it with the device's voice.

**For the next pages** decides what follows: read nothing by itself, announce the
text to your screen reader, or say it aloud on every page. Only the text is read:
the drawing isn't described, and very stylised letters may be misread.

It needs the same engine as reading a speech bubble.

## Connect an engine that reads speech bubbles
<!-- de : relier-un-moteur-qui-lit-les-bulles 84527c81 -->

Reading a bubble or a page needs an engine, connected to the hub by the
administrator. Tesseract is free and runs at home:

`docker run -d -p 8884:8884 hertzg/tesseract-server`

Then, in **Settings › Hub**, **Hub engines** card, tap **Connect** next to
**Bubble text**. This image reads English, French, German, Polish and Russian;
Inko recognises the other languages you add to it, including Japanese written from
top to bottom. To translate, also connect a translation engine, or read in a
browser that can do it.

## Read on an e-ink device
<!-- de : lire-sur-une-liseuse-a-encre-electronique c64067a4 -->

On a Kobo, a Boox or a PocketBook, open **Settings › Appearance** and set
**E-reader mode** to **Yes**. The screen turns to black on white, without
animation or shadow, and the buttons get bigger. **Flash on every page** makes a
brief black screen when the page turns: it clears the traces of the previous page.
Set it to **No** if it bothers you. When Inko recognises an e-reader, it offers
this mode only once, on first launch.

## Find my notes and bookmarks for a series
<!-- de : retrouver-mes-notes-et-mes-signets-d-une-serie 65c83142 -->

On a series page, the **Notebook** tab gathers your reading notes and your
bookmarks, in chapter order. Pinned notes come first. A click on “Chapter 12, page
7” opens the page where you took the note. **The whole journal** opens all your
notes, for every series.

## Read together, the same page on two screens
<!-- de : lire-a-deux-la-meme-page-sur-deux-ecrans 094a8b7b -->

In a chapter, open “⋯”, **Read together**, then **Start here**: a code of six
characters appears. On the other screen, the same menu and this code are enough;
**Show the link** also gives a QR code to scan.

When one turns the page or changes chapter, the other follows. Everyone keeps
their account, their reading mode and their limits: if the series is closed to you
by parental controls, the code doesn't open it.

- You need a hub in common: it works between two accounts, or between your
  computer and your phone.
- The badge under the bar says who is there. Tap it, then **Stop**, to leave: the
  other keeps their page.
- For manga and comics, not for novels.

## Read a series with others, at the same pace
<!-- de : lire-une-serie-a-plusieurs-au-meme-rythme 2f822ce6 -->

A **reading club** brings accounts of your hub together around a series, with a
stage to finish each week and a place to talk about it without telling each other
what comes next.

From the series page, **⋯ › Read together**: choose who with, what a stage is (ten
chapters, a volume…), and the pace. Everyone receives an invitation in their
notifications.

- **The discussion of a stage opens to whoever has finished it.** Before that, you
  see that there are messages, not what they say. **Read anyway** opens it if you
  prefer. Notifications never quote a message.
- **Where everyone is**: the last chapter read by each member, in this series
  only. Joining a club means agreeing to show it to the others.
- **Reading elsewhere, or on paper?** **⋯ › Say where I am**. If the same series is
  in your library from another source, Inko makes the link by itself when the
  title is the same.
- Whoever created the club can name the stages (an arc, a volume), move the dates
  and invite other accounts: **⋯ › Edit the club**. If this person leaves, the
  oldest member takes over.

Your clubs are on the home page and in **Reading clubs**. They live on the hub:
your account's backup doesn't take them along.

## Recommend a series to someone in the household
<!-- de : recommander-une-serie-a-quelqu-un-du-foyer 8e4f6e62 -->

On a series page, the **⋯** menu offers **Recommend to someone in the household**.
Choose another account on this hub, add a word if you like, then **Send**. The
recommendation arrives in their notifications, with your name and a link to the
page. Thirty a day at most.

## React to a page
<!-- de : reagir-a-une-planche 5a4bcd89 -->

Hold your finger on a page (or right-click): six signs at the top of the menu say
whether it is funny, surprising, moving, scary, intense or whether you love it. At
the end of the chapter, you can also react to the whole chapter. Pressing again
removes the reaction.

The other accounts on this hub only see your reaction **after reading the page**,
and the one on the whole chapter after finishing it: nothing is revealed before.
Reactions follow the **Share my activity with the household** setting, in
**Settings**: if you say no, you show nothing and see nothing. In private reading,
the signs aren't offered. Clearing your history also clears your reactions.

## Find a work from an image
<!-- de : retrouver-une-uvre-avec-une-image 3585682c -->

You have a cover or a screenshot, but no longer the title? Open **Search** and tap
the image icon at the end of the field. You can also paste the image (Ctrl V) or
drop it on the page.

Inko first compares it with what this device knows:

- the covers in your library;
- the pages opened in the reader: it then tells you the chapter and the page.

A whole screenshot or a piece of a page is enough. A frame shows what was
recognised. If nothing looks like it, **Search the catalogues** compares your image
with the most requested covers in your sources.

Your image doesn't leave the device. Pages read before this version, or in private
reading, aren't remembered. **Clear my traces**, in the settings, forgets these
too.

## Save a search and be told about new works
<!-- de : enregistrer-une-recherche-et-etre-prevenu-des-nouveautes df6d876c -->

After a search, set the filters (type, status, genres, years), then press **Save
this search**. Give it a name and leave **Notify me of new releases** ticked: once
a day, Inko runs it again and sends you a notification if new works appear in it.
With a hub, there is no need to open Inko: the hub does the searching. On a phone
without a hub, it runs again when you open the home page or the search. A source
you have just installed doesn't announce its whole catalogue. Your saved searches
appear on the **Search** page when the field is empty: there you can turn off the
alert or remove them. Ten at most.

## Follow an author
<!-- de : suivre-un-auteur e5e1857f -->

On a series page, the author's name opens their page: all their works, on all your
sources. **Notify me of new releases** sends you a notification when a work that
wasn't there arrives. A work already known that appears on one more source doesn't.
Ten authors at most; they appear with your saved searches, on the **Search** page.

## Ask for a code or my fingerprint when Inko opens
<!-- de : demander-un-code-ou-mon-empreinte-a-l-ouverture-d-inko 405c4c83 -->

In **Settings › Account and security › App lock**, tap **Choose a code**. Inko asks
for it on opening, or after the delay you chose. On a phone with Android 9 or
later, **Fingerprint or face** saves typing it: the window is the phone's, Inko
never sees your fingerprint.

Forgotten the code? In the Android app, Inko asks for the phone's own lock, then
removes the code. In a browser, you have to sign in to your account again. This
lock hides the library from view, it doesn't encrypt anything.

## Lend my phone or resume in one gesture
<!-- de : preter-mon-telephone-ou-reprendre-en-un-geste 84e5e70b -->

A long press on Inko's icon offers **Lend (guest mode)**: what the person you lend
the phone to reads goes neither into your history nor into your statistics. The
banner at the top of the screen lets you leave this mode. On Android, you can also
add the **Resume Inko** tile to the quick settings (notification shade, pencil): it
opens the last page read.

## When Inko has crashed
<!-- de : quand-inko-a-plante 3f81e047 -->

If a page froze or showed an error, Inko notes it on your device, even after a
reload. In **Settings › Help › Diagnostics**, tap **Show**: the latest crashes are
there, with the page and the message. **Copy the report** puts them in the
clipboard for a bug report; nothing is sent without this gesture. If you
administer the hub, the report also shows the server's crashes. **Clear crashes**
forgets them.

## Sort my library without doing it all by hand
<!-- de : ranger-ma-bibliotheque-sans-tout-faire-a-la-main 507db49e -->

In the library, open **⋯ › Manage categories…** then tap **Suggest a sorting…**.
Inko looks at the genres of your series without a category and suggests: the
category where you already put this kind of series, or a new one when at least
three series share a genre. Untick what doesn't suit you, then tap **File the
selection**. Nothing moves without this gesture.

## See what the household is reading
<!-- de : voir-ce-que-lit-le-foyer 547821f2 -->

On a shared hub (family, flatshare), the home page shows **In the household**: the
series other accounts have started or finished in the last two weeks. Nothing
else: no chapter, no time, no note. Series in a hidden category never appear
there. **Settings › Household** turns sharing off; it goes both ways: if you don't
show your activity, you don't see the others'. An account under parental controls
doesn't see this block.

## Sign in without a password
<!-- de : me-connecter-sans-mot-de-passe 79342898 -->

A **passkey** opens your account with your fingerprint, your face or your device's
code. Nothing to remember, nothing to type, and nothing to steal: the key doesn't
leave the device (or its password manager), and it only answers to your hub's
address.

Open your hub in a browser, through an **https** address with a name
(`https://inko.example.com`, not `http://192.168.1.10:8088`: browsers refuse
passkeys for IP addresses). In **Settings › Account and security › Passkeys**, tap
**Add a passkey** and follow what the device asks. If you didn't sign in recently,
Inko first asks for your password.

When signing in, tap **Use a passkey**, or choose the key offered in the email
address field. The two-factor code isn't asked on top: the device has already
recognised you. Your password still works. Lost the device? Remove its key in the
same card.

## Limit what an account takes on the hub
<!-- de : limiter-ce-qu-un-compte-prend-sur-le-hub 36f646de -->

If you administer a shared hub, open **Settings › Hub**, look for the account in
the moderation section, then tap **Limits…**:

- **Import quota**: the space for its imported files, in MB.
- **Chapters downloaded per day**: those it keeps to read offline. When the limit
  is reached, its queue waits and resumes the next day, without losing anything. A
  chapter resumed after an interruption only counts once.
- **Allowed sources**: all of them, or the ones you tick.

Reading online is never limited, and an administrator has no limits. The chapter
limit is kept by the app: it prevents excess, it doesn't stop someone who gets
around it on purpose.

## Sign in with Authelia, Authentik or Keycloak
<!-- de : me-connecter-avec-authelia-authentik-ou-keycloak 8cb6b6a9 -->

If you already host an **identity provider** (Authelia, Authentik, Keycloak, Pocket
ID…), it can open Inko too: one account for all the services at home.

1. In **Settings › Hub › Identity provider** (administrator), copy the return
   address. Open this page through the address everyone uses: that is the one that
   will be registered.
2. At your provider, create an OpenID Connect client with this address, the
   **confidential** type, and the `openid`, `profile` and `email` scopes. PKCE
   (S256) is used: you can require it.
3. Come back to Inko, give the provider's address, the client's identifier and
   secret, then **Check and save**.

The sign-in screen now has a button with its name. At the first sign-in, Inko
creates an account, or finds the one with the same email address if the provider
says it has verified it. Otherwise, sign in with your password, then tap **Link my
account** in Settings › Account.

Inko's two-factor authentication is still asked if you turned it on here. The
Android app and the desktop app don't offer this button: they connect to the hub
with a code.

## Protect my account with an extra code
<!-- de : proteger-mon-compte-avec-un-code-en-plus 5dfb2a30 -->

If your hub can be reached from the Internet, a password alone isn't enough. In
**Settings › Two-factor authentication**, tap **Enable**, scan the QR code with an
authenticator app (Aegis, 2FAS, your password manager's…), then enter the
six-digit code it shows. Inko then gives you **ten backup codes**: keep them
outside the phone, each works once. From then on, Inko asks for the app's code, or
a backup code, when you sign in. If you have lost the phone and the codes, a hub
administrator can remove two-factor authentication from your account. The automatic
sign-in on the computer that hosts Inko doesn't ask for one.

## Download after leaving the Android app
<!-- de : telecharger-en-quittant-l-application-android 01f0add3 -->

In the Android app, chapters go on downloading when you close it. A notification
shows the current chapter and how many follow; its **Pause** button stops at once,
and **Downloads › Resume** starts again from the same page. A phone restart or a
network cut changes nothing: what is taken stays taken, and the rest resumes by
itself.

Your conditions (**Downloads › Automatic downloads and conditions**) also apply
with the app closed. With “Only between 10 pm and 7 am”, start your chapters when
you think of it: they arrive at night.

You can refuse the notification, the download goes on without it. If everything
stops as soon as you leave the app, your phone is closing it to save battery: in
Android's settings, **Apps › Inko › Battery**, choose **Unrestricted**.

## Put Inko on the phone's home screen
<!-- de : mettre-inko-sur-l-ecran-d-accueil-du-telephone ed1a5d56 -->

In the Android app, **Settings › Home screen widgets** offers four widgets:
**Resume** opens your read at the right page, **New chapters** lists the series you
are reading that have something new, **Read next** shows your queue as covers, **My
goal** follows your week and your days in a row. Tap **Add**: Android asks where to
put it. If your launcher can't do it, press and hold the home screen, then
**Widgets**, then **Inko**.

Enlarge a widget to see more series in it. They follow the phone's light or dark
theme and update when you open Inko or finish a chapter; with notifications on,
“New chapters” also updates with the app closed. Hidden categories, private reading
and adult series never appear there, and changing profile empties them.

## Keep my chapters on the memory card
<!-- de : ranger-mes-chapitres-sur-la-carte-memoire 80fae301 -->

In the Android app, open **Downloads › Where chapters are kept** and tap **Pick a
folder**. Take a folder on the phone or on its memory card (Android refuses the
root: create a folder). Each chapter becomes a CBZ file there, in a folder named
after the series, and the images don't take up space twice.

Chapters already downloaded stay in the app until you tap **Move**. Inko reads
straight from the files: if you rename or move them, it no longer finds them. With
the card removed, new chapters stay in the app and nothing is lost. Deleting a
chapter in Inko also deletes its file.

## Carry on when the server is off
<!-- de : continuer-quand-le-serveur-est-eteint cfb0282d -->

In a browser, your data lives on the computer that runs Inko. If it is off or can't
be reached, the library, the history, the journal, the lists and the statistics are
shown as they were the last time you opened them on this device. A message at the
bottom says how old they are.

You can carry on: follow a series or remove it, put it in a list, write, correct or
delete a note, set a bookmark. These changes show at once and leave when the server
is back. Creating a list, searching the sources and opening a chapter that isn't
downloaded wait for its return.

The copy stays on your device; signing out deletes it. In the Android app, all this
already works without a computer.

## Take reading along on a trip
<!-- de : emporter-de-la-lecture-pour-un-voyage aacfa1b3 -->

Before a journey without a network, open **Downloads** and tap **Travel
suitcase**. Choose a size (500 MB, 1 GB, 2 GB or 5 GB): Inko takes the next
chapters of the series you are reading, the most recently read first, then the
start of the series you plan to read. It takes from each in turn so that the
suitcase doesn't hold a single series. You see the list and the estimated size
before tapping **Download all**; the chapters then go through the usual queue, with
your Wi-Fi and charging settings. Novels aren't included.

## See where I am in a novel
<!-- de : voir-ou-j-en-suis-dans-un-roman 68bd5947 -->

In the novel reader, the **Table of contents** button (or the **C** key) opens the
list of chapters on the side. Each says whether it is read (✓), downloaded on this
device (↓) or annotated (✎, with the number of notes). The current chapter is
highlighted; a click opens another chapter.

## Save a word and review it
<!-- de : garder-un-mot-et-le-revoir 96bc10c8 -->

In a novel or an imported book, select a word (or two or three), then **Save this
word**. The sentence where you read it is kept with it; write its meaning if you
like. A dictionary on the device, if there is one, suggests one.

It waits for you in **Journal › Words**. **Review** shows a word and its sentence:
think of its meaning, tap **Show the meaning**, then answer:
- **Forgot**: it comes back before the end of the review;
- **Got it**: it comes back later and later, first the next day, then after three
  days, a week, and up to six months;
- **Easy**: it skips a step.

On the keyboard, **Space** turns the card and **1**, **2**, **3** answer. For a word
seen in a manga, tap **Add a word**.

## Define a word without a network
<!-- de : definir-un-mot-sans-reseau 70b6e94e -->

**Define**, in the bar that appears on a selected word, opens Wiktionary. To define
without a network, add a dictionary: **Reading settings › Offline dictionaries**.
Two formats are read:
- **Yomitan**, a .zip archive: the one used by free Japanese, Korean and Chinese
  dictionaries (Jitendex, JMdict, KRDICT, CC-CEDICT);
- **StarDict**, the one used by KOReader and GoldenDict: a .zip or .tar.gz archive,
  or the .ifo, .idx and .dict (or .dict.dz) files chosen together.

A .zip archive can also be downloaded from its address. Dictionaries in the novel's
language come first, and stay on the device where they were added.

With **Tap a word to define it**, in the same place, a simple tap or click on a word
opens its meaning beside it, with its pronunciation. In Japanese, Korean and
Chinese, Inko finds by itself where the word begins and ends, and brings it back to
its dictionary form: 食べませんでした gives 食べる. **Save this word** adds it to
**Journal › Words** with its sentence. In page mode, the edges of the screen still
turn the page. The books you import use it too.

A plural or shortened word (“l'arbre”, “plaines” in French) is also looked up in its
simple form. **Wiktionary**, in the entry, stays within reach when the word is
missing.

## Remove the ads from a novel
<!-- de : retirer-les-publicites-d-un-roman a7555dc5 -->

In a novel, the lines that sites slip between the paragraphs (“Read the latest
chapters at…”, “Translator: …”, Patreon links) are removed automatically. Only short
lines are targeted: a sentence of the story is never taken away by these patterns.

For the rest, select the line and choose **Hide this passage**: it disappears from
the whole series. **Reading settings › Ads and notes from the source** shows what was
removed in the chapter, and lets you write your own rules, for the series or for the
whole source: one text to find per line, or an expression between slashes. The rules
follow your account from one device to another.

## Look back at a month of reading
<!-- de : revoir-un-mois-de-lecture a76d9a17 -->

In the **Journal**, the **Month** tab shows a calendar: each day carries the cover of
the series you read most that day. **+2** means two other series, the pencil a
written note. Tap a day to see what you read and noted. The arrows go back up to a
year; beside them, the month's number of reading days, chapters and notes, and the
most read series.

## Export or delete several notes
<!-- de : exporter-ou-supprimer-plusieurs-notes 69368452 -->

In the **Journal**, the filters (on the right on a PC, **Filters** button on a phone)
sort notes by type, mood, tag, series and date (the last 7 or 30 days, or a month
when you wrote). To act on several notes, open the **⋯** menu, tap **Select notes**,
tick them (or **Select all**, which takes the notes shown by the filters), then
**Export** as Markdown or **Delete**. Export before deleting if you want to keep
them.

## Avoid spoilers in the comments
<!-- de : eviter-les-spoilers-dans-les-commentaires a8e10267 -->

A comment attached to a chapter you haven't read yet stays folded on the series page,
its replies too: tap it to show it. A chapter counts as read if it is marked as read
or if your reading has reached it. Your own comments always stay visible.

## Connect my phone to the PC
<!-- de : connecter-mon-telephone-au-pc 577a102b -->

On the PC: **Settings › Devices › Connect a device** shows a code valid for 2
minutes, for a single use. Scan it from the Android app. The phone can still be used
alone: without the PC, it reads and takes notes in its own storage and catches up on
everything at the next connection. If the PC's address on the network changes (when
the router restarts), the phone finds it again by itself. A device is disconnected
from the same section.

Between the two, everything travels **encrypted**. The code shown also gives the
phone what it needs to recognise your PC: another machine on the network can neither
take its place nor read what goes by. A phone already connected switches to it by
itself, once the app and the PC are up to date. If the address and the code are typed
by hand instead of scanned, the phone remembers the PC that answers it that day.

In a browser, the usual address also works with **https://** in front. It shows a
warning the first time: this certificate is your PC's own, no authority signs it.

## Put Inko on a USB stick
<!-- de : mettre-inko-sur-une-cle-usb 16d53a0d -->

The portable version opens without installation, and leaves nothing on the computer.
Download `Inko-Portable.zip`, copy the **Inko** folder onto the stick and open
`inko.exe`. Your library, your files and your settings go into the **Donnees**
folder, beside it.

Closing the window really stops Inko: wait a few seconds before removing the stick.
If Inko is also installed on this computer and open, quit it first.

To update, replace the whole folder with the new one, **except Donnees**. A stick gets
lost: keep a backup elsewhere (**Settings › Data**).

## Windows blocks the installer
<!-- de : windows-bloque-l-installeur e1db4472 -->

The installer isn't signed: Windows shows “unknown publisher”. First compare its
fingerprint with the version's `SHA256SUMS` file:

```powershell
Get-FileHash .\Inko-Setup.exe -Algorithm SHA256
```

If they are identical: **More info › Run anyway**.

## Report a problem
<!-- de : signaler-un-probleme 020d32ee -->

**Settings › Help › Diagnostics › Copy the report** gives the version, the mode and
the latest errors. An Inko error message often ends with a reference (“ref. 7F3A”)
that makes it possible to find the cause in the hub's log. Attach both to an issue,
and hide anything personal.
