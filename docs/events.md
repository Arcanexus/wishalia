# Events and their lists

An event is a dated occasion: a birthday, Christmas, any other day. It no longer only picks wishes
one by one: a **list can be for an event**, an event can be **made from a list**, and an event can be
**shared by several people**, each bringing their own lists. An event is **private** (joined through
its invitation link) or **public** (anyone signed in may join it and leave it), and its secret lifts
**by itself at midnight**, or by hand.

## A list for an event

A list is for at most one event at a time. Then:

- **every wish of the list is in the event**, those already there and those added later, without
  picking them one by one;
- **the event's day is the list's end date**. The list page shows it under the list's name
  (calendar icon: « Noël en famille · Jusqu'au 25 décembre 2026 », « Terminée le … » once the day
  is past), and so does the card of the list on « Mes listes »;
- a gift made through the list's link counts for that event by default, so that the event's secret
  keeps it;
- a gift made without the event, before the list was for it, stays as it was made, but shows with the
  event's gifts once its secret is lifted ([below](#the-secret-at-midnight-or-by-hand));
- once the event's day is over, the list is **frozen** ([Frozen lists](frozen-lists.md)): it stays with
  its event, for the record. Its wishes (a pool still open, for one) are transferred to
  the list of the next occasion, with what was given ([Moving and copying](move-copy.md)).

In the list's settings (the cog), « Événement de la liste » attaches it to one of the person's
events, takes it out (« Aucun événement »), or **creates a new event for this list** (name, type, date,
delay): the list is then for it at once, and the person organises it. A new list can also be made
with its event in one go, on « Mes listes » or while transferring wishes.

