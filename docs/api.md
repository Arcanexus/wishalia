# Management API

The routes of `/manage/*`, which the management app calls server side. The API is internal: these
routes are not reachable from the internet (see [Architecture](architecture.md)). The routes of the
share links are in [Public view API](public-api.md). The [REST API v1](rest-api.md), for scripts, serves
the same routes with personal access tokens.

Every route needs a session (see [Authentication](authentication.md)) and answers `401` without
one. Everything belongs to an owner: a list, an item or an event of someone else answers `404`,
exactly like a missing one, so that ids cannot be probed.

**Anti-spoil:** no response of `/manage` carries contribution data, ever. Items are serialised field
by field, never from a raw row. The history shows the contributions of an event only once its
secret is lifted (`canSeeHistoryEntry` in `@wishalia/domain`). Once it is, a contribution's entry
gives the amount or the copies, the guest's name (`null` when anonymous) and their word for the
owner (`message`, « À lire après l'occasion », `null` when none).

## Errors

JSON only: `{ "error": "<code>" }`, with `issues` (`path`, `message`) for a `400`.

| Status | `error`                                                                                 | When                                                         |
| ------ | --------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| 400    | `invalid_request`                                                                       | A field is missing, invalid or unknown; an id is not a uuid. |
| 401    | `unauthenticated`                                                                       | No valid session.                                            |
| 404    | `not_found`                                                                             | Missing, or someone else's.                                  |
| 409    | `too_early`, `secret_already_lifted`, `repeatable_never_received`, `reveal_on_received` | See the routes below.                                        |
| 500    | `internal`                                                                              | Never with details: they go to the API log.                  |

## The signed-in person

| Route              | Body                                         | Answer                                                                                                                                                         |
| ------------------ | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /manage/me`   |                                              | `id`, `displayName`, `email`, the display settings `theme` and `mode`, the `locale` (`auto`, `fr` or `en`), and `features.images`.                             |
| `PATCH /manage/me` | `displayName`?, `theme`?, `mode`?, `locale`? | The person. `theme`: `auto`, `neutral`, `christmas`; `mode`: `device`, `light`, `dark`; `locale`: `auto` (the browser's), `fr` or `en` ([Languages](i18n.md)). |

## My participations

| Route                        | Answer                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /manage/participations` | The lists of others where the person gave, signed in ([My participations](participations.md)), by share link, the most recent first: `key`, `kind` (`list` or `event`), `name`, `owners`, `picture` (null for an event), `url` (the guests' page through a participation key, null once the link no longer opens), `lastAt`, and `gifts` (`id`, `itemId`, `title`, `listName`, `amountCents` or `units`, the person's own, added up per wish). |

The one route of this scope that names contributions: the person's own only, never one on their own
lists, so the owner of a list learns nothing here.

## Lists

| Route                            | Body                                                                                   | Answer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| -------------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /manage/lists`              | `?archived=true`                                                                       | The lists in their order, with `itemCount` (open items) and their picture (`icon`, null for the default, and `image`, null without one); with `archived=true`, the archived ones instead (never the deleted ones).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `POST /manage/lists`             | `name`                                                                                 | `201`, the list, placed last.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `PATCH /manage/lists/:id`        | `name`, `position`, `archived`, `theme`, `revealMode`, `visibility`, `icon`, `eventId` | The list. `eventId` is an event the person organises or joined, or `null` (see [Events](events.md)): every item of the list is then in it, and its day is the list's `endDate` (a list also gives its `event`: `id`, `name`, `kind`, `date`). `icon` is one of the icons of [Pictures of the lists](list-pictures.md), or `null` for the default one; choosing one removes the image the owner sent. An archived list leaves `GET /manage/lists`; `archived: false` restores it. `visibility` (`private`, the default, or `public`): a public list is found by the public host's home page and gets an open link, given as `openUrl` (null while private); turning it private revokes that link, and turning it public again makes a new one. `theme` (`neutral`, `christmas` or `null`) is forced on everyone who opens the list; the light or dark mode stays personal. `revealMode` (`received` or `manual`) says how the secret of the contributions without an event lifts, and is frozen once lifted (`409`). |
| `PUT /manage/lists/:id/image`    | The image as the body                                                                  | The list, its `image` (signed squares) shown instead of its icon. Checked as an item's image (`415`, `413`, `422`, `503 images_off`); it replaces the previous one.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `DELETE /manage/lists/:id/image` |                                                                                        | The list, its icon shown again; the file is erased. `404 no_image` without one.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `POST /manage/lists/:id/reveal`  |                                                                                        | `manual` mode only (`409 reveal_on_received` otherwise): lifts that secret, for good.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `GET /manage/lists/:id/items`    |                                                                                        | Its items: open first in their order, then received, archived.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `PUT /manage/lists/:id/order`    | `{ itemIds }`: the open items, each once, in the new order                             | `204`. An order a moment behind is merged: an id that is no longer an open item of the list is left out, an open item not named stays at the top. `400` for an id given twice. No history.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `POST /manage/lists/:id/refresh` |                                                                                        | `{ queued }`: the open items with a link, not being read already, go back to the worker, spaced 5 s apart per site ([Enrichment](enrichment.md#reading-a-link-again)). 3 per minute per owner (`429 rate_limited`). History: `refresh_requested`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

## Items

| Route                                   | Body                                                                                                                               | Answer                                                                                                                                                                                                                                                                                                                                                                                    |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /manage/items`                    | `input` (URL and/or text), `listId`?, `parentId`? (a series: the new item is its last volume)                                      | `201`, the item, plus `duplicateOf`: open items with the same link.                                                                                                                                                                                                                                                                                                                       |
| `GET /manage/items/:id`                 |                                                                                                                                    | The item.                                                                                                                                                                                                                                                                                                                                                                                 |
| `PATCH /manage/items/:id`               | `title`, `url`, `notes`, `priceCents`, `targetCents`, `quantity`, `kind`, `repeatable`, `status`, `listId`, `position`, `parentId` | The item. A series takes only `title`, `notes`, `status` (never `received`: `409`), `listId` (its volumes move too) and `position`.                                                                                                                                                                                                                                                       |
| `GET /manage/items/:id/history`         |                                                                                                                                    | The history entries the owner may see, oldest first.                                                                                                                                                                                                                                                                                                                                      |
| `POST /manage/items/:id/refresh`        |                                                                                                                                    | The item, `enrichment: "pending"`: its link is read again; the owner's own title, price and photo are kept. Unchanged while being read. `409 no_link`, 30 per minute per owner (`429 rate_limited`). History: `refresh_requested`.                                                                                                                                                        |
| `GET /manage/items/:id/images`          |                                                                                                                                    | `imageId`, `crop`, and `images`: the owner's own, then the page's, each with `source`, signed `sources` and `volume` (null). A series adds every image of its volumes, in their order, each with its `volume` (`id`, `title`); `PATCH /manage/items/:id/image` accepts them for the series.                                                                                               |
| `PUT /manage/items/:id/image`           | the image itself (`image/*` or `application/octet-stream`), 10 MB at most                                                          | The item, showing it. `415 not_an_image` (read from the bytes; never SVG), `413`, `422 image_too_large`, `503 images_off`.                                                                                                                                                                                                                                                                |
| `POST /manage/items/:id/image/url`      | `url`: the address of an image, `http(s)`, 2 048 characters at most                                                                | The item, showing it, as `PUT` would: the API fetches the image through the SSRF guard and keeps it as the owner's own (the address is not kept). `400 invalid_url`, `422 url_refused` (not a public address, or another port), `415 not_an_image`, `413 too_heavy`, `502 url_unreachable`, `429 rate_limited` (20 a minute), `503 images_off`. History: `image_changed` (`from: "url"`). |
| `PATCH /manage/items/:id/image`         | `imageId`? (one of the item's, or `null` for none), `crop`? (`{ x, y, width, height }` fractions, or `null`)                       | The item. Another image starts whole. History: `image_changed`.                                                                                                                                                                                                                                                                                                                           |
| `POST /manage/items/:id/copy`           | `listId`: a list of the owner, this one or another                                                                                 | `201`, the copy: same words, link, price, kind, images (files copied) and volumes, first in the list, in no event, nothing given to it. See [Moving and copying](move-copy.md).                                                                                                                                                                                                           |
| `DELETE /manage/items/:id`              |                                                                                                                                    | `204`: deleted for good, open, received or archived; see [Archiving and deleting](archive-delete.md). `404` once deleted.                                                                                                                                                                                                                                                                 |
| `DELETE /manage/items/:id/image/upload` |                                                                                                                                    | Removes the image the owner sent, file included. The item shows the page's first image (or none), and is queued for a fresh enrichment when it has a link. `404 no_upload`. History: `image_changed`.                                                                                                                                                                                     |

An item carries `enrichment` (`pending`, `done`, `failed` or `null`) and, while pending,
`enrichmentStep: "images"` once its title and price are written and its images are on their way.
`GET /manage/lists/:id/live` answers `{ version, live }`: a fingerprint of the list's items as shown,
never moved by a contribution, and how many are still being completed, never cached
([Live updates](live-updates.md)).

An item carries `image`: signed paths of its picture in three sizes (`small`, `medium`, `large`),
served by the frontends under `/img/`, and `gallery`, the signed `large` paths of its other images
(whole, in the page's order, seven at most), or `null`; and `imageCrop`. The files' place (on the volume or
in the bucket) is never given. See [Images](images.md).

The quick add takes what the person typed or shared: a URL, free text, or text with a URL in it.
The item is created at once, first in its list (the first list of the owner when `listId` is left
out, created as "Mes envies" on the very first add). Until the enrichment finds the real title, a
bare URL gets the site name. A duplicate link is flagged, not refused: the app offers to undo.

URLs are cleaned before they are stored: tracking parameters (`utm_*`, `fbclid`, Amazon `tag`...)
and fragments go, and anything that is not an `http(s)` link is refused, so that a stored link can
never run code.

A `quantity` item needs a `quantity`. A repeatable item is never `received` (`409`).

### History entries written

| Change                           | Entry                                   | Payload                              |
| -------------------------------- | --------------------------------------- | ------------------------------------ |
| Quick add                        | `created`                               | `title`, `url`                       |
| Import                           | `created`                               | `title`, `url`, `importedFrom`       |
| Fields edited                    | `updated`                               | `changes`: `{ field: { from, to } }` |
| Price edited                     | `price_changed`                         | `from`, `to` (cents)                 |
| Moved to another list            | `moved`                                 | `from`, `to` (list ids)              |
| Copied (on the original)         | `copied`                                | `to` (the copy), `listId`            |
| Copied (on the copy)             | `created`                               | `title`, `url`, `copyOf`             |
| Status `received` / `archived`   | `received` / `archived`                 |                                      |
| Back to `open`                   | `updated`                               | `changes.status`                     |
| Added to / removed from an event | `added_to_event` / `removed_from_event` | `eventId`                            |
| Deleted (an item, or its list)   | `deleted`                               | `listId` when the list was deleted   |

Each entry is written in the transaction of the change: a change is never stored without it.
Reordering (`position`) writes no entry.

A deleted list or item answers `404` on every route. `DELETE /manage/lists/:id` (`204`) deletes a
list, archived or not, with its items, and revokes its share links. Both deletions cancel the gifts
still pledged (sealed `contribution_withdrawn` entries), and are always allowed: refusing would give
a gift away. See [Archiving and deleting](archive-delete.md).

## Imports

| Route                          | Body                                                                                         | Answer                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------ | -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /manage/imports/preview` | `{ source: "wishlistr", address }` or `{ source: "csv" \| "json" \| "text", content }`       | What it would add, nothing stored: `source`, `listName`, `items` (`title`, `url`, `notes`, `priceCents`, `quantity`), `skipped` (`row`, `reason`: `no_title`, `too_many`), and `address` (the page read) for Wishlistr. `422` `invalid_address`, `invalid_csv`, `invalid_json`, `no_columns`, `not_a_wishlistr_list`, `too_large`, `empty`; `404 remote_not_found`, `502 remote_unreachable`, `429 rate_limited` (10 remote reads a minute). |
| `POST /manage/imports`         | `source`, `listId` or `listName` (a new list), `items` (1 to 500, as the preview gives them) | `201`, `listId`, `added`, `duplicates` (links already open in that list, not added), `skipped` (no title or link). Every item is cleaned again; an archived or someone else's list is `404`.                                                                                                                                                                                                                                                 |

The address of a Wishlistr list is never fetched as typed: the API builds
`https://www.wishlistr.com/<name>/` from it and refuses anything else. Not in the REST API v1. See
[Importing a list](import.md).

## Events

An event may be shared by several people, and a list may be for an event: see [Events](events.md).
Every route answers `404` to someone who is not one of the event's people.

| Route                                     | Body                                                                    | Answer                                                                                                                             |
| ----------------------------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `GET /manage/events`                      |                                                                         | The events the person organises or joined, by date.                                                                                |
| `POST /manage/events`                     | `name`, `date` (YYYY-MM-DD), `kind`?, `revealDelayDays`? (3), `listId`? | `201`, the event, organised by the person; with `listId`, that list of theirs is for it at once.                                   |
| `PATCH /manage/events/:id`                | the same fields, but `listId`                                           | The event; organiser only (`403 organizer_only`). `date` and `revealDelayDays` are frozen once anyone lifted their secret (`409`). |
| `GET /manage/events/:id/items`            |                                                                         | The person's own items in it: those of their lists for it (`throughList: true`) and those they picked.                             |
| `PUT /manage/events/:id/items/:itemId`    |                                                                         | `204`. Adding twice, or an item of a list for it, changes nothing.                                                                 |
| `DELETE /manage/events/:id/items/:itemId` |                                                                         | `204`, `404` when the item was not selected, `409 in_through_list` for an item of a list for it.                                   |
| `POST /manage/events/:id/reveal`          |                                                                         | Lifts the person's own secret: the event, or `409 too_early` with `availableAt`.                                                   |
| `POST /manage/events/:id/invitation`      |                                                                         | `201`, `{ token }` of a new invitation link, given once; it replaces the former one. Organiser only.                               |
| `DELETE /manage/events/:id/invitation`    |                                                                         | `204`: nobody else may join. Organiser only.                                                                                       |
| `POST /manage/events/invitation`          | `token`                                                                 | What the invitation is for: `id`, `name`, `kind`, `date`, `organizer.displayName`, `joined`; `404 invitation_not_found`.           |
| `POST /manage/events/join`                | `token`                                                                 | Joins it: the event. Joining twice changes nothing.                                                                                |

An event says where the person's own secret stands: `revealAvailableAt` (from when they may lift it
by hand: the end of the event day, midnight in `TIME_ZONE`), `autoRevealOn` (the day at whose
midnight it lifts by itself, `null` for who left), `canReveal` and `secretLifted`. Lifting the secret
is final, and lifts it for that person only. It also gives the person's `role` (`organizer` or
`member`), `left`, `visibility` (`private` or `public`), `openUrl`, `openAddress` and
`openAddressUrl` (a public event's open link), `dateFrozen`, its `people` (`displayName`,
`organizer`, `me`) and the person's own `lists` for it (`id`, `name`).

| Route                               | Body         | Answer                                                                                     |
| ----------------------------------- | ------------ | ------------------------------------------------------------------------------------------ |
| `PATCH /manage/events/:id`          | `visibility` | Public: an open link (the home page's search gives it); private: it stops. Organiser only. |
| `PUT /manage/events/:id/address`    | `address`    | Its open link's easy-to-type address; `409 event_not_public` while private.                |
| `DELETE /manage/events/:id/address` |              | The open link keeps its long address only.                                                 |
| `GET /manage/events/:id/join`       |              | A public event before joining it; `404` for a private one.                                 |
| `POST /manage/events/:id/join`      |              | Joins a public event, or comes back to it.                                                 |
| `POST /manage/events/:id/leave`     |              | Leaves it: `left: true`, the secret then lifts by hand only. `403 organizer_cannot_leave`. |

## Share links

| Route                                    | Body                                                                         | Answer                                                                                                                        |
| ---------------------------------------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `GET /manage/share-links`                |                                                                              | The links, newest first, with `active`. Never their token.                                                                    |
| `POST /manage/share-links`               | `scope` (`list` or `event`), `listId` or `eventId`, `audience`, `expiresAt`? | `201`, the link with its `token` and `url`, given once. A past `expiresAt` is a `400`. Any of an event's people may share it. |
| `POST /manage/share-links/:id/revoke`    |                                                                              | The link, revoked for good. Revoking twice changes nothing.                                                                   |
| `PUT /manage/share-links/:id/address`    | `address`                                                                    | The link with its easy-to-type `address` and `addressUrl`. See below.                                                         |
| `DELETE /manage/share-links/:id/address` |                                                                              | The link without one: its long address keeps working.                                                                         |
| `POST /manage/device-marker`             |                                                                              | `204`. For the "copy the link" button.                                                                                        |

A link is made for one guest or one group (`audience`, such as « Mamie »), for one list or one
event. Creating a link, and `POST /manage/device-marker`, set the **device marker**: a cookie
(`__Secure-wishalia.owner_device`, HttpOnly, 400 days, on `COOKIE_DOMAIN`) holding the owner's id
signed with `AUTH_SECRET`. The public view recognises the owner by it even without a session, and
then shows no contribution. What the guests get is in [Public view API](public-api.md).

### Easy-to-type addresses

A link, and a public list's open link (`PUT`/`DELETE /manage/lists/:id/address`, also in the REST
API v1), may have an **easy-to-type address**, « /noel-de-lea » on the public host
([Easy-to-type addresses](addresses.md)). The `address` sent is normalised (lowercase, no accents,
hyphens between words); the links carry `address` and `addressUrl`, the lists `openAddress` and
`openAddressUrl`, null without one. `GET /manage/me` gives `publicOrigin`, the host written before it.

- `400 address_invalid`, with `reason`: `too_short` (under 4 characters), `too_long` (over 40),
  `invalid` or `reserved` (a word of the host's pages).
- `409 address_taken`, with up to three free `suggestions`; `409 list_not_public` for a private list.
- `404` for a link that is revoked, expired or someone else's; `429 rate_limited` past 20 tries a
  minute.

A former address leads to the new one for 30 days, and stays the owner's that long.

## Series

A series ([Series](series.md)) is an item of `kind: "series"`; its volumes are items whose
`parentId` is the series, in the same list. Every item carries `parentId` (null for an item of its
own).

| Route                                 | Body                               | Answer                                                                                                                                                            |
| ------------------------------------- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /manage/lists/:id/series`       | `itemIds` (1 to 200), `title`?     | `201`, the series, where the first of them stood. Without `title`, the words their titles share. `404` for an item of another list, `409 is_series` for a series. |
| `POST /manage/items/:id/volumes`      | `itemIds`                          | `{ added }`: items of the series' list put in, after its last volume, in reading order. `409 is_series`, `409 other_list`.                                        |
| `PUT /manage/items/:id/order`         | `itemIds`: every open volume, once | `204`. `409 order_changed` when the series changed meanwhile.                                                                                                     |
| `POST /manage/items/:id/ungroup`      |                                    | `204`: the volumes become items of their own where the series stood, and the series is deleted.                                                                   |
| `PATCH /manage/items/:id` `parentId`  | a series id, or `null`             | Into a series (in its list, last) or out of it (first in the list). An item sent to another list leaves its series.                                               |
| `DELETE /manage/items/:id` (a series) |                                    | `204`: the series and every volume are deleted, what was pledged to them cancelled.                                                                               |

`PUT /manage/lists/:id/order` orders the list's own items: the series, never its volumes.
`PUT /manage/events/:id/items/:itemId` refuses a volume (`409 volume_of_series`): the series comes
whole. History: `grouped` (payload `seriesId`, `title`, `from`) and `ungrouped` (`seriesId`).
