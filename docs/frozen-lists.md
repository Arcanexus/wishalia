# Frozen lists

A list for an event ends on that event's day ([Events](events.md)). From the next midnight
(`TIME_ZONE`), the list is **frozen**: it stays as it was, for the record, and its owner carries on
with what is missing in another list. A list for no event never freezes.

![A frozen list: its wishes, what was given, and the two buttons left](images/app-list-frozen.png)

## What still can be done

| On a frozen list                        |     |                                                                       |
| --------------------------------------- | --- | --------------------------------------------------------------------- |
| See who gave what                       | Yes | Once the secret is lifted: by itself or by hand, as before            |
| Tick a wish received, or undo it        | Yes | Volumes of a series included; not a wish that goes on in another list |
| Transfer or copy wishes to another list | Yes | Any of them, as often as needed ([Moving and copying](move-copy.md))  |
| Archive, restore, delete the list       | Yes | In its settings ([Archiving and deleting](archive-delete.md))         |
| Revoke one of its share links           | Yes | In its settings: it only cuts an access                               |
| Add, edit, reorder, archive a wish      | No  |                                                                       |
| Change a wish's image, or read its link | No  |                                                                       |
| Change its name, picture, theme, secret | No  | Nor whether it is private or public                                   |
| Make a new share link or address        | No  | The links it has still open, to look                                  |
| Take it out of its event                | No  | Nor put another list, or a wish, into an event already over           |

The rule looks at the event's **day**, not at the secret: with a delay that keeps the secret a few
days longer, the list is frozen all the same, and nothing more can be given to it. Otherwise a gift
made late would be kept secret, then shown at once.

A snowflake says it, on the list's page and on its card on « Mes listes ». Frozen lists are not
offered where a wish or a link would be added: quick add, share menu, import, « Partager ».

![The same list on a phone, in dark mode](images/app-list-frozen-dark.png)

![A frozen list's settings: only the danger zone is left](images/app-list-frozen-settings.png)

## Its event

Once its day is over, an event takes no new list and no new wish, its lists stay with it, its date
no longer moves, and nobody leaves it any more. Nobody joins it either: it takes no new share link, no
invitation and no easy-to-type address, and a private one no longer turns public. The links it has
still show it, and can be revoked. Each person still lifts their own secret. Its name
and its type can still be corrected.

![The page of an event that is over](images/app-event-over.png)

## For the guests

Their links still open. The page says that the event is over, and no longer offers to give, whatever
the secret. The wishes that went on in another list are given there.

## API

`GET /manage/lists` gives `frozen` for each list, `GET /manage/events` gives `over` for each event.
Any change refused answers `409 list_frozen` (or `409 event_over` for an event), on the
[management API](api.md) and on the [REST API v1](rest-api.md) alike. A wish that goes on elsewhere
is no longer ticked received: `409 goes_on_elsewhere`. The [public API](public-api.md) refuses a gift
with `409 event_closed`.

Nothing is stored: `isEventOver` and `isListFrozen` (`packages/domain`, `events.ts`) read it from the
event's day, so that no worker has to run at midnight.
