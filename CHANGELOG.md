# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.3.0] - 2026-12-31

The REST API and the MCP server can live under `/api` of the management app's host: no other DNS name
nor certificate. No migration, and nothing changes without `apiV1.onAppHost`.

### Added

- Chart: `apiV1.onAppHost: true` serves the REST API v1 and the MCP server under `/api` of the management
  app's host (`https://<hosts.app>/api/v1`, `/api/mcp`), with no other DNS name nor certificate.
  `hosts.api`, a host of their own, works as before; choose one.

## [1.2.0] - 2026-12-31

Assistants such as Claude and ChatGPT read and fill the lists, once their owner agrees, and never learn
who gives what. Migration 0025 runs by itself. Where `hosts.api` is set, the MCP server is on:
`mcp.enabled: false` leaves it off.

### Added

- Assistants (Claude, ChatGPT, Le Chat…) read and fill the lists through an MCP server, at `/mcp` on
  `hosts.api`: by signing in (OAuth), on a page that says which site asks and what it will be able to do,
  with « Lecture seule » on demand, or with a personal access token (`wsh_…`). Eleven tools: lists, wishes
  and events to read; adding, changing, archiving, transferring and copying wishes, making a list or an
  event. Never who gives what, never deleting nor lifting a secret (migration 0025).
- « Réglages », « Assistants »: the address to copy, the connected applications, and a button to
  disconnect each at once.
- Chart: `mcp.enabled` (`true`), nothing without `hosts.api`. With it, the ingress also forwards `/mcp`,
  `/oauth` and `/.well-known/oauth-protected-resource` on that host.

### Fixed

- Signing in by e-mail link or by the single sign-on button goes back to the page asked for, not to
  « Mes listes ».

## [1.1.0] - 2026-12-29

Once an event is over, its lists are frozen for the record, and what is missing goes on in another
list, as any wish can. An owner invites a relative from the app, a lost share link gets a new one, and
the wishes come first on a list's page. A list has up to five easy-to-type addresses.
Migrations 0022 to 0024 run by themselves; nothing to change in the settings.

### Added

- A list whose event's day is over is frozen: its wishes, its name, picture, theme and sharing no longer
  change. Its owner still sees who gave what, ticks what was received, transfers or copies wishes to another
  list, and archives, restores or deletes the list. A list for no event never freezes.
- Transfer or copy several wishes at once, from a page of its own, to a list there is or to a new one,
  as often as needed. Any wish can go, given in full or received too.
- A new list can be made with its event, there is or new, on « Mes listes » too.
- An owner (`auth.ownerEmails`) invites a relative from the settings, « Inviter un proche »: a name, an
  address, one email whose button makes the account and signs in, without a second email. The invitation
  is good for 14 days, and can be sent again or cancelled (migration 0023).
- Up to five easy-to-type addresses for a list, on top of the long address of each link: all on one link,
  or spread over its links. Each is copied, changed and removed on its own; a changed one leads to the one
  that took its place for 30 days, a removed one leads nowhere. With the API, `replaces` on
  `PUT …/address`, `?address=` on `DELETE …/address`, `addresses` on the links and `openAddresses` on the
  lists and events; past five, `409 too_many_addresses` (migration 0024).
- « Lien perdu ? » on an active share link gives it a new long address, shown once. The link stays the
  same otherwise, with its easy-to-type addresses and its gifts; the former address stops working.
- API: `POST /items/transfer`, `eventId` and `event` when making a list, `frozen` on lists, `over` on
  events, `origin` and `continuedIn` on the items of a list (management API and REST API v1).

### Changed

- A transferred wish goes on in the other list, with what was already given and its history, and can be
  changed there (a new price, for one). The original stays on its own list, frozen, for the record; each says
  where the other is. With the API, `PATCH` with another `listId` answers the new item, with its own id,
  and changing the original is refused (`409 goes_on_elsewhere`).
- « Je l'ai reçu » on a list whose secret lifts wish by wish asks first, since it shows who gave it. It
  asks for every wish, given or not: the question tells nothing.
- On a phone, the wishes come right under the list's title: its buttons sit on one row with the way back,
  the quick add on one line and the search beside the heading.
- A list's settings are a page of their own (`/listes/<id>/reglages`); its event is chosen there and saved
  at once.
- An event whose day is over can no longer be shared, joined, made public nor anyone invited to it. The
  links it has still show it.
- A list of more than 60 wishes is drawn in parts as the page scrolls: a list of 300 opens in about
  1.5 s instead of 2.1 s on a slow phone, with half as much to draw.
- Gifts close at the end of the event's day, for everyone, even when a delay keeps the secret longer.
- An event already over takes no list and no wish any more, its lists stay with it, and nobody leaves
  it: attach the next list to the next event (migration 0022: the link between a wish and the one it
  goes on with).

### Fixed

- A sign-in link opened for an address without an account ended on a line of code. The sign-in page now
  says so in plain words, and what to do.

## [1.0.5] - 2026-12-28

Lifting the secret of an event also shows the gifts made on its list before it was for the event.
Migration 0021 runs by itself; nothing to change in the settings.

### Fixed

- Once the secret of an event is lifted, its list also shows the gifts made before the list was for the
  event: they stayed hidden until each wish was marked received. A gift made after the secret was
  lifted stays secret, and putting a list into an event already over lifts nothing (migration 0021).
- The owner's look at their own share link, once the event's secret was lifted, no longer tells which
  wishes still have a secret gift.

## [1.0.4] - 2026-12-28

Once an event is over, the owner's list shows what was given, and ticks off what arrived. Migration 0020
runs by itself; nothing to change in the settings.

### Added

- Once the secret is lifted, the owner's list and the event's page show the guests' own view: status
  icons, bars, copies, who gave, the gauge of the whole, plus the amounts and the words left. The list
  keeps all of its owner's buttons.
- « Je l'ai reçu » in sight on every wish, volumes of a series included, given in the app or not, to tick off what really
  arrived, and « Reçu » after.

### Changed

- A gift that opens, in place of the heart, says « received » everywhere: button, received wishes,
  guests' view.
- The secret of a new event lifts by itself the day after it, no longer after 3 days (migration 0020:
  a default only). The events made before keep their delay, changed in their settings.

### Fixed

- « Je l'ai reçu » no longer shows on a wish given at every occasion, where it was always
  refused.
- The page of a list that is for an event showed nothing of what was given, even once the event's
  secret was lifted: only the event's page did. While a delay keeps the secret past the event's day,
  the list now says until when, with a link to lift it.

## [1.0.3] - 2026-12-28

Maintenance release: dependency updates only. No migration, nothing to change in the settings.

### Changed

- `nodemailer` 10.6.7 → 11.1.0: a malformed address is now refused instead of repaired. `MAIL_FROM` has to be a
  valid address, such as `Wishalia <wishlists@example.com>`, or the magic links are not sent.
