# Public view

The public view (`hosts.public`) is what the family sees when they open a share link: no account,
no sign-in, just the link the owner sent them. It speaks French and says « vous ». It calls the
[Public view API](public-api.md) server side only: the browser never reaches the API.

![A shared list, as Mamie sees it](images/public-list.png)

A shared list shows its picture next to its title, as its owner chose it: an icon in the page's
theme, or their own image ([Pictures of the lists](list-pictures.md)).

## The home page

The public host's own address (`https://<hosts.public>/`) welcomes visitors:

- what the app is for, in two sentences;
- « Vous avez reçu un lien ? »: open it as it is, or paste it in the field and press « Ouvrir la
  liste ». The whole address or the token alone works, from any host (a message may hold the
  address of another install); anything else says « Ce texte ne contient pas de lien de liste. »;
- « Se connecter », to the management app ([Signing in](management-app.md#signing-in)), to manage
  one's lists or find one's gifts on every device; once signed in (the session is shared by the two
  hosts), the page says « Bonjour Mamie ! » and offers « Mes listes » instead. At the top right of
  the bar, an arrow going in signs in too; once signed in, the account menu (the first letter of the
  name) leads to « Mes listes » and « Réglages du compte »;
- « Trouver une liste ou un événement public »: a search by the person's first name, the list's
  name or the event's name, without
  case or accents (« lea » finds « Léa »). Only the lists their owner made **public**
  ([A list's settings](management-app.md#a-lists-settings)) are ever there; a private list stays
  seen only through a link. Each result says whose wishes they are and how many, with « Voir la
  liste », next to the list's picture ([Pictures of the lists](list-pictures.md)). With no search,
  the newest public lists show. Below, « Événements publics à venir » lists the public events not
  yet past, with their organiser and their day, and « Voir l'événement »
  ([Public or private](events.md#public-or-private)); a private event is never there.

![The home page, on a computer](images/public-home.png)

The search works without JavaScript (a plain `GET ?q=` form) and announces its results to screen
readers.

![Searching the public lists, on a phone in dark mode](images/public-home-search-dark.png)

## A public list

A public list opens at its own address, `/s/<token>`, like a share link, and works the same way
(giving, withdrawing, folding for a visitor nobody knows, the owner's own view), with two
differences: it greets « Bienvenue ! » rather than a name, and it never shows who else gives, only
« ? » for each gift other than the person's own, since anyone may be looking.

## A share link

A link looks like `https://<hosts.public>/s/<token>`. The owner makes one per guest or group in the
management app ([Sharing](management-app.md#sharing)), for a list or for an event. The page sends
the token to the API in a header, never in a URL of its own, so that it stays out of the access
logs and of the metrics (they record `/s/[token]`).

The page greets the person the link was made for (« Bonjour Mamie ! »), then shows:

- the list's name and whose wishes they are (and for which day, when the list is for an event), or
  the event's name and day; an event shared by several people shows one part per list, with its
  picture, its name and whose it is, and the viewer's own list says they see nothing of what they
  are given ([Events](events.md#the-events-link));
- on a list link, the open events coming up (« Prochaine occasion : Noël en famille »), and under
  each item the events it is picked for;
- every item with its image, when the owner has one, which opens big with the item's other images
  ([Images](images.md#opening-the-images-big)), or an empty frame in its place, so that the titles
  and the buttons of every card line up; its price (or the pool's target), its notes, a link to the site it comes from
  (opened in a new tab, only an `http(s)` address), and where it stands. An icon next to the price
  says it at a glance, with its words on hover and for a screen reader, and its own shape so that
  colour is never alone: a gift (nobody takes care of it yet), a half disc (partly given), a check
  (already given), a gift that opens (received). A free item has no words: the gift icon says it. Then:
  - a gift: « Réservé par Paul. »;
  - a gift that has a price, shared by several: the same bar as a pool, up to its price, and « 20 €
    réunis sur 49,90 € : il manque 29,90 €, avec Paul. », then « Offert ensemble, par Paul et
    Jeanne. » once the price is reached; a gift without a price, shared: no bar (there is
    nothing to measure against), « 45 € réunis, avec Paul. », and it stays partly given (half disc)
    until the owner marks it received;
  - several copies: one box per copy, filled when reserved, and « 1 sur 4 déjà réservé, par
    Jeanne. »;
  - a pool: a bar split by event (one colour per event, named under the bar when there are
    several), on the scale of the target or of the total when it is passed, with a mark at the
    target and the overshoot hatched past it; and « 130 € réunis sur 320 € : il manque 190 €, avec
    Paul et une personne discrète. », or « objectif atteint, 60 € en excédent » once passed;
  - « Presque complet » from 80 %;
  - a gift for every occasion: how many times it was given;
  - a received item: « Déjà reçu : merci ! ».

Next to where an item stands, the givers' initials, stacked (« ? » for someone discreet). Above the items, where the
event or the list stands: « 2 complets, 1 en cours, 0 à offrir », with a bar in the same colours.
Every drawing repeats what the words say, so nothing is told by colour alone, and the drawings are
SVG attributes, never `style` attributes, which the page's CSP refuses.

![Where an event stands, and a pool past its target](images/public-gauge.png)

The help link and the version end the page, as in the app
([Management app](management-app.md#the-foot-of-the-pages)).

Between guests, a contribution shows its author's name, or « une personne discrète » when they chose
to stay anonymous, never its amount. Items still to give come first, in the owner's order; those
already given or received follow, quieter, with a dashed border.

![An event link on a phone, in dark mode](images/public-event-dark.png)

## A visitor nobody knows

The API recognises the owner by their session or their device marker, but the owner may open their
link on a device that has neither: a borrowed phone, a private window, a new computer. So when
nobody is known on the device (no account, no gift given from it on this link, no answer yet), the
page leaves what others give **out of the page** (states, progress, names, the give buttons) and
asks first: « Vous n'êtes pas Léa ? », with a « Je ne suis pas Léa, voir les cadeaux » button and
« Si vous êtes Léa, ne cliquez pas : la surprise reste entière. » The items keep the owner's order,
so that the order gives nothing away either.

The answer is kept on the device for that link only, in an `HttpOnly` cookie (`wishalia.unfolded`,
path `/s/<token>`, 400 days): the person is asked once per link and device. A guest signed in with
an account, or who already gave from this device, is not asked. It works without JavaScript; with
it, the page stays in place and the focus goes back to the title.

![A visitor nobody knows is asked first](images/public-folded.png)

## Filters

Past three wishes, a guest's page has a row of **chips** above the cards, each an icon and a word,
pressed or not (`aria-pressed`): « À offrir » (a gift: only what still waits for a gift), one per
open occasion of a list link when it leaves some wishes out (a calendar: « Noël en famille »),
« Prix » (the cheapest first, those without a price last; a series by its volumes left) and, once
the person gives something, « Mes cadeaux » (a heart). They add up; a tap again removes one. A line
says how many show (« 4 envies sur 7 »), and screen readers hear it. The chips need JavaScript;
without it, every card shows. The owner's own view and a folded page have none: where the gifts
stand is not theirs to see.

![The filters on a phone: what is still to give, the cheapest first](images/public-filters.png)

## A series

A series of volumes (a manga, a comic, a collection) is one card: its name, « Série », one box per
volume filled once it is given (as for several copies), and its volumes folded under « 5 tomes »,
one line each with its small image, price and « Offrir » button (or who gives it). Each volume is given on its
own, like any gift, or all those left at once with « Offrir les N tomes restants » (see
[Series](series.md#for-the-guests)).

![A series in the guests' view](images/public-series.png)

## Giving

Under every item still open, the same button, at the same place on every card (the left of the
text column): « Acheter / Participer » (« Buy / Chip in »), whatever the item is. It opens a short
form, in the page, that asks only what the gift needs, and sends it with « Valider »:

- for a gift given once, with or without a price, the same two choices: « Je l'achète en entier
  (35 €) » (without a price: « Je l'achète en entier ») or « Je participe avec un montant », then
  the amount, up to what is left of the price, or any amount when it has none. Once someone gave
  part of it, it can only be completed by amounts (« Il manque 29,90 € pour l'offrir en entier. »);
  once someone bought it whole, it takes no share. Any such gift can be shared: the owner has
  nothing to switch on. A gift without a price is never complete by its shares (nobody knows what it
  costs): it stays partly given, and others may still add to it, until the owner marks it received.
  A gift for every occasion is reserved whole each time;
- for a pool, the amount in euros (« 20 » or « 12,50 »), with what is still missing; giving more
  than the target is allowed;
- for several copies, how many, with « − » and « + » around the number (up to what is left, « Il
  en reste 2. »); the card shows how many are wanted as « × 4 » beside the copies' icon, and a gift
  for every occasion has the turning arrows beside « À chaque occasion »;
- the person's first name, when they have no account (it is kept on the device for the next time);
- an optional word for the owner (« À lire après l'occasion, avec le cadeau. »), 500 characters at
  most;
- « Rester discret »: nobody sees their name, not even the owner.

Once the event's day is over, on its link or on the link of a list for it, the page says so and no
longer offers to give ([Frozen lists](frozen-lists.md)). On a list link, when the item is picked for more than one open event, the form asks which one the
gift is for; with one open event it goes to that event without asking. An event link gives to its
event. The page then thanks the person (« Merci, c'est noté ! Léa n'en saura rien avant
l'occasion. ») and shows their gift on the item: « Vous l'avez réservé. », « Vous en réservez 2. »,
« Vous participez pour 12,50 € », with a « Me retirer » button. Someone who chips in to a pool can
chip in again.

![Chipping in to a pool, on a phone](images/public-give.png)

![Several copies: « × 4 », and how many with « − » and « + »](images/public-copies.png)

![Sharing a gift that has a price, on a phone](images/public-share.png)

![The same, in English and in dark mode](images/public-share-dark.png)

![A gift without a price: the same choices, any amount](images/public-share-free.png)

When the gift cannot be taken, the form stays open with what was typed and says why, in words: the
item was reserved in the meantime (« Quelqu'un vient de le réserver. Regardez les autres envies ! »),
fewer copies are left, the amount is missing or more than what is left of the price, others already
share the gift (it is then completed by amounts), the name is missing, or the occasion is past.

### Withdrawing

« Me retirer » takes the gift back, as long as the secret of its event is kept and the item is not
received. A guest with an account withdraws by their session; a guest without one by the withdraw
key the API gave once, kept on their device:

- in an `HttpOnly`, `SameSite=Lax` cookie, `wishalia.gifts`, scoped to the link's path
  (`/s/<token>`), so that the page's JavaScript never reads it and another link never receives it;
- for 400 days, and the 30 latest gifts of that link (a cookie holds about 4 KB);
- the first name goes in `wishalia.guest_name`, also `HttpOnly`.

When the owner archives or deletes an item someone gave to, their link tells them at the top, so
that they do not buy it; see [Archiving and deleting](archive-delete.md#on-the-guests-side).

On another device, or after clearing the cookies, the gift stays given, but that device does not
know it is theirs and cannot withdraw it. With an account, their gifts follow them on every device.

![Their own gifts, in dark mode](images/public-mine-dark.png)

## When the owner opens their own link

The API recognises the owner by their session or by the device marker put on their device when
they made or copied a link (see [Public view API](public-api.md#who-is-looking)). The page then says
so, and shows the items **without anything about who gave what**: no state, no progress, no names,
and no button to give (the API refuses it anyway).
The order gives nothing away either: what is given is not moved down for the owner, since their view
has no funding to sort by.

![The owner on their own link](images/public-owner.png)

## A link that no longer works

An unknown, revoked or expired link gives the same page, with the same words, so that nobody can
tell them apart: « Ce lien ne fonctionne plus. Demandez un nouveau lien à la personne qui vous l'a
envoyé. » A token that cannot be one is answered the same way without asking the API.

![A link that no longer works](images/public-link-gone.png)

## Privacy

- Every page has the same title and link preview (« Wishalia · une liste de souhaits »): a preview
  in a chat never tells the owner, or anyone, what is on the list.
- Nothing is indexed, the home page included: `noindex, nofollow` in the page and in an
  `X-Robots-Tag` header.
- The page of a link is never cached (`Cache-Control: private, no-store`).
- `Referrer-Policy: same-origin`: following an item's link never gives the share link to that site.

## Themes and accessibility

The page follows the list's forced theme when it has one; otherwise the person's choice, with the
Christmas theme in December and for a Christmas event. The display menu at the top right of the
header chooses the mode (as the device, light or dark), the theme and the language, kept on the
device (`wishalia.mode`, `wishalia.theme`, `wishalia.locale`); otherwise the page speaks the
browser's language ([Languages](i18n.md)). Every page passes axe (WCAG 2.2
AA) in light and dark, on a phone and a computer, and works without JavaScript, giving and
withdrawing included.
