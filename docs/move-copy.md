# Moving and copying wishes

Wishes can go to another list of their owner, one at a time or several together, in two ways:

- **transferred** (« Transférer »): they go with **everything**. What was already given or reserved,
  their images, a series' volumes and their history go along. A pool not reached at Christmas, or a
  gift only partly covered, goes on where it stands on the list of the next occasion.
- **copied** (« Dupliquer »): new wishes, with the same name, link, notes, price, kind (with its
  target or its number of copies), images and, for a series, the same volumes. **Nothing given comes
  with them**: a gift counts once, on the wish it was made for. The originals stay where they are. A
  copy may stay on the same list.

The other list is one there is, or **a new one** made on the way, with its event if it is for one:
an event there is, or a new one too.

|                          | Transferred                  | From a frozen list                               | Copied                                        |
| ------------------------ | ---------------------------- | ------------------------------------------------ | --------------------------------------------- |
| The original             | Leaves its list              | Stays there as it was, for the record            | Stays, unchanged                              |
| What was given, reserved | Goes along, still counts     | Goes along, still counts, once                   | Not copied: the copy starts with nothing      |
| Images                   | Go along                     | Copied, each has its own files                   | Copied, each copy has its own files           |
| A series' volumes        | Go along                     | Only those still to be received                  | Copied, each in the same state                |
| Events picked            | Kept                         | In none, but that of its new list                | In none, but that of its new list             |
| History                  | Kept, with a « moved » entry | Kept there, and shown with the wish that goes on | The copy starts its own (« created »)         |
| Where it lands           | First in the new list        | First in the new list                            | First in the list                             |
| Its status               | Kept                         | Open: only an open wish is transferred           | Open (a received gift copied is wished again) |

Both are always possible, with the same words and the same answer, whatever was given: the owner
never learns of a gift still secret this way ([anti-spoil](security.md)).

## From a frozen list

Once a list's event is over, the list is frozen ([Frozen lists](frozen-lists.md)): its wishes stay on
it, and those that were not given in full **go on** in another list. The frozen list says where
(« Continue dans « Anniversaire » »), the other one says where the wish comes from (« Suite de
« Noël 2026 » »), each with a link, and what was already given shows on both to the owner, as soon as
its secret is lifted.

A wish can be transferred **as often as needed**. Transferred again, from the frozen list or from the
one it went to, it is the wish that already goes on that goes further: there is only ever one, and
its gifts count once. To have it on several lists at once, copy it.

Deleting the list where a wish goes on deletes that wish as any other; the frozen list keeps its own,
which can be ticked received or transferred again.

## In the management app

On a list page, the card's « ⋯ » menu has **« Transférer ou dupliquer »** (the icon of a list with an
arrow), for a wish and for a series; on a frozen list, it is a button of its own on each wish. The
same icon at the top of the page sends several wishes at once. They open the same page:

- **the wishes**, to tick, « Tout sélectionner » included. From a frozen list whose secret is lifted,
  those already given in full are left out, and the page says so; while the secret is kept, all the
  open ones are there;
- **the list**: the others first, then this one, « (cette liste) », for a copy, and « Une nouvelle
  liste », with its name and its event: none, one to come, or a new one (name, type, date, delay);
- **« Transférer »** and **« Dupliquer »**, each with what it does under it.

![Several wishes of a frozen list, to transfer or copy](images/app-transfer.png)

![To a new list, made with its event](images/app-transfer-new-list.png)

Then the list's page says where they went, with a link to the other list. The list field of an item's
editor still moves it too, the same way. The page works without JavaScript.

![The frozen list once its wishes were transferred](images/app-transfer-done.png)

![The list where they go on](images/app-list-continued.png)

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
  (the target), `not_open` (from a frozen list, a wish received or archived, `itemId`),
  `nothing_to_transfer` (a series with no volume left to receive, `itemId`), `changed_meanwhile`.
  Also `/v1/items/transfer` with a token ([REST API](rest-api.md)).
- One wish still moves with `PATCH /manage/items/:id` and `{ "listId": "…" }`, and is copied with
  `POST /manage/items/:id/copy` and `{ "listId": "…" }`.
- `GET /manage/lists/:id/items` gives each item its `origin` (`itemId`, `listId`, `listName`, `how`:
  `copy` or `continues`) and its `continuedIn` (`itemId`, `listId`, `listName`), or `null`.
- The history says « moved »; « created » (`copyOf`) on each copy and « copied » on the original;
  « transferred » on a frozen list's wish. The history of a wish that goes on also holds the entries
  of the wishes it comes from, each with `from` (`itemId`, `listId`).

The image files are copied inside the bucket or the volume (S3 CopyObject, or a copy on the disk),
before the copy is written: an image whose file cannot be copied is left out of the copy, not the
copy itself.
