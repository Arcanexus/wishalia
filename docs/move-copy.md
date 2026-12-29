# Moving and copying wishes

Wishes can go to another list of their owner, one at a time or several together, in two ways:

- **transferred** (« Transférer »): they **go on in the other list**, with everything: what was
  already given or reserved, their images, a series' volumes and their history. A pool not reached at
  Christmas, or a gift only partly covered, goes on where it stands on the list of the next occasion.
  The original stays on its list, **frozen**, for the record;
- **copied** (« Dupliquer »): new wishes, with the same name, link, notes, price, kind (with its
  target or its number of copies), images and, for a series, the same volumes. **Nothing given comes
  with them**: a gift counts once, on the wish it was made for. The originals stay as they are. A
  copy may stay on the same list.

The other list is one there is, or **a new one** made on the way, with its event if it is for one:
an event there is, or a new one too.

|                          | Transferred                                            | Copied                                        |
| ------------------------ | ------------------------------------------------------ | --------------------------------------------- |
| The original             | Stays, frozen, for the record                          | Stays, unchanged                              |
| What was given, reserved | Goes along, still counts, once                         | Not copied: the copy starts with nothing      |
| Images                   | Copied, each has its own files                         | Copied, each copy has its own files           |
| A series' volumes        | Those still to be received; all if every one was       | Copied, each in the same state                |
| Events picked            | Those to come follow it; those over stay               | In none, but that of its new list             |
| History                  | Kept there, and shown with the wish that goes on       | The copy starts its own (« created »)         |
| Where it lands           | First in the new list                                  | First in the list                             |
| Its status               | Open, and it can be edited: its price may have changed | Open (a received gift copied is wished again) |

**Any wish** can be transferred, those received or given in full too; only an archived one is
restored first.

Both are always possible, with the same words and the same answer, whatever was given: the owner
never learns of a gift still secret this way ([anti-spoil](security.md)).

## The one that stays, the one that goes on

The original says where it goes on (« Continue dans « Anniversaire » »), the other one where it comes
from (« Suite de « Noël 2026 » »), each with a link. What was already given shows on both to the
owner, as soon as its secret is lifted.

- **The original no longer changes**, on any list. On a [frozen list](frozen-lists.md), it stays in
  its place, among the others. On a list that still changes, it leaves the wishes, the count, the
  preview and the guests' view, and is kept at the bottom, under « Transférées ». It can only be
  transferred again, or deleted (and archived, by the API).
- **The one that goes on is a wish like any other**: its name, price, link, images and the rest can
  be changed there, without touching the original.

A wish can be transferred **as often as needed**. Transferred again, from its first list or from the
one it went to, it is the wish that already goes on that goes further, and each list on the way keeps
its frozen original: only one is wished for, and its gifts count once. To have it on several lists at
once, copy it.

Deleting the wish that goes on, or its list, deletes it as any other: the original then lives again
on its own list.

## In the management app

On a list page, the card's « ⋯ » menu has **« Transférer ou dupliquer »** (the icon of a list with an
arrow), for a wish and for a series; on a frozen list, and on a wish received, it is a button of
its own. The
same icon at the top of the page sends several wishes at once. They open the same page:

- **the wishes**, to tick, « Tout sélectionner » included. Those still missing something come first,
  and « Cocher les 3 qui manquent » ticks just them; then those « Complète » or « Reçu », then those
  that already went on elsewhere. While the secret is kept, « Complète » is never said;
- **the list**: the others first, then this one, « (cette liste) », for a copy, and « Une nouvelle
  liste », with its name and its event: none, one to come, or a new one (name, type, date, delay);
- **« Transférer »** and **« Dupliquer »**, each with what it does under it.

![Several wishes of a frozen list, to transfer or copy](images/app-transfer.png)

![To a new list, made with its event](images/app-transfer-new-list.png)

Then the list's page says where they went, with a link to the other list. The list field of an item's
editor transfers it too, the same way. The page works without JavaScript.

![The frozen list once its wishes were transferred](images/app-transfer-done.png)

![The list where they go on](images/app-list-continued.png)

![A list that still changes: the wish transferred is kept at the bottom, for the record](images/app-list-transferred.png)

A list can be made with its event on « Mes listes » too, under « Nouvelle liste »:

![« Nouvelle liste » on the home page, with its event](images/app-home-frozen.png)

![The same page on a phone, in dark mode](images/app-transfer-dark.png)

## On the guests' side

The guests of the new list see a transferred wish where it stands: a pool's gauge and amount, the
copies already reserved. The gifts that came along keep their **giver's name off** that list: the
giver chose to give to the guests of the list they gave on, who may not be the same people. Their own
gifts stay named for themselves.

A guest who gave on a list that still changes is told at the top of their link, in « Des envies ont
quitté la liste »: « « Vélo » est passée sur une autre liste, avec votre participation : elle compte
toujours. Vous pouvez aussi la reprendre. » « Reprendre ma participation » takes it back from there,
with the same rules as « Me retirer ». On a frozen list the wish is still there, with their gift.

![A guest told that a wish moved with their gift](images/public-moved.png)

![The moved pool on the new list: where it stands, nobody named](images/public-moved-list.png)

A copy is a new wish: its guests see it with nothing given, and may give it.

## The secret

A gift keeps the secret of the **list it was made on** (the list of the link it came through),
wherever its wish goes: moving a wish to a list whose secret is already lifted never shows the owner
what was given before. A gift made for an event keeps its event's secret, as before.

## API

- Transfer or copy, one or several, all or none: `POST /manage/items/transfer` with `itemIds` (1 to
  200), `how` (`move` or `copy`), and `listId` or `newList` (`name`, and `eventId` or `event`).
  Answers `201` with `listId` and the `items` there. Refused with `409`: `list_frozen` or `event_over`
  (the target), `not_open` (an archived wish, `itemId`),
  `nothing_to_transfer` (a series whose volumes all went on elsewhere, `itemId`), `changed_meanwhile`.
  Also `/v1/items/transfer` with a token ([REST API](rest-api.md)).
- One wish is transferred with `PATCH /manage/items/:id` and `{ "listId": "…" }` too, which answers the
  wish that goes on, with **its new id**; it is copied with `POST /manage/items/:id/copy` and
  `{ "listId": "…" }`.
- A change to a wish that goes on elsewhere is refused with `409 goes_on_elsewhere`; a gift to it, on
  the public API, with `409 item_closed`.
- `GET /manage/lists/:id/items` gives each item its `origin` (`itemId`, `listId`, `listName`, `how`:
  `copy` or `continues`) and its `continuedIn` (`itemId`, `listId`, `listName`), or `null`.
- The history says « transferred » on the original, « created » (`copyOf`) on each copy and « copied »
  on its original. The history of a wish that goes on also holds the entries
  of the wishes it comes from, each with `from` (`itemId`, `listId`).

The image files are copied inside the bucket or the volume (S3 CopyObject, or a copy on the disk),
before the copy is written: an image whose file cannot be copied is left out of the copy, not the
copy itself.