- Dependencies: `better-auth` and `@better-auth/passkey` 1.7.31 → 1.7.32, `fastify` 5.12.8 → 5.12.10, Svelte
  5.63.0, SvelteKit 3.7.0, and the development tools.

## [1.0.2] - 2026-12-24

Stricter checks, lighter pages: updating is advised. No migration. Before updating, read the note on
`existingSecret` below.

### Added

- Releases carry their SBOMs (software bill of materials), in SPDX JSON: one per image and platform,
  and one for the sources, which also lists the packages bundled into the frontends
  (`docs/security.md#sbom`). The GitHub Release is now created once the images are published.
- Page weight budgets in the CI, `pnpm page-weight` (`docs/development.md#page-weight`): the HTML, the
  scripts and styles, and the calls to the API of four pages, on a list of 60 wishes.

### Changed

- The pages are sent compressed by the two frontends, whatever the ingress does
  (`docs/architecture.md#performance`): a list of 60 wishes goes from 1.1 MB to about 50 KB in the
  management app, and from about 200 to 35 KB for the guests.
- The dialog « Vers une autre liste » is made when it is opened, no longer for every wish in advance:
  half the page or less to read for the phone, and less memory for the `web-app` pod, which a list of
  300 wishes could push over its default limit.
- Who gave what on a list or an event is read in one call (`POST /manage/items/histories`), no longer
  one per wish: a list of 100 received wishes made more than 500 database queries.
- The API image no longer carries PGlite, the database of the tests: 27 MB less.
- Helm chart: `existingSecret` is loaded by the API, the worker and the migration Job only, no longer by the two
  frontends, which read none of it. If you kept a setting of a frontend in that Secret, move it to
  `webApp.env` or `webPublic.env`.
- Dependencies: `better-auth` and `@better-auth/passkey` 1.7.29 → 1.7.31, `@simplewebauthn/browser` 14.0 → 14.2,
  `postgres` 4.2.0 → 4.3.0, `nodemailer` 10.6.3 → 10.6.7, `@fastify/helmet` 13.2.1, the fonts, SvelteKit
  3.5.3, and the development tools.

### Fixed

- Events: a new date is today or later, and a new delay still has time to run
  (`409 would_lift_secret`, `docs/events.md`). What was typed in the event's settings now stays in the
  fields when a save is refused.
- Links and image addresses: one time limit of 10 seconds for the whole read, and faster reading of
  large pages (`docs/enrichment.md#safety`).
- Stricter check of the page to go back to after signing in.

## [1.0.1] - 2026-12-10

Maintenance release: no change to features or data, no migration.

### Changed

- Helm chart: images updated to their latest releases: imgproxy `v4.0.25` → `v4.0.27`, the Garage console
  (`noooste/garage-ui`) `v0.14.0` → `v0.15.0`, the thumbnail cache (`nginxinc/nginx-unprivileged`)
  `1.30.4-alpine` → `1.31.7-alpine` (nginx stable 1.30 → mainline 1.31).
- Dependencies: `better-auth` and `@better-auth/passkey` 1.7.28 → 1.7.29, `nodemailer` 10.6.1 → 10.6.3,
  `postgres` 4.1.1 → 4.2.0, and the development tools (eslint 10.16, prettier 3.10.2, svelte 5.60.1,
  vite 8.4.1, svelte-check, pglite, vite-plugin-svelte).

## [1.0.0] - 2026-12-03

### Added

- « Mes participations » on « Mes listes » (`docs/participations.md`, wiki « My-participations »):
  the lists of relatives where the person gave or chipped in while signed in, one card per share
  link (an event's link is named after the event), with what they gave on each wish (amounts added
  up, copies reserved), and a way back to the list on the guests' site. A revoked or expired link
  shows a padlock instead. Only the person's own active gifts, never one on their own lists
  (`participationsOf` of `@wishalia/domain`). New `GET /manage/participations`; the way back is a
  participation key, `/s/p.<link id>` on the public host, sent as `X-Share-Via` and opened only for a
  session with an active gift through that link.

- Events of lists, and events shared by several people (`docs/events.md`, wiki « Events »). A list
  can be for an event (« Événement de la liste » in its settings, or « Créer un événement pour cette
  liste »): every wish of the list is in it, and the event's day is the list's end date, shown under
  its name and on « Mes listes » with a calendar icon. A gift through the list's link counts for that
  event by default. An event can be shared: its organiser's invitation link (shown once, hashed,
  replaced by a new one, stoppable) lets a signed-in relative join it and bring their lists; only
  the organiser changes the event. The event's share link, made by any of its people, shows
  everyone's lists, one part per list. Each person keeps their own secret: lifting it shows them
  who gave them what, never the others', and someone looking at the family's event is the owner of
  their own items only (`own`, no funding, no giving) and a guest of the others'. Table
  `event_members` with each person's `revealed_at`, `wish_lists.event_id`,
  `events.invite_token_hash` (migration 0018, which makes every organiser the first person of their
  event and drops `events.revealed_at`); `POST /manage/events` takes `listId`, `PATCH
  /manage/lists/:id` takes `eventId`, new `POST`/`DELETE /manage/events/:id/invitation`, `POST
  /manage/events/invitation` and `/manage/events/join` (and under `/v1`); the app's page
  `/evenements/rejoindre/<token>`.

- Public or private events, leaving an event, and a secret that lifts by itself at midnight
  (`docs/events.md`). The organiser makes an event public (globe) or private (padlock): a public
  event gets an open link that the home page's search finds while its day is to come, with an
  easy-to-type address like a public list's, and anyone signed in joins it from there (« Rejoindre
  l'événement », `/evenements/<id>/rejoindre`), or comes back after leaving. Anyone but the organiser
  leaves an event (the door): their lists and chosen wishes leave with them, their links for it
  stop, and their secret stays kept, lifted by hand only. The secret of the people still in an event
  lifts by itself at midnight at the end of the delay (« Sans rien faire, il se lèvera tout seul le
  … à minuit »), and by hand from the end of the event's day; midnight is that of the new
  `TIME_ZONE` (chart `config.timeZone`, `Europe/Paris`). `events.visibility` and
  `event_members.left_at` (migration 0019); `PATCH /manage/events/:id` takes `visibility`, new
  `PUT`/`DELETE /manage/events/:id/address`, `GET`/`POST /manage/events/:id/join` and `POST
  /manage/events/:id/leave` (and under `/v1`); `GET /public/home` gives the public `events`, and the
  public view `event.joinable`.
- The home page's search opens a public list by its easy-to-type address again (it pointed to a
  wrong address).
