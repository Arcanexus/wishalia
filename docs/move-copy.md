# Moving and copying a wish

A wish can go to another list of its owner, in two ways:

- **moved** (« Déplacer »): it leaves its list and takes **everything** along. What was already
  given or reserved, its images, a series' volumes, its events and its history go with it. A pool
  not reached at Christmas, or a gift only partly covered, goes on where it stands on the list of the
  next occasion.
- **copied** (« Dupliquer »): a new wish, with the same name, link, notes, price, kind (with its
  target or its number of copies), images and, for a series, the same volumes. **Nothing given comes
  with it**: a gift counts once, on the wish it was made for. The original stays where it is. A copy
  may stay on the same list.

|                          | Moved                        | Copied                                                             |
| ------------------------ | ---------------------------- | ------------------------------------------------------------------ |
| The original             | Leaves its list              | Stays, unchanged                                                   |
| What was given, reserved | Goes along, still counts     | Not copied: the copy starts with nothing                           |
| Images                   | Go along                     | Copied, each copy has its own files                                |
| A series' volumes        | Go along                     | Copied, each in the same state                                     |
| Events                   | Kept                         | The copy is in none                                                |
| History                  | Kept, with a « moved » entry | The copy starts its own (« created »)                              |
| Where it lands           | First in the new list        | First in the list                                                  |
| Its status               | Kept                         | Open (a received gift copied is wished again); volumes keep theirs |

Both are always possible, with the same words and the same answer, whatever was given: the owner
never learns of a gift this way ([anti-spoil](security.md)).

## In the management app

On a list page, the card's « ⋯ » menu has **« Vers une autre liste »** (the icon of a list with an
arrow), for a wish and for a series. It opens a dialog:

- the lists to choose from, each with its picture; the first other list is chosen, and the list
  itself comes last, « (cette liste) », for a copy;
- **« Déplacer »**, with what it does under it (« L'envie part avec tout… »); it cannot be pressed
  while the list itself is chosen;
- **« Dupliquer »**, with what it does under it (« Une copie avec les mêmes informations et
  images, sans rien d'offert… »);
- « Annuler », and Escape, close it.

Once done, the page says it, « « Vélo » est maintenant dans « Anniversaire ». », with a link to the
other list. The list field of an item's editor still moves it too, the same way.

![The dialog to move or copy a wish, on a phone](images/app-transfer.png)

![The same dialog in dark mode, another list chosen](images/app-transfer-dark.png)

![The page once the wish has moved](images/app-transfer-done.png)

## On the guests' side

The guests of the new list see a moved wish where it stands: a pool's gauge and amount, the copies
already reserved. The gifts that came along keep their **giver's name off** that list: the giver
chose to give to the guests of the list they gave on, who may not be the same people. Their own
gifts stay named for themselves.

A guest who gave on the old list is told at the top of their link, in « Des envies ont quitté la
liste »: « « Vélo » est passée sur une autre liste, avec votre participation : elle compte toujours.
Vous pouvez aussi la reprendre. » « Reprendre ma participation » takes it back from there, with the
same rules as « Me retirer ».

![A guest told that a wish moved with their gift](images/public-moved.png)

![The moved pool on the new list: where it stands, nobody named](images/public-moved-list.png)

A copy is a new wish: its guests see it with nothing given, and may give it.

## The secret

A gift keeps the secret of the **list it was made on** (the list of the link it came through),
wherever its wish goes: moving a wish to a list whose secret is already lifted never shows the owner
what was given before. A gift made for an event keeps its event's secret, as before.

## API

- Move: `PATCH /manage/items/:id` with `{ "listId": "…" }` (a series takes its volumes, a volume
  leaves its series). Writes « moved ».
- Copy: `POST /manage/items/:id/copy` with `{ "listId": "…" }`, the same list or another one of the
  owner, answers `201` with the copy. Writes « created » (`copyOf`) on each copy and « copied » on
  the original. Also `/v1/items/:id/copy` with a token ([REST API](rest-api.md)).

The image files are copied inside the bucket or the volume (S3 CopyObject, or a copy on the disk),
before the copy is written: an image whose file cannot be copied is left out of the copy, not the
copy itself.
