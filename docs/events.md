# Events and their lists

An event is a dated occasion: a birthday, Christmas, any other day. It no longer only picks wishes
one by one: a **list can be for an event**, an event can be **made from a list**, and an event can be
**shared by several people**, each bringing their own lists.

## A list for an event

A list is for at most one event at a time. Then:

- **every wish of the list is in the event**, those already there and those added later, without
  picking them one by one;
- **the event's day is the list's end date**. The list page shows it under the list's name
  (calendar icon: « Noël en famille · Jusqu'au 25 décembre 2026 », « Terminée le … » once the day
  is past), and so does the card of the list on « Mes listes »;
- a gift made through the list's link counts for that event by default, so that the event's secret
  keeps it. Once the owner lifted the secret of that event, a new gift counts for no event (the
  list's own secret then keeps it, as for a list of no event);
- the list itself stays: once the event is over, it can be attached to the next one, and a wish
  that was not given in full (a pool still open) simply goes on, for the next event.

In the list's settings (the cog), « Événement de la liste » attaches it to one of the person's
events, takes it out (broken link icon), or **creates a new event for this list** (name, type, date,
delay): the list is then for it at once, and the person organises it.

![The list's settings: its event, unlink, attach another or create one](images/app-list-event-settings.png)

![A list for an event: its end date under its name](images/app-list-event.png)

From the event's page, « Vos listes pour cet événement » shows the person's lists attached to it,
with the same broken link to take one out, and a choice of their other lists to attach. A wish of an
attached list shows « Avec la liste … » instead of « Retirer »: it leaves with its list, never alone.
Wishes of other lists can still be picked one by one, as before.

Attaching a list, or taking it out, writes `added_to_event` or `removed_from_event` in the history
of each of its wishes (seen by the owner only, `payload.listId` names the list).

## An event shared by several people

The family's Christmas is one event for everyone: Alex's list, Léa's list, Tom's list.

- **The organiser** is the person who made the event. Only they change its name, type, date and
  delay. On the event's page, the « invite » button (a person and a plus) gives an **invitation
  link**, shown once: only its hash is kept, like a share link. A new link replaces the former one;
  the cross next to it stops it. Those who already joined stay.
- **Someone who opens the link**, signed in (or once signed in: the sign-in page brings them back),
  sees the event, its day and who organises it, and joins it, bringing one of their lists if they
  want. They may attach other lists, or pick wishes, later.

  ![Joining an event from its invitation link](images/app-join-event.png)

- **Everyone sees the people of the event** (their names, the organiser's tag) on its page, and
  « Événements » shows a shared event with the people icon and how many they are. Each person only
  ever sees **their own** lists and wishes on the event's page, in the app.
- **Each person keeps their own secret.** The event's date and delay are the same for everyone, but
  lifting the secret is per person: Léa lifting hers shows her who gave her what, never anything
  of Alex's, and Alex's stays kept until he lifts it himself. Once anyone lifted their secret, the
  date and the delay no longer change (`409 secret_already_lifted`). Gifts close, person by person,
  when that person lifts their secret.

![An event shared by three people: its people, the invitation link, the person's lists](images/app-event-shared.png)

## The event's link

Any of the event's people may make a share link for it (« Partager cet événement »). It shows
**everyone's lists**, one part per list with its picture, its name and whose it is (« Noël de Léa
de Léa »), in the order the people joined, each list in its owner's order:

- a guest sees the whole family's wishes, and gives to whoever they want;
- one of the event's people opening it is a guest of the others: they see where the others' wishes
  stand and may give to them, while **their own list** shows « Votre liste : vous ne voyez rien de ce
  qu'on vous offre » and none of their gifts' state (the anti-spoil rule, item by item: the owner of
  each item is recognised by the same rule, `resolveViewer`, and never sees its contributions before
  lifting their own secret);
- the page is « your own link » only when every list shown is the person's.

![The family's event link: one part per list](images/public-event-shared.png)

![Léa on the family's link: her own list shows nothing of what she is given](images/public-event-own-dark.png)

## API

[Management API](api.md#events) and the [REST API v1](rest-api.md) (the same routes under `/v1`):

| Route                                     | Body                                            | Answer                                                                        |
| ----------------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------- |
| `POST /manage/events`                     | the event's fields, `listId`?                   | `201`, the event; with `listId` (a list of the person), that list is for it.  |
| `PATCH /manage/lists/:id`                 | `eventId` (an event of the person's, or `null`) | The list, with `event` (`id`, `name`, `kind`, `date`) and `endDate`.          |
| `POST /manage/events/:id/invitation`      |                                                 | `201`, `{ token }`, once; organiser only (`403 organizer_only`).              |
| `DELETE /manage/events/:id/invitation`    |                                                 | `204`; organiser only.                                                        |
| `POST /manage/events/invitation`          | `token`                                         | What it is for: `id`, `name`, `kind`, `date`, `organizer`, `joined`.          |
| `POST /manage/events/join`                | `token`                                         | The event; joining twice changes nothing. `404 invitation_not_found` if gone. |
| `GET /manage/events/:id/items`            |                                                 | The person's own items in it, each with `throughList`.                        |
| `DELETE /manage/events/:id/items/:itemId` |                                                 | `409 in_through_list` for an item of an attached list.                        |

An event (`GET /manage/events`) also says the person's `role` (`organizer` or `member`),
`dateFrozen`, its `people` (`displayName`, `organizer`, `me`) and the person's own `lists` for it;
`secretLifted` and `canReveal` are the person's own. The token travels in the body, never in a URL
of the API; the app's page is `/evenements/rejoindre/<token>`, sent with `Referrer-Policy:
no-referrer` and never cached.

[Public view API](public-api.md): on an event link, `GET /public/view` gives `lists` (`id`, `name`,
`ownerName`, `mine`, picture) and, for each item, `listId` and `own`; on a list link, `list.eventId`.
`POST /public/items/:id/contributions` refuses an item of the viewer's own (`403
owner_cannot_contribute`), even on an event link that shows other lists too.

## Data

- `wish_lists.event_id`: the event the list is for, `null` for none (set to `null` if the event
  goes).
- `event_members`: the people of an event (`event_id`, `user_id`, `joined_at`) and, for each, when
  they lifted their secret (`revealed_at`). Migration 0018 makes every organiser the first person of
  their event, with the secret they had lifted; `events.revealed_at` is gone.
- `events.invite_token_hash`: the SHA-256 of the current invitation link's token, `null` without
  one.

The rules are pure functions of `@wishalia/domain` (`events.ts`): `canEditEvent`,
`canMoveEventDate`, `memberRevealState`, `giftEvent` (which event a gift counts for) and
`isListEnded`. The anti-spoil rule itself (`canSeeContributions`) is unchanged: it now receives each
person's own secret.