- Move or copy a wish to another list: « Vers une autre liste » in the card's « ⋯ » menu (a wish or
  a series) opens a dialog to choose the list, then **« Déplacer »**, which takes everything along
  (what was given or reserved, images, volumes, events, history: a pool not reached at Christmas
  goes on for the birthday), or **« Dupliquer »**, a copy with the same details, images (files
  copied) and volumes, with nothing given, on any list including its own. A moved wish comes first
  in its new list. The guests who gave on the old list are told on their link that it moved with
  their gift (and may take it back); on the new list, those gifts count without their giver's name.
  A gift without an event keeps the secret of the list it was made on. API: `POST
  /manage/items/:id/copy` (and `/v1`), history `copied`, storage `copy` (S3 CopyObject). See
  `docs/move-copy.md` (wiki « Move-and-copy »).
- Easy-to-type addresses: a share link, or a public list's open link, can get a short address
  chosen by the owner, `wish.example.com/noel-de-lea`, suggested from the list's name and their
  first name, shown as it will be typed (accents and spaces sorted out, 4 to 40 characters, reserved
  words refused, free ones offered when taken). It opens what the link opens; the home page's « Ouvrir
  mon lien » takes it too. A changed address leads to the new one for 30 days and stays its owner's
  that long. Ten misses a minute per client address and every address answers 429, so nobody
  probes them. Table `share_addresses` (migration 0017), `PUT`/`DELETE
  /manage/share-links/:id/address` and `/manage/lists/:id/address` (and `/v1/lists/:id/address`),
  `X-Share-Address` on `/public`. See `docs/addresses.md` (wiki
  « Easy-to-type-addresses »).
- Chart: `config.clientAddress` (`ADDRESS_HEADER: X-Forwarded-For`, `XFF_DEPTH: 1` by default), so
  that the frontends pass the visitor's own address to the API behind the ingress; the per-visitor
  limits (address misses, open link gifts, sign-in) no longer count every visitor as the ingress.
- A cache of the thumbnails in front of imgproxy (`images.cache`, on by default): nginx
  (unprivileged), inside the cluster only, keeping each size of each image once made, a year or
  until `maxSize`; whole answers only, and people opening the same list at once make each size
  once. The API and the worker have it make the sizes of each image as soon as it is kept or framed
  (`IMAGE_CACHE_URL`), one at a time: nobody waits for them on the list.
- Garage's metadata on a volume of its own (`images.garage.metadata.persistence`), for clusters
  whose disks are on the network (NFS): SQLite there stalls the whole of Garage. An existing Garage
  copies its metadata there at its next start, once, and keeps the old folder.
- The image viewer fetches the images on either side of the one shown.
- An item's image, three ways: a file of the device, an image pasted from the clipboard (Ctrl+V on
  the page, a clipboard button, or dragged onto it), or the address of an image, which the API
  fetches through the worker's SSRF guard (now shared in `@wishalia/storage`), 20 a minute per
  owner, the address never kept (`POST /manage/items/:id/image/url`).
- A progress bar while an image is added (an item's or a list's): the share sent, then the server
  saving or fetching it, the image beside it.
- Help on every page: a question mark in the header opens the user guide and the guide's sections
  about the page in hand (« Sur cette page »), and a small « ? » beside a few settings explains them
  in one sentence.
- Text size: « Taille du texte » in the display menu (A, A+, A++: 100 %, 112.5 %, 125 %), kept on
  the device (`wishalia.text`) and applied by the server, on both frontends.
- Lighter wish cards: the heart and the pencil stay, the rest (read the link again, archive, delete)
  goes into a « ⋯ » menu. « Réorganiser » turns the list into short rows with a handle and arrows,
  « Terminé » brings the cards back (`?ordre`, also without JavaScript).
- A search in one's wishes, past three of them, by name, notes or volume name.
- A barcode scan in the quick add, where the browser reads barcodes: a book's ISBN adds its Open
  Library page, completed like any link. The management app's `Permissions-Policy` allows the
  camera for its own pages (`camera=(self)`).
- Sharing: « Envoyer… » opens the phone's share menu, and every new link has a QR code, drawn on
  the server, to print or save as an SVG image.