![The list's settings: its event, another one or none, or a new one](images/app-list-event-settings.png)

![A list for an event: its end date under its name](images/app-list-event.png)

From the event's page, « Vos listes pour cet événement » shows the person's lists attached to it,
with the same broken link to take one out, and a choice of their other lists to attach. A wish of an
attached list shows « Avec la liste … » instead of « Retirer »: it leaves with its list, never alone.
Wishes of other lists can still be picked one by one, as before.

Attaching a list, or taking it out, writes `added_to_event` or `removed_from_event` in the history
of each of its wishes (seen by the owner only, `payload.listId` names the list).

## An event shared by several people

The family's Christmas is one event for everyone: Alex's list, Léa's list, Tom's list.

- **The organiser** is the person who made the event. Only they change its name, type, date,
  delay and whether it is public. On the event's page, the « invite » button (a person and a plus) gives an **invitation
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
  the secret is per person: Léa lifting hers shows her who gave her what, never anything of Alex's.
  Once anyone's secret is lifted (by hand or by itself), the date and the delay no longer change
  (`409 secret_already_lifted`). Until then the organiser may move the event, but never so that the
  change itself lifts everyone's secret: not to a day already over, nor to a delay already spent
  (`409 would_lift_secret`). Gifts close for everyone at the end of the event's day, whatever the delay.

![An event shared by three people: its people, the invitation link, the person's lists](images/app-event-shared.png)

## Public or private

In the event's settings, the organiser chooses who may join it (padlock or globe):

- **Private** (the default): only the people who get its invitation link.
- **Public**: like a public list, the event gets an **open link** that the home page's search finds
  (« Événements publics à venir », while its day is to come), and that takes **easy-to-type
  addresses** like a list's (`/fete-des-voisins`, [Addresses](addresses.md)). The open link shows the
  lists of the event to anyone, and « Rejoindre l'événement » sends a person with an account to the
  app (`/evenements/<id>/rejoindre`), where they join it in one click, with one of their lists if
  they want. Turned private again, the open link stops at once (its addresses are kept for when it
  turns public again).

![A public event: its open link and its easy-to-type address](images/app-event-public.png)

![The public home page: the public events to come](images/public-home-events.png)

![A public event's link, with « Rejoindre l'événement »](images/public-event-join.png)
![Joining a public event in the app](images/app-join-public.png)

## Leaving an event

Anyone but its organiser may leave an event, public or private, until its day is over (« Quitter l'événement », the door
icon, once confirmed):

- their lists and the wishes they chose leave with them (history: `removed_from_event`), and the
  share links they made for the event stop;
- **their secret stays kept, and never lifts by itself any more**: they lift it by hand, whenever
  they want, from the event's page, which they still see (and only that). What they were already
  given stays with the event, sealed until then;
- they come back to a public event in one click (and the secret lifts by itself again); to a
  private one, with a new invitation link.

![Leaving an event, once confirmed](images/app-event-leave.png)
![After leaving: only the secret, lifted by hand](images/app-event-left.png)

## The secret: at midnight, or by hand

- **By itself**: for each person still in the event, the secret lifts **the day after the event**, at
  midnight on the evening of its day. The organiser may keep it longer: with a delay of 3 days,
  Christmas on the 25th lifts in the night of the 28th to the 29th. Midnight is that of `TIME_ZONE`
  ([Configuration](configuration.md), `Europe/Paris` in the chart).
- **By hand**: each person may lift theirs before the end of the delay, from the end of the event's
  day (the next morning), never sooner, and who left an event lifts it by hand only.

The delay was 3 days by default up to 1.0.3. An event made before keeps its own, which its organiser
changes in its settings.

The event's page says when. With a delay, the page of a list that is for the event says so too, once
the day is over: « Ce qu'on vous offre reste secret jusqu'au 28 décembre 2026 à minuit. », with
« Voir maintenant », which leads to the event's page to lift it by hand.

![With a delay, the list says until when the secret is kept](images/app-list-secret-kept.png)

Once the secret is lifted, **the list and the event's page show what the guests see**: the same
cards, with their status icons, the bar of a shared gift or a pool, the copies, who gave, and the
gauge of what is complete, in progress or still to give. Under each wish come the amounts and the
words left for the owner, which the guests do not see. Nobody needs the public view to read their own list,
and the list keeps its owner's buttons: received, transfer or copy, search. It is frozen by then: the
rest no longer changes ([Frozen lists](frozen-lists.md)).

What was given may not have arrived yet, and what arrived may never have been marked in the app: every
wish, given in full, in part or not at all, volumes of a series included, has a **« Je l'ai reçu »** button in sight, a gift that opens. The wish then says « Reçu » and takes no more gifts; the
arrow coming back undoes it. A wish given « À chaque occasion » has none: it stays on the list.

Only the gifts whose secret is lifted are shown and counted: a gift for another event, still sealed,
is not. A wish that can be given again at every event is judged on this one only.

A gift made on the list **without the event** (before the list was for it) shows with the others: the
event's secret covers it too, on two conditions, so that nothing is lifted by surprise:

- it was made before the secret was lifted. One made after, on a list from before lists froze, stays
  secret until the list's own secret lifts;
- the list was already for the event at that moment. A list can no longer be put into an event
  already over.

Marking the wish received, or lifting the secret of the list, still works as for a list of no event.

![The list once the secret is lifted: the guests' cards, with the owner's buttons](images/app-list-gifts.png)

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
| `PATCH /manage/events/:id`                | `visibility` (`private` or `public`), …         | The event, with `openUrl` once public; organiser only.                        |
| `PUT /manage/events/:id/address`          | `address`, `replaces`?                          | The event, with `openAddresses`; `409 event_not_public` while private.        |
| `DELETE /manage/events/:id/address`       |                                                 | The event, without the one in `?address=`, or without any.                    |
| `GET /manage/events/:id/join`             |                                                 | A public event before joining (like the invitation's); `404` if private.      |
| `POST /manage/events/:id/join`            |                                                 | Joins a public event, or comes back to it; `404` if private.                  |
| `POST /manage/events/:id/leave`           |                                                 | The event, `left: true`; `403 organizer_cannot_leave` for its organiser.      |
| `GET /manage/events/:id/items`            |                                                 | The person's own items in it, each with `throughList`.                        |
| `DELETE /manage/events/:id/items/:itemId` |                                                 | `409 in_through_list` for an item of an attached list.                        |

An event (`GET /manage/events`, those the person left included) also says the person's `role`
(`organizer` or `member`), `left`, `visibility`, `openUrl`, `openAddress`, `openAddressUrl` and `openAddresses`,
`dateFrozen`, `over` (its day is over), its `people` (`displayName`, `organizer`, `me`; never who left) and the person's own
`lists` for it; `secretLifted`, `canReveal`, `revealAvailableAt` (by hand, from the end of the
event's day) and `autoRevealOn` (the day at whose midnight it lifts by itself, `null` for who left)
are the person's own. The token travels in the body, never in a URL
of the API; the app's page is `/evenements/rejoindre/<token>`, sent with `Referrer-Policy:
no-referrer` and never cached.

[Public view API](public-api.md): on an event link, `GET /public/view` gives `lists` (`id`, `name`,
`ownerName`, `mine`, picture), `event.joinable` for a public event and, for each item, `listId` and
`own`; on a list link, `list.eventId`. `GET /public/home` gives the public `events` to come (`name`,
`kind`, `date`, `organizerName`, `path`).
`POST /public/items/:id/contributions` refuses an item of the viewer's own (`403
owner_cannot_contribute`), even on an event link that shows other lists too.

## Data

- `wish_lists.event_id`: the event the list is for, `null` for none (set to `null` if the event
  goes). `wish_lists.event_since`: since when; migration 0021 reads it from the history of the items.
- `event_members`: the people of an event (`event_id`, `user_id`, `joined_at`) and, for each, when
  they lifted their secret (`revealed_at`). Migration 0018 makes every organiser the first person of
  their event, with the secret they had lifted; `events.revealed_at` is gone.
- `events.invite_token_hash`: the SHA-256 of the current invitation link's token, `null` without
  one.
- `events.visibility` (`private` or `public`, migration 0019) and, for a public event, its open link:
  a share link of scope `event` with its `open_token`, like a public list's.
- `event_members.left_at`: when the person left, `null` while they are in it; their row stays, for
  their secret.

The rules are pure functions of `@wishalia/domain`: `canEditEvent`, `canJoinEvent`,
`canLeaveEvent`, `canMoveEventDate`, `memberRevealState`, `giftEvent` (which event a gift counts
for), `isListEnded`, `isEventOver` and `isListFrozen` (`events.ts`); `revealAvailableAt`, `autoRevealAt`, `autoRevealDay` and
`endOfDay` (`anti-spoil.ts`, midnight in a time zone, across changes of time). The anti-spoil rule
itself (`canSeeContributions`) is unchanged: it receives each person's own secret, which
`isSecretLifted` reads as lifted by hand, or by itself at the end of the delay for the people still in
the event.