- Series: the volumes show as a compact list, one line per volume (small image, « Tome 33 », shop,
  price), for the owner (pencil and « ⋯ » menu on each line, « ˄ » « ˅ » in the reorder mode) and for
  the guests (« Offrir » at the end of the line, or « ✓ Jeanne » once given; « 2 sur 5 offerts » and
  « 26,85 € restants » on the series' card). Guests can buy every
  free volume at once: « Offrir les 3 tomes restants · 26,85 € » (two to twenty volumes).
- Several copies: « × 4 » with the copies' icon on the guests' cards, the turning arrows beside
  « À chaque occasion », and « − » « + » around the number, in the owner's editor and in the
  guests' form (instead of a list to pick from).
- Deleting a wish, a series or a volume no longer asks first: it leaves the screen at once, and
  « Annuler » brings it back for eight seconds (the time stops while the message is pointed at or
  focused), before anything is sent or any guest is told. A list's deletion keeps its dialog.
- Filters on the guests' page: « À offrir », an occasion, « Prix » (the cheapest first) and « Mes
  cadeaux », with how many wishes show. Never for the owner nor on a folded page.
- The changes made on a list (delete, received, archived, reopened, reordered, a volume moved)
  show at once and are saved in the background, one after the other: moving to another page does
  not stop them, a lost network or a server away makes them wait and go again by themselves, and
  they are kept on the device for the next visit. An icon in the header says when changes are on
  their way or waiting (tap it to try again now), and a message says when one could not be saved.
- At the foot of every page, on both frontends: « Aide : le guide d'utilisation » (« Help: the user
  guide »), which opens the new user guide of the wiki in the page's language
  ([User guide](docs/user-guide.md), [Guide d'utilisation](docs/guide-utilisateur.md)), and the
  version that runs. `config.helpUrl` (`HELP_URL`) leads the help link to a server's own page.
- Changing a series' image offers every image of its volumes, volume by volume, each named after
  its volume (« T30, image 2 »); the one chosen shows on the series' card, for the guests too. API:
  `volume` on each image of `GET /manage/items/:id/images`.

### Fixed

- The images take Alpine's security fixes at every build (`apk upgrade`), so a fix released
  after the Node.js image (BusyBox, OpenSSL) no longer fails the image scan.
- A wish moved to another list from its editor kept its old place number there: it now comes
  first in its new list.
- Images cut halfway on a slow server: the frontends cut the answer after 15 s even while it was
  being sent; the limit is now for imgproxy to start answering (30 s), never for the image to come.
  imgproxy waits 20 s for a file and 30 s for a thumbnail (`images.imgproxy.downloadTimeout`,
  `timeout`), instead of its own 5 and 10 s that dropped photos of a few MB on NFS.
- Amazon: a Kindle book's link now gets its price (the plain `kindle-price`, or the price of the
  format the link shows among the book's formats), and a free « 0,00 € » (Kindle Unlimited, Prime
  Reading) is no longer taken as the price.
- A series' volumes no longer cut their names letter by letter: each volume is named « Tome 33 » from
  the number in its title (its whole title on hover), and the shop shows by its name alone
  (« fnac.com »).
- Reordering a list no longer jumps back: moves made quickly in a row (arrows tapped several times,
  a second drag while the first is saving) go one after the other with the latest order, and the
  page keeps showing that order until it is saved. The arrows send the order on screen, so two taps
  no longer overwrite each other on the server. An order a moment behind (a wish added or deleted
  on the way) is merged instead of refused (`PUT /manage/lists/:id/order`).
- Deleting a wish takes it off the page at once, instead of leaving it until the list loaded again.
- The built-in Garage stays in its Service through a short stall: on a slow volume (NFS) a burst
  of uploads or deletions could hold `/health` past its ten seconds and take Garage out for a
  while, so images failed to load. Readiness now waits twelve failures (two minutes) instead of
  three.
- Dragging a wish by its handle moves it as many places up or down as wanted in one go: it used to
  stop after one place, as the card moved under the finger or the pointer.
- Adding a volume to a series no longer folds its card: it unfolds to show the new volume, and a
  series unfolded by hand stays so as the page reloads.

### Changed

- A list's settings start with « Nom et partage »: its name, who can see it, its public address and
  its share links, each with its easy-to-type address to choose, change or remove there, and
  « Créer un lien de partage ». Its picture comes next, above its theme. What cuts the family's access or cannot be undone moves to a red
  « Zone de danger » at the bottom: lifting the secret, cutting a share link (new there), archiving
  and deleting the list (`docs/management-app.md`, wiki « Management app »).
- The image files of a deleted wish or list are removed in the background, after the answer; the
  worker's periodic cleanup removes any file left behind.

### Removed

- The guests' sentence « Ce que vous offrez reste secret pour …, jusqu'après l'occasion. », at the
  bottom of their page and of the owner's preview.

## [0.0.9] - 2026-11-26

### Added

- A fourth kind of wish, « Une série » (« A series »): the volumes of a book, comic or manga series,
  or of a collection, on **one card**, like a gift wanted in several copies. Each volume keeps its own
  name or number, price, link, images and history, and the guests give the volumes one by one, each
  with the same « Acheter / Participer » button (see [Series](docs/series.md)).
- Existing wishes go into a series: « Une série » in a wish's editor makes it the first volume of a
  new series, named after it without its number (« Dragon Ball Perfect Edition T30 » → « Dragon Ball
  Perfect Edition »), and the series' « Ranger des envies dans la série » ticks the wishes whose name
  starts like it, in their reading order. A field on the card adds a new volume; icons move a volume
  up or down, take it out, undo the series, archive or delete it with its volumes.
- The volumes fold under « 5 tomes » on both cards, the owner's and the guests'; the field that adds
  a volume stays visible. The guests see one box per volume, filled once it is given, as for a gift
  wanted in several copies; a complete series goes down the list. An event
  selects a series whole, with every volume.
- API: `parentId` on every item and `kind: "series"`; `POST /manage/lists/:id/series`,
  `POST /manage/items/:id/volumes`, `PUT /manage/items/:id/order`, `POST /manage/items/:id/ungroup`,
  `parentId` in the quick add and `PATCH /manage/items/:id`, the same on the REST API v1 (OpenAPI).
  History entries `grouped` and `ungrouped`. Migration `0016_series` (`wishes.parent_id`).

## [0.0.8] - 2026-11-26

### Changed

- Every outside image is on its latest stable release. Node.js 26 (LTS) builds and runs the four
  images (`.nvmrc` and `@types/node` too); it no longer ships Corepack, so the Dockerfile and the CI
  install it from npm (0.36.0) before enabling pnpm. The chart's PostgreSQL moves to 19
  (`postgres:19-alpine`), Garage to v2.6.0 and BusyBox (`volumePermissions`) to 1.38.0; imgproxy
  v4.0.25, the Garage console v0.14.0 and the GitHub Actions were already the latest.
- The chart moves the data of the built-in PostgreSQL to the new major version by itself
  (`postgresql.upgrade`, on by default): two init containers dump it with the previous image
  (`postgresql.upgrade.fromImage`, `postgres:18-alpine`) and restore it into the new one, once,
  before the server starts. The folder of PostgreSQL 18 is kept, to go back. See
  [Upgrading PostgreSQL](docs/installation.md#upgrading-postgresql). A CI job runs the upgrade for
  real, from data written by PostgreSQL 18.
- `docker compose up` starts Garage (v2.6.0) instead of MinIO, whose community image is no longer
  published, with local keys in Garage's format (`.env.example`). A local database made with
  PostgreSQL 18 stays beside the new one: `docker compose down -v` starts afresh.
- In the guests' view, every item has the same « Acheter / Participer » button (« Buy / Chip in »),
  whatever its kind, and every form is sent with « Valider ». A gift given once works the same with
  or without a price: the same short form, « Je l'achète en entier » or « Je participe avec un
  montant ». Without a price, the shares take any amount (« 45 €
  réunis, avec Paul. », with no bar) and the gift stays partly given until the owner marks it received.
  `POST /public/contributions` takes an `amountCents` on any unique gift given once.
- Every card of the guests' view and of the preview keeps its square: an empty frame when the item
  has no image, so that the titles and the buttons start at the same place on every card.

### Fixed

- Accents written as HTML entities (« liste &agrave; jour ») show as letters: the importer and the
  worker know every Latin-1 entity and the usual typographic ones (« &rsquo; », « &euro; »…), and
  migration 0015 decodes the titles, notes and list names already saved.

## [0.0.7] - 2026-11-26

### Added

- Each list shows a picture next to its name: one of sixteen icons drawn in the theme's colours
  (gift, tree, bauble, snowflake, star, heart, cake, birth, wedding, home, books, games, music,
  travel, sport, pets), or an image the owner sends (JPEG, PNG, WebP, GIF, AVIF or HEIC, 10 MB at
  most, shown as a square). It shows on the lists, on the list's page, in the preview, on the
  family's page and in the public search. The picture next to a list's title, or « Changer
  l'image » in its settings, opens « Image de la liste ». API: `icon` in `PATCH /manage/lists/:id`,
  `PUT` and `DELETE /manage/lists/:id/image`, `icon` and `image` on every list (also in v1,
  `/public/view` and `/public/home`). Migration 0014 adds `wish_lists.icon` and `image_key`; the
  worker's cleanup also sweeps `lists/`.
- Settings save as they change, with no « Enregistrer » button: the account's name, theme, mode and
  language, a list's settings, an item being edited, an event's settings, a passkey's name, a list's
  icon, the image chosen for an item and its framing. Typing waits for a short pause, a choice goes
  at once, and a discreet line says « Enregistrement… », « Enregistré », or what to fix, with
  « Réessayer »; nothing typed is lost, and a form keeps its button without JavaScript.
- The header has two menus at the top right, as icons: the display (mode, theme and language) and
  the account (its settings, signing out). The public home page has an icon to sign in, or the
  account menu once signed in; the guests' page has the display menu. `/preferences` takes the
  `mode` or the `theme` the menu names.

### Changed

- The items of a list share one grid: the arrows, a square for the image (kept empty, as a frame,
  for an item without one), the words, then icons always in the same order and lined up: a heart
  (« Je l'ai reçu »), a pencil (« Modifier »), the reload arrows, a box, a bin. A small pencil over
  the image's corner leads to its images, as the count of images sits over the other corner.
- A list's settings open from a cog next to its title; archiving and deleting the list are a box
  and a bin there (deleting asks in a dialog). The list cards on the home page have an arrow and
  line up.
- The header's « Réglages » and « Se déconnecter » moved into the account menu; the mode button and
  the language buttons into the display menu.

## [0.0.6] - 2026-11-26

### Added

- Any gift that has a price can be shared: on the guests' page, « Je l'offre ou je participe »
  offers to give it whole or to give part of it with an amount, up to what is left of the price.
  Its bar fills up to the price, « 20 € réunis sur 49,90 € : il manque 29,90 €, avec Paul. », and
  once shared it is completed by amounts only. The owner has nothing to switch on; the item editor
  says it. A gift for every occasion is still reserved whole. API: `amountCents` on a unique item,
  new refusals `already_shared`, `amount_too_high`, `shares_not_taken`.
- An icon next to each item's price says where it stands at a glance: a gift (nobody takes care of
  it yet), a half disc (partly given), a check (already given), a heart (received), with its words
  on hover and for a screen reader.
- An item's image opens big, in the page, on the owner's lists, in the preview and on the family's
  page: the image shown, whole, then the item's other images (those found on the page of its link,
  Amazon's gallery included), with arrow buttons and dots, the arrow keys, Home and End, or a swipe.
  The cross, Escape or a click outside the frame closes it, and the focus goes back to the image. A
  real modal dialog, named for a screen reader; nothing big is loaded before it opens. Every item's
  `image` (management API, REST API v1 and the public view) now carries `gallery`, the signed paths
  of its other images, whole (seven at most).
- The pages follow the reading of links live, with no reload: the list page, the image page of an
  item and the guests' page. Each step has its own icon, its words next to it and the longer help
  on hover: a chain link in a turning ring for « Lecture du lien… », a picture for « Recherche des
  images… » (the title and price are already shown), a warning sign for « Lien illisible ». A
  screen reader hears each change once, politely (« « Lampe » : titre et prix trouvés. »), and the
  guests' page says « Mise à jour depuis le lien… » then that the item is up to date. The page asks
  its own server a few-byte question (`{ version, live }`) every 2 seconds, then 10, only while an
  item is on its way and the tab is shown, and reloads only when something moved, never under a
  wish being edited or a gift being written. API: `GET /manage/lists/:id/live`, `GET /public/live`,
  `enrichmentStep` on the items, `stage` on the guests' items. The fingerprint never moves with a
  contribution (anti-spoil). See [Live updates](docs/live-updates.md).
- The worker writes the title and the price as soon as the page is read, then fetches the images:
  migration 0012 adds `enrichment_step` to the items.
- Every list and every wish can be archived and restored, or deleted for good. A wish has a box
  (« Archiver ») and a bin (« Supprimer », after a dialog that says it cannot be undone); archived
  and received wishes come back with the arrow. Archived lists wait on the home page under « Listes
  archivées », to restore or delete; « Supprimer la liste » is in the list's settings. A deletion
  removes the wish from its list, events and links, with its images, and cancels the gifts pledged
  to it. The relatives who meant to give an archived or deleted wish are told on their link, « Des
  envies ont quitté la liste », so that they do not buy it; an archived wish's gift can be taken
  back. The owner is never told whether anything was given (anti-spoil). API: `DELETE
  /manage/lists/:id`, `DELETE /manage/items/:id`, `GET /manage/lists?archived=true`, `POST
  /public/gifts/gone`, and the same routes in the REST API v1. Migration 0013 adds `deleted_at`.

### Changed

- A free item no longer says « Libre. » (« Free. » in English, read as « gratuit » next to a price):
  its icon says it. The gauge counts « à offrir » (« to give »).
- The givers' initials go above the words on a narrow card, and the price stays on the title's
  first line.
- A wish's « Archiver » and « Remettre dans la liste » buttons become icons, with their words on
  hover and for a screen reader.

### Fixed

- An event's link no longer shows the wishes of an archived list.
- The list page stopped looking again after its first check while items were being completed:
  their title, price and image only showed after a manual reload.

## [0.0.5] - 2026-11-25

### Added

- A reload button (two turning arrows, its name in a tip on hover and focus) on each item, « Recharger », and on a list page, « Recharger les liens », read the links again: a new
  price, a better photo, or what an improved reader now finds (the Amazon photo fixed below also
  reaches the wishes added before). The items show « Lecture du lien… » as for a new one, and a
  « Lien illisible » can be tried again. The owner's words win: a title or a price they typed or
  changed is kept, a photo they sent stays; the page's own values follow the page. No burst
  towards a site: the items of a same site are read 5 seconds apart, and each owner may ask 30
  item reads and 3 list reads per minute. API: `POST /manage/items/:id/refresh` and
  `POST /manage/lists/:id/refresh` (also in the REST API v1). Migration 0010 adds `found_title`
  and `found_price_cents` to the items, filled from their history.
- On a list page, the buttons speak with icons: « Je l'ai reçu » with a tick (it said « Reçu »),
  and an eye for « Aperçu » and three linked dots for « Partager cette liste », their words in a
  tip on hover and on keyboard focus (and their full name for a screen reader). « Se déconnecter »
  stays at the top right of the bar on every width: the links go under it when the bar is narrow,
  and on a phone it is a door with an arrow.

- Wishalia speaks English as well as French: the management app, the public host's home page, the
  guests' page, the e-mails and the name of a first list. Each page follows the browser's
  language; « Réglages » › « Langue » sets one for the account, on every device (`auto` by
  default), and the public pages and the sign-in page have a button for the other language, kept
  on the device (`wishalia.locale`). Dates and amounts are written in the reader's format, in
  euros as before. `DEFAULT_LOCALE` (chart: `config.defaultLocale`, `fr` by default) is the
  language for a browser that asks for neither. API: `locale` in `GET`/`PATCH /manage/me`;
  migration 0011 adds `locale` to the users. The words live in the new `@wishalia/i18n` package,
  and a test of the CI checks that each language has every word ([Languages](docs/i18n.md), with
  how to add one).

### Fixed

- The image of an Amazon page is the product's photo: the worker took the first pictures of the
  page, which on Amazon are banners and ads. It now reads the photo shown big, in its largest size,
  then the other photos of the gallery, only Amazon's product photos and each photo once.

## [0.0.4] - 2026-11-25

### Added

- « Importer une liste » (`/importer`, linked from the home page) brings wishes kept elsewhere: a
  Wishlistr list from its public address, a CSV or JSON file (exports of other services, a
  spreadsheet, columns named in French, English, German or Spanish) or a text pasted with one wish
  per line. The page shows what it found before anything is added; the person keeps what they want
  and picks a new or existing list. Titles, links, notes, prices in euros and quantities come along;
  links already in the list are not added twice, and the worker completes the rest from the links.
  API: `POST /manage/imports/preview` and `POST /manage/imports`. Chart: the management app's form
  limit is `3M` when images are off (it was the 512 KB default).
- An item waiting for its link to be read shows it at a glance: a turning icon with « Lecture du
  lien… » and, with images on, an empty frame where its image will go (both still for those who ask
  for less motion). The
  list page keeps looking for 10 minutes instead of one; « Lien illisible » marks a link that could
  not be read.
- « Retirer votre image » on the « Image » page erases the image the owner sent: the item goes back to
  the page's image, and Wishalia reads the link again for fresh ones
  (`DELETE /manage/items/:id/image/upload`, also in the REST API v1).
- The worker removes, every 6 hours, the image files no image names any more (a write cut halfway,
  a removal that failed, a file left half written), in the volume or the bucket, once they are a
  day old. The images people see or can choose are never touched. Chart:
  `images.cleanup.intervalHours` (`0`: off) and `images.cleanup.graceHours`; metrics
  `wishalia_image_cleanup_*`.

### Fixed

- The price of an Amazon page (amazon.fr and the other countries) is read: Amazon writes no JSON-LD
  and no price tag, so the worker reads the price to pay shown in the page (never the struck-out
  « Prix conseillé »), then the hidden fields of the cart and the variants' data. The microdata
  `itemprop="price"` of other shops is read too. A wall against robots (Amazon's CAPTCHA, a Robot
  Check, a Cloudflare or DataDome challenge) is tried again later, then « Lien illisible », instead
  of being read as the product.

## [0.0.3] - 2026-11-25

### Fixed

- The chart's Garage restarted every half hour or so on a slow volume (NFS): its liveness probe
  asked `/health`, which reads the metadata database, and gave up after one second. Liveness now
  checks the S3 port; `/health` decides readiness only, with 10 seconds to answer. PostgreSQL's
  probes get 5 seconds too.
- The Garage console ignored the chart's `affinity`: it now follows it, like every other pod.
- The Garage console starts with OIDC on: the chart now gives it scopes, `openid`, `profile` and
  `email` by default (`images.garage.ui.oidc.scopes`); garage-ui stopped with « oidc scopes are
  required ». `GARAGE_UI_AUTH_OIDC_SCOPES` in `images.garage.ui.env` still wins.

## [0.0.2] - 2026-11-25

### Added

- An optional web console for the chart's Garage, [Garage UI](https://github.com/Noooste/garage-ui)
  (`images.garage.ui.enabled`, off by default): browse the images in the bucket, its key and the
  node. Sign-in with your OIDC provider (who may sign in is set in
  `images.garage.ui.env`), or with Garage's admin token; its own host on the ingress,
  or none (port-forward). Garage then takes an administration token (`GARAGE_ADMIN_TOKEN`), which
  only the console may use (NetworkPolicy). See [Images](docs/images.md#its-console-garage-ui).
- A home page on the public host (`hosts.public`): a welcome, « Vous avez reçu un lien ? » to open
  or paste a link, « Se connecter » (or « Mes listes » once signed in) to the management app, and
  « Trouver une liste publique », a search by first name or list name, without case or accents.
  See [Public view](docs/public-view.md#the-home-page).
- Each list is « Privée » (the default: seen only through a share link) or « Publique », in its
  settings. A public list is found by the home page and gets an open link anyone may take part
  through, without seeing who else gives, at 5 gifts a minute per address at most. Turning it
  private cuts that address at once. API: `visibility` and `openUrl` on the lists (`/manage`, REST
  API v1), `GET /public/home`, `open` in `GET /public/view`; migration `0009_public_lists`.

## [0.0.1] - 2026-11-24

The first release: images `ghcr.io/arcanexus/wishalia-{api,worker,web-app,web-public}:0.0.1` and
the chart `oci://ghcr.io/arcanexus/charts/wishalia` 0.0.1.

### Added

- The chart can give its volumes to their pods' users, for volume drivers that do not apply
  `fsGroup`, such as NFS through csi-driver-nfs (`volumePermissions.enabled`, off by default): an
  init container, root with the `CHOWN` capability only, gives the root folder of the PostgreSQL,
  image and Garage volumes to the pod's user, and changes nothing when it is already theirs.
- [Authentication](docs/authentication.md) shows how to set up Authentik as the owners' OIDC
  provider, in its interface or with a blueprint.
- The management app installs on a phone, a tablet or a computer (Progressive Web App): a manifest
  (`/manifest.webmanifest`, named after `APP_NAME`), icons (192, 512, maskable, Apple touch), a
  status bar colour that follows the theme and mode, and a service worker that keeps only the app's
  code and icons, never a private page, with a « Pas de connexion » page when offline.
- Web Share Target: on Android, « Partager » then « Wishalia » from any app opens « Ajouter une
  envie » (`/ajouter`) with the shared link and words in the field, a choice of list, and one button
  to add. The page never adds on its own. A shared link survives the sign-in page.
- iOS Shortcut, documented step by step ([Install the app](docs/install-app.md)): through the add
  page, or in the background with a REST API v1 token.
- « Réglages » shows how to install the app on the device in hand, an « Installer Wishalia » button
  where the browser offers one, and the address for the iPhone Shortcut.
- The chart can deploy the images' S3 bucket itself: [Garage](https://garagehq.deuxfleurs.fr), one
  node, with its volume (or an existing claim), inside the cluster only (`images.garage.enabled`,
  off by default; the images stay on a volume by default). Garage makes the bucket and its key from
  `existingSecret` at its first start. MinIO is not offered: its community edition is no longer
  maintained.
- The Helm chart deploys its own PostgreSQL when you have none (`postgresql.enabled`, the default):
  the official image as a StatefulSet with its volume (or an existing claim), a password made once and kept, a
  NetworkPolicy, and `DATABASE_URL` given to the API and the worker. With your own PostgreSQL, set
  `postgresql.enabled=false` and give its URL in `externalDatabase.existingSecret` (any key) or in
  `existingSecret`. The migrations wait for the database to start, and take a lock so that several
  API pods never apply them at once.

### Changed

- Items no longer carry `imageKey` (always empty until now) in the APIs, REST v1 included: they carry
  `image` (signed thumbnail paths, or `null`) and `imageCrop`.
- docker compose pins imgproxy (v4.0.25) and signs its paths with local keys, as in production.

- The product is named **Wishalia**, and the code name `wishlist` is gone: default `APP_NAME` and
  chart `config.appName`, packages (`@wishalia/*`), images (`ghcr.io/arcanexus/wishalia-*`, no longer
  derived from the repository name), the chart (`charts/wishalia`), cookies (`wishalia.*`), metrics
  (`wishalia_*`), the development database and bucket, README, website, documentation, and a new
  logo (five relatives in a circle around a gift). Nothing was deployed yet, so nothing breaks. The
  links point to `Arcanexus/wishalia`, the repository's new name.

### Fixed

- After a move within an app, the page title could show in a corner: SvelteKit's route announcer
  hides itself with a `style` attribute that the CSP blocks. The shared styles now hide it.
- The words guests leave for the owner (« À lire après l'occasion ») never reached them: once the
  secret is lifted, the event page shows each one under the gift it goes with.
- The gifts made without an event never showed who gave them: the list's page now shows who gave
  what, and their words, once the item is received or the list's secret lifted.
- The REST API v1 gave who gave what, with amounts, in an item's history once a secret was lifted,
  against its rule of never giving contribution data. Sealed entries now stay out of v1 for good;
  the management app still shows them after the secret is lifted.
- Both frontends' root element used a `style` attribute that their CSP (`style-src 'self'`)
  blocked: it is a class now.
- The sign-out and light/dark buttons were refused by the CSRF check in real browsers: with
  `Referrer-Policy: no-referrer`, a plain form sends `Origin: null`. The two frontends now send
  `same-origin`, which still never gives a share link token to another site.
- The OIDC callback URL in the documentation is `/auth/callback/oidc`.

### Added

- Items show an image (docs/images.md). The worker takes up to four images from the page of an
  item's link, through the same SSRF guard as the page, keeps only real images read from their bytes
  (JPEG, PNG, WebP, GIF, AVIF, HEIC; never SVG; 120 px to 50 megapixels, 10 MB at most) on a volume
  or in an S3 bucket, and the item shows the first. An « Image » page per item lets the owner choose another,
  send their own photo (made lighter on the device when over 1.5 MB) and frame it in a square, by
  dragging, tapping, the arrow keys or a slider. imgproxy makes the thumbnails from signed paths
  only; the two frontends serve them under `/img/` on their own host, so the CSP keeps
  `img-src 'self'` and imgproxy and the files stay inside the cluster. The images show on the
  owner's lists, in the preview and in the family's view. New table `wish_images`, items get
  `image_id` and `image_crop`; open items with a link are read once more for their images. New
  routes `GET /manage/items/:id/images`, `PUT` and `PATCH /manage/items/:id/image` (also in the REST
  API v1), `image_changed` history entries, `features.images` in `/manage/me`, and the package
  `@wishalia/storage`. The files live where you choose (`IMAGE_STORAGE`, chart `images.storage`):
  on a volume (`volume`, the default: a PersistentVolumeClaim created by the chart and kept on
  uninstall, or `images.persistence.existingClaim`; imgproxy mounts it read-only, and a
  `ReadWriteOnce` volume keeps the API, the worker and imgproxy on one node), or in an S3 bucket
  (`s3`, MinIO). Chart: `images.*` deploys imgproxy (internal, NetworkPolicy to the two frontends)
  and sets `BODY_SIZE_LIMIT` on the management app.

- Items added with a link complete themselves: the worker reads the page (JSON-LD `Product`, then
  Open Graph, then `<title>`) and fills the title, while it is still the site's name, and an empty
  price. It never reaches an internal address (checked after DNS and at each redirect), stops at
  10 s and 3 MB, tries 3 times, and writes an `enriched` history entry. The list page shows the
  items being completed. The queue is a column in PostgreSQL (`enrichment`, migration `0007`), and
  the worker now needs `DATABASE_URL`. New metrics `wishalia_enrichment_*`.
- Reordering a list's items: a handle to drag with a mouse or a finger, and « Monter » / « Descendre »
  arrows for one tap, the keyboard or without JavaScript; the new place is announced. The API takes
  the whole new order at once (`PUT /manage/lists/:id/order`), or nothing when the list changed.
- « Aperçu » on a list page: the list as relatives see it, with made-up gifts plainly marked as
  examples, built without reading any real contribution. The guests' item card and drawings moved
  to `@wishalia/ui` so that both apps draw them the same way.
- Public view of the share links (`/s/<token>`): the list or the event, whose wishes they are, each
  item with its price, notes, link and where it stands (free, reserved by whom, copies left, the
  pool's progress, given at every occasion, received), what is still to give first. The owner on
  their own link is warned and sees no funding at all. An unknown, revoked or expired link gives
  one same page. Same title and preview for every link, `noindex`, never cached; light/dark button.
  See [Public view](docs/public-view.md).
- A list's settings in the management app: its name, a theme forced on everyone (or none), when the
  secret of the gifts made without an event lifts, lifting it, and archiving the list, the last two
  behind a box to tick. See [Management app](docs/management-app.md#a-lists-settings).
- Editing an item in the management app, in place: its name, its kind (a gift, possibly given at
  every occasion; several copies; a pool with an optional target), its price, its list, its link
  and its notes. Works without JavaScript. See
  [Management app](docs/management-app.md#editing-an-item).
- The public view draws where things stand: a pool's bar split by event, with a mark at the target
  and the overshoot hatched past it (« objectif atteint, 60 € en excédent »); one box per copy;
  the givers' initials; « Presque complet » from 80 %; and, at the top, where the event or the
  list stands (« 2 complets, 1 en cours, 0 libre »). See [Public view](docs/public-view.md).
- Contributions folded for a visitor nobody knows on the public view (no account, nothing given
  from the device): states, progress, names and the give buttons stay out of the page until
  « Je ne suis pas Léa », remembered for the link on the device. See
  [Public view](docs/public-view.md#a-visitor-nobody-knows).
- Giving from the public view: reserve a gift or some copies, chip in to a pool, with a word for the
  owner and the choice to stay discreet; on a list link, the event the gift is for. The person sees
  their gifts and withdraws them; without an account, the withdraw key stays in an HttpOnly cookie
  scoped to the link, and their first name is remembered. Works without JavaScript.
  See [Public view](docs/public-view.md#giving).
- `@wishalia/ui`: the design tokens, fonts, logo and light/dark button, shared by the two frontends.

- Passkeys in the management app: « Se connecter avec une clé d'accès » and the passkeys offered in
  the e-mail field's suggestions on `/connexion`; « Clés d'accès » in the settings to add, rename and
  delete them. Passkeys are discoverable (no email to type), and adding one needs a sign-in of less
  than a day. The API tests run the real WebAuthn ceremonies with a software authenticator.
- Management app, settings (`/reglages`): the name, the theme and light or dark, stored with the
  account and followed by the header button and the device's cookies; the API tokens (made, shown
  once, revoked) when the REST API v1 is on. The header gets « Réglages ».
- `GET /manage/me` gives the person's `theme` and `mode`; `PATCH /manage/me` changes them and the
  display name. Migration `0006_user_display_settings`.
- Management app, sharing (`/partage`): one link per guest or group for a list or an event, with
  an optional end date, its address shown once with « Copier le lien » and « Envoyer… », the
  device marked as the owner's, the active links and their revocation behind a confirmation.
  « Partager cette liste » and « Partager cet événement » lead there. The header gets
  « Partager », and its mode button an icon.
- Management app, events (`/evenements`): the events, upcoming and past, their creation and
  settings, the items an event selects (added from every list in one tap, or removed), and lifting
  the secret once allowed, behind a confirmation. Then each item shows who gave what for the event.
  A Christmas event turns the automatic theme to Christmas. The header gets « Mes listes » and
  « Événements ».
- Management app, first screens (see [Management app](docs/management-app.md)): signing in by
  e-mail link or single sign-on (`/connexion`, button named by `auth.oidc.name` / `OIDC_NAME`),
  signing out, the lists with their number of wishes, list creation, the quick add (shown at once,
  undo offered when the link is already there) and a list page where items are marked received,
  archived or put back. Neutral and Christmas themes in light and dark, the header button that
  switches the mode (kept in the `wishalia.mode` cookie, applied server side without a flash), the
  theme a list forces, Nunito and Inter. Every page passes axe (WCAG 2.2 AA) in both modes, on a
  phone and a computer, and works without JavaScript.
- `@wishalia/domain`: `resolveTheme`, `parseThemeChoice`, `parseModeChoice`, `nextMode`.
- Chart: `auth.oidc.name`; `docs/chart-values.md` now lists the `auth.*` values.
- REST API v1 (`/v1/*`) on its own host (`hosts.api`, off by default), for scripts and home
  automation: personal access tokens made, listed and revoked in `/manage/api-tokens` (hash stored,
  1 to 365 days, read-only option), the rights of `/manage` without any contribution data, a rate
  limit per token (`API_RATE_LIMIT`) and an OpenAPI 3.1 description at `/v1/openapi.json`. The
  ingress forwards `/v1` only on that host, and the API refuses its other routes there. See
  [REST API v1](docs/rest-api.md).
- Migration `0005_api_tokens`.

- Share links per guest or group, for a list or an event: created, listed and revoked in
  `/manage/share-links`, with the device marker that recognises the owner without a session.
- Public view API (`/public/*`): the view of a share link, contributions and reservations (pools
  with overshoot, unique and quantity items, repeatable items per event) and their withdrawal by
  their author. A contribution may have no event, since a list is not always tied to one; its
  secret then lifts as the list says (`revealMode`): when the owner marks the item received
  (default), or when they lift the secret of the list (`POST /manage/lists/:id/reveal`). The owner gets no funding until every
  secret of an item is lifted, and cannot contribute. See [Public view API](docs/public-api.md).
- `@wishalia/domain`: `isShareLinkActive`, `refuseContribution`, and `canSeeContributions` now takes
  the secret of an event or of an item (`SecretState`).
- Migration `0004_contributions_without_event`: the event of a contribution becomes optional, the
  list's `reveal_mode` and `revealed_at`, and the hash of the key a guest without an account uses
  to withdraw their contribution.
- Social preview image (`docs/images/social-preview.png`, 1280 × 640) for the repository and the
  website's Open Graph tags, and a dark logo variant used by the README and the website in dark
  mode.
- Management API (`/manage/*`): lists, items (quick add from a URL or text, in-place edits, moves,
  received and archived), events (item selection, reveal of the secret) and the history of each
  item. Everything is scoped to its owner (404 otherwise) and never returns contribution data.
  See [Management API](docs/api.md).
- A list can force its theme (`neutral` or `christmas`) on everyone who opens it (migration
  `0003_list_theme`).
- `@wishalia/domain`: `parseQuickAdd`, `cleanUrl` (tracking parameters removed, only http(s)
  links) and `diffWish` for the history.
- JSON errors on every route, without internal details in a 500.
- [Branding](docs/branding.md): logo, neutral and Christmas palettes in light and dark, fonts, and
  the theme settings each person will get (theme and light/dark mode) and the theme a list can
  force.

- Sign-in with Better Auth in the API: OIDC for the owners, passkeys and magic links for the
  family, no password. Invitation only (`OWNER_EMAILS`). A 30-day `__Secure-` session shared by the
  two hosts (`COOKIE_DOMAIN`). See [Authentication](docs/authentication.md).
- The management app proxies `/auth/*` to the internal API; `/manage/*` needs a session
  (`/manage/me`).
- Migration `0002_auth`: sessions, accounts, verifications and passkeys tables.
- `/readyz` of the API checks the database.
- Chart: `auth.*` values (owners, cookie domain, OIDC, magic link sender), with a guard on the
  cookie domain.
- Prometheus metrics on every component: `/metrics` on its own port (`METRICS_PORT`, 9464 in the
  chart), request durations per route pattern, Node.js process metrics, `wishalia_build_info`. No
  metric describes contributions. See [Monitoring](docs/monitoring.md).
- Chart: `metrics.*` values, a `metrics` port on every Service (the worker gets a Service for it),
  NetworkPolicy rules for the scrape (`metrics.allowFrom`) and an optional ServiceMonitor.
- Data model: nine tables (users, lists, items, series, events, event items, contributions, share
  links, item history) and the first migration. See [Data model](docs/data-model.md).
- `item_events` is append-only, enforced by a database trigger.
- Share links store only the SHA-256 hash of their token.
- `@wishalia/domain`: funding rules (totals, remaining, overshoot, segments per event, item states)
  and the anti-spoil rule (`resolveViewer`, `canSeeContributions`, `canSeeHistoryEntry`).
- Demo data (`db:seed`) and the migration entry point of the API image (`node dist/migrate.js`).

- Monorepo (pnpm + Turborepo, TypeScript strict) with four components: the API (Fastify, separate
  `/manage` and `/public` scopes), the worker, the management app and the public view (SvelteKit).
- `@wishalia/domain`: amounts in cents, parsing of amounts typed the French way (`12,50`).
- Security headers on every response: strict CSP, `no-referrer`, no framing.
- Generic page titles and link previews on the public view: they never reflect the state of a list.
- One Dockerfile for the four images (`--build-arg APP=...`), non-root and without npm at run time.
- Helm chart `charts/wishalia`: four Deployments, two hosts, internal API behind a NetworkPolicy,
  hardened pods, migration Job. See [Chart values](docs/chart-values.md).
- CI: format, lint, typecheck, tests with a coverage threshold and badge, chart lint, multi-arch
  images scanned by Trivy, CodeQL, dependency audit, Dependabot, release, chart publication.
- Documentation in `docs/`, published to the wiki, and the product website on GitHub Pages.
