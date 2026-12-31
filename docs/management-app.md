# Management app

The management app (`hosts.app`) is where the owner of the lists works: signing in, their lists,
the quick add, their events and the links they share. It speaks French and says « vous ». It calls the [Management API](api.md) server side
only: the browser never reaches the API.

![The lists and the quick add](images/app-lists.png)

Each list shows its picture next to its name, here and on its page: one of sixteen icons in the
theme's colours, or an image the owner sent. The picture next to a list's title opens « Image de la
liste », to change it ([Pictures of the lists](list-pictures.md)).

## Signing in

`/connexion` offers three ways in, all without a password:

- **A passkey**: « Se connecter avec une clé d'accès », and the passkeys of the device are also
  offered in the e-mail field's suggestions. The phone or computer asks for the fingerprint, the face
  or its code; nobody types an address. The button shows only where the browser can use passkeys.
- **A link by e-mail** (magic link): the person types their address and receives a link that signs
  them in, valid a few minutes. It needs `MAIL_FROM` and `SMTP_URL` (see
  [Configuration](configuration.md)).
- **Single sign-on**, when `OIDC_ISSUER` is set: a « Se connecter avec … » button, named by
  `auth.oidc.name`. See [Authentication](authentication.md).

An address without an account is told so in plain words. An owner invites a relative from the settings
([Inviting a relative](authentication.md#inviting-a-relative)).

A page opened without a session leads to `/connexion`, then back to that page once signed in (only
a path of the app: never another site). « Se déconnecter », in the account menu at the top right of
the bar, ends the session on the API.

![Signing in](images/app-sign-in.png)

## The header

The bar keeps the logo and the three places of the app on the left (« Mes listes », « Événements »,
« Partager »; under the bar on a phone), and three round icons at the top right:

- **the help** (a question mark): « Le guide d'utilisation », which opens the
  [user guide](user-guide.md) in a new tab, then « Sur cette page », the guide's sections about the
  page in hand (on a list: adding a wish or a series, putting them in order, sharing, the surprise),
  each opening at its heading. Beside a few settings (who sees a list, when the secret lifts, the kind
  of a wish), a small « ? » opens a sentence of help and a link to its section; without JavaScript,
  the sentence shows under the setting;
- **the display** (half a disc, a sun or a moon, after the mode in use): a small menu with the mode
  (« Comme l'appareil », « Clair », « Sombre »), the theme (« Automatique », « Neutre », « Noël »),
  the language and the **text size** (« Taille du texte »: three « A », normal, large, larger; kept
  on the device in `wishalia.text`, never with the account, see [Branding](branding.md#themes)). The choice in use is ticked and pressed for a screen reader. Each choice is a
  plain form to `/preferences`, kept with the account and on the device;
- **the account** (the first letter of the person's name): their name and address, « Réglages du
  compte », « Inviter un proche » for an owner, and « Se déconnecter ».

The menus open with a click, a tap or Entrée, and close with Échap (back on the icon), a click
elsewhere or the focus going away; they also open without JavaScript. Every icon says its words in a
tip, on hover and keyboard focus, and to a screen reader. The guests' pages have the same display
menu, and the public home page an icon to sign in (an arrow going in), or the account menu once
signed in ([Public view](public-view.md)).

![The help menu: the guide and the topics of the page](images/app-help.png)

![The display menu: mode, theme, language and text size](images/app-display-menu.png)

## The foot of the pages

Every page of the app, the sign-in page included, ends with two things, on both frontends:

- **« Aide : le guide d'utilisation »**, with a question mark, opens the [user guide](user-guide.md)
  of the wiki in a new tab, in the page's language ([Guide d'utilisation](guide-utilisateur.md) in
  French). A server can lead it to its own help page with `config.helpUrl` (`HELP_URL`, see
  [Configuration](configuration.md)).
- **« Version 1.1.0 »**: the version that runs, to give when reporting a problem. It is the release
  of the image (`APP_VERSION`, set from the tag), or the version the app was built from for an
  image of a branch or a development run.

![The foot of a page: the help link and the version](images/app-footer.png)

## Saved as you go

No setting has a « Enregistrer » button: the name, the theme or the mode of the account, a list's
settings, an item being edited, an event's settings, the name of a passkey, a list's icon, the image
chosen for an item and its framing are saved as they change. A typed field waits for a short pause
(0.8 s), a choice (a radio, a box, a list) goes at once, and leaving a field or pressing Entrée sends
what is left. A line under the form says « Enregistrement… », then « Enregistré » with a tick, to a
screen reader too.

Nothing typed is lost: when the server refuses a change (an empty name, a wrong price), the field is
marked, the line says what to fix in plain words, and what was typed stays; when the network is
lost, the line says so with « Réessayer ». One save goes at a time, and what changes meanwhile goes
right after it; the page reloading after a save never overwrites a field being typed in. A change to
the theme, the mode or the language reloads the page, which the server draws. Without JavaScript,
each form keeps an « Enregistrer » button.

Deliberate actions keep their button: adding an item, creating a list, a link, a token or a passkey,
lifting a secret, archiving and deleting.

## Saved in the background

The changes made on a list show at once and are saved behind, so the app never makes anyone wait
and every page stays free to use: deleting a wish (once confirmed), « Reçu », « Archiver », putting
it back on the list, reordering, moving a volume. They go to the server **one at a time, in the
order they were made**, so two changes never overtake each other, and several moves in a row send
only the latest order. Moving to another page does not stop them.

When the network is lost or the server does not answer (a restart, a timeout), the changes wait and
go again by themselves: after 1 second, then 2, 4… up to every 30 seconds, and at once when the
network comes back or the tab is shown again. They are kept on the device (the browser's storage,
only ids, a status, an order and a title), so closing the tab or reloading loses none of them: they
go at the next visit. The tabs of one browser share them, and only one sends at a time. Signed out
meanwhile, they wait for the next sign-in.

The header says where they stand, by an icon left of the display menu, with its words on hover and
to a screen reader: nothing once all is saved; a cloud with an arrow while changes go; a crossed-out
cloud while they wait, which tries again at once when tapped. When the server refuses a change (the
wish was deleted on another device), a message at the bottom of the page says which one, and the
list shows what is saved. Without JavaScript, each button posts its form as before.

![Changes waiting for the server: the crossed-out cloud and its words](images/app-sync-waiting.png)

![A change the server refused, on a phone in dark mode](images/app-sync-refused.png)

## Lists and the quick add

The home page greets the person, then offers the **quick add**: one field for a link or a few words.
The item shows at once and the field empties for the next one; the worker completes the title and the
price from the link later ([Completing items from their link](enrichment.md)), and the page shows
each step by itself, with no reload ([Live updates](live-updates.md)). From the home page the item goes into the first list (« Mes
envies », created by the very first add), from a list page into that list.

When the link is already in one of the person's open items, the app says so and offers to undo the
add, rather than asking before it.

Installed on a phone, the app is also in the system's **share menu**: « Partager », then
« Wishalia », opens « Ajouter une envie » (`/ajouter`) with the shared link and its title in the
field, a choice of list, and one « Ajouter à ma liste » button. The page never adds on its own: the
person sees what will be added and confirms with one tap. On iPhone, a Shortcut does the same. See
[Install the app](install-app.md).

Where the browser reads barcodes (`BarcodeDetector`, on Android and in Chrome) and has a camera, a
**barcode** icon sits beside the field: « Scanner un code-barres » opens the camera in a dialog,
with a frame to aim at. A book's EAN-13 (an ISBN, 978 or 979) shows « ISBN 978-2-07-061275-8 » and
« Ajouter », which adds the Open Library page of the book (`https://openlibrary.org/isbn/<isbn>`),
completed like any link; another product's code is said back, with « Écrire à la place ». The image
never leaves the device; the camera stops as the dialog closes. Elsewhere, the icon does not show.

![An add whose link is already in the list](images/app-quick-add.png)

Wishes kept on another service come in with « Importer une liste » (`/importer`, linked under the
lists): a Wishlistr list from its address, a CSV or JSON file (an export, a spreadsheet), or a text
pasted with one wish per line. The page shows what it found, every wish ticked, and the person
unticks what they leave out, then picks a list (a new one, named after the source's list, or one of
theirs) and confirms. The list page then says how many came in. See [Importing a list](import.md).

A list page starts with one row: the way back on the left, and on the right its icons, « Aperçu » (an
eye), « Partager », « Réglages de la liste » (a cog) and « ⋯ » for the rest, transferring wishes and
reading every link again. Its picture, its name and its end date come under it, then the quick add, so that the
first wish shows without scrolling on a phone.

A list page shows its items, newest first. Every card has the same grid: a square for its image,
its name with what kind of gift it is, its price and the site of its link, then its icons, always
in the same order and lined up from one card to the next. An item without an image keeps its
square, an empty frame, so that nothing moves; while its link is read, the square breathes. Two
icons stay in sight, each with its words in a tip, and the others wait in a menu:

- a **gift that opens**, « Je l'ai reçu »: the item is received (none on a gift « À chaque
  occasion », never received). On a list for no event whose secret lifts wish by wish, a dialog asks
  first, since the owner then sees who gave it. It asks for every such item, given or not, and says
  the same words: asking only for the given ones would tell which they are;
- a **pencil**, « Modifier »: the item opens in place, under its card;
- **three small rings**, « Plus d'actions »: a menu with « Recharger » for an item with a link (its
  link is read again, a new price, a better photo; what the person typed or sent stays, see
  [Reading a link again](enrichment.md#reading-a-link-again)), « Archiver », and « Supprimer », in
  the danger colour, with « Annuler » for a few seconds after
  ([Archiving and deleting](archive-delete.md)). « Recharger les liens », in the list's own « ⋯ », reads the whole
  list again.

Past three wishes, a **search** field (a magnifier) sits beside the list's title: it keeps the cards
whose name, notes or volume names hold every word typed, without accents or case mattering, and says
how many it found (« 2 envies sur 9 »). The cross empties it.

A long list is drawn 60 items at a time: the next ones come as the page scrolls near them, or with
« Voir … envies de plus ». The search still looks through all of them. Without JavaScript, that
button shows the whole list (`?tout`).

![The question before a secret lifts, on a phone](images/app-reveal-confirm.png)

Over the image's corner, a small pencil leads to the item's images (a « + » on an empty frame), as
the count of images sits over the other corner. Received and archived items wait under « Reçues et
archivées », with an open gift or a box, where the arrow coming back puts them back in the list. Every
change lands in the item's history. See [Archiving and deleting](archive-delete.md).

![The items of a list, each in the same grid](images/app-list-items.png)

The open items can be put in any order, the one relatives see them in. « Réorganiser » (crossing
arrows, beside the title; `?ordre`, so it works without JavaScript too) turns the cards into short
rows, a small square and the name, each with a handle and two arrows, and nothing else to tap;
« Terminé » brings the cards back, the keyboard on the first card. Each row has a handle to
drag with a mouse or a finger, as many places up or down as wanted in one go (the cards make room
as it passes, and the page scrolls along near its edges), and two arrows, « Monter » and
« Descendre », that move the item one place in a single tap or from the keyboard (they also work
without JavaScript). The new place shows
at once and a screen reader hears it (« « Lampe » est maintenant en position 2 sur 5. »); the
keyboard stays on the moved item. Moves follow one another without waiting for the server (see
« Saved in the background »): only the latest order is sent, and the page shows its own order until
it is saved, so an answer never brings an item back to where it was a moment ago. An order a moment
behind is merged, not refused: a wish deleted, received or archived meanwhile is left out, and one
added meanwhile (on this device or another) stays at the top, where a new wish lands.

![Dragging an item to a new place, on a phone](images/app-reorder.png)

### The preview

The eye button at the top of the list (« Aperçu » in its tip), shows the list as the owner's relatives see it through a share
link: the same cards, drawings and words, the list's theme, what is still to give first. The gifts
on it are **made up** for the preview (« Camille (exemple) », « Hugo (exemple) », someone anonymous),
and the page says so: they are built from the items alone, and the page never asks the API for a
history or a contribution, so the preview can give nothing away. The relatives' buttons to give are
left out; the page says they have one under each item.

![The preview of a list, on a phone in dark mode](images/app-preview-dark.png)

### A list's settings

« Réglages de la liste », the cog at the top of the list, opens a page of its own,
`/listes/<id>/reglages` (the former `?reglages` leads there). What changes is saved as it changes. It reads from top to bottom,
the most used first and the dangerous last:

1. **« Nom et partage »**, at the top, everything that makes the list and how it reaches the family:
   - its **name**;
   - **who can see it**: « Privée » (the default), seen only by the people you send a share link
     to, or « Publique », found from the [home page](public-view.md#the-home-page) by your name or
     the list's, where anyone may take part. A public list gets its own address, shown under
     « Adresse de la liste publique » to copy, with its short ones, `wish.example.com/livres-de-lea`
     ([Easy-to-type addresses](addresses.md)); turning it private again cuts both at once, and
     leaves the share links as they are. On a public list, guests never see who else gives;
   - its **share links** (« Liens de partage »): each active link, with whom it is for (a person
     icon), its end date if it has one, and its easy-to-type addresses, to copy, add, change or
     remove right there (five for the list, all its links together). « Créer un lien de partage » opens the « Partager » page with the list
     already chosen.
2. Its **picture**, « Changer l'image » ([Pictures of the lists](list-pictures.md)).
3. **« Affichage et secret »**:
   - its **theme**: « Celui de chacun » (everyone sees their own), « Neutre » or « Noël », forced on
     everyone who opens the list, in the app and through its share links; the light or dark mode
     stays each person's own. A new theme reloads the page, since the server draws it;
   - **the gifts made without an event**: when their secret lifts, « Quand je marque l'envie
     reçue » (each item's secret lifts once it is received, the default) or « Quand je le décide »
     (the whole list at once). The choice is frozen once the secret is lifted. If the list is for an
     event, lifting that event's secret shows those made before too ([Events](events.md)).
4. **« Événement de la liste »**: the event it is for, chosen among those to come that the
   person organises or joined, or « Aucun événement » to take it out, saved at once; or « Créer un événement pour cette liste » (name,
   type, date, delay), which the list is then for at once. Every wish of the list is in its event,
   and the event's day is the list's end date, shown under its name with a calendar icon
   ([Events](events.md)).
5. **« Zone de danger »**, at the bottom, framed in red with a warning sign: what cuts the family's
   access or never comes back, each spelled out and asked first.
   - in « Quand je le décide » mode, « Lever le secret de la liste », behind a box to tick: final;
   - « Couper un lien de partage »: each active link folds open on « Révoquer le lien pour … »,
     which says the person can no longer open it, and that it is final;
   - « Archiver la liste »: the box archives the list, which leaves the lists, and its share links
     show nothing any more; the app goes back to the lists and says so, and the list waits under
     « Listes archivées » on the home page, to restore or delete it;
   - « Supprimer la liste »: the bin deletes the list and its items for good, after a dialog
     ([Archiving and deleting](archive-delete.md)).

Once the list's event is over, the list is frozen and only the danger zone is left
([Frozen lists](frozen-lists.md)).

![A list's settings, on a phone: name and sharing at the top](images/app-list-settings.png)

![The danger zone, at the bottom of a list's settings](images/app-list-danger.png)

### Editing an item

The pencil, « Modifier », opens the item in place, under its card (its link, `?modifier=<id>`,
does it without JavaScript), and the cross folds it back. Every field is saved as it changes: its name, what kind of gift it is, its price,
its list, its link and notes for the family. The kind is a choice of four, each with a line that
says what it means:

- **Un cadeau**: one person reserves it; « À chaque occasion » makes it a gift that can be given
  again at every event (it is then never marked received);
- **Plusieurs exemplaires**: how many are wanted, from 1 to 1,000; each guest reserves one or more;
- **Une cagnotte**: a target in euros, optional; each guest chips in what they want, past the target
  if they like;
- **Une série**: the wish becomes the first volume of a new series, one card with its volumes inside,
  each given on its own (see [Series](series.md)).

![Editing a wish, on a phone: the four kinds](images/app-edit-item.png)

Only the fields of the kind chosen show, by CSS, so the form works the same without JavaScript.
Amounts are typed as the person writes them (« 24 », « 12,50 »). A link is cleaned like in the quick
add, and anything that is not an `http(s)` address is refused. When something is wrong, the field
keeps what was typed and the line under the form says what to fix. Choosing another list transfers the
item there, and the page says so. The API writes the history: `updated`, `price_changed`, `transferred`.

The card's « ⋯ » menu also has **« Transférer ou dupliquer »**, and the same icon at the top of the
list sends several wishes at once: to a list there is or to a new one, with everything given to them
(a pool goes on where it stands), or copied with nothing given. The original of a transferred wish is
kept at the bottom of the list, under « Transférées », and no longer changes. See
[Moving and copying wishes](move-copy.md).

![Editing an item into a pool, on a phone](images/app-edit-item.png)

## My participations

Under the person's lists, « Mes participations » shows the lists of relatives where they gave or
chipped in while signed in, with what they gave on each, and a way back to each list on the guests'
site. See [My participations](participations.md).

## Images

The small pencil over an item's image (a « + » on an empty frame) opens its page. It shows the image
the family sees, lets the owner frame it in a square (drag, tap, arrow keys or a slider), choose
another of the images found on the page of the link, or add their own, up to 10 MB: a file of the
device, an image pasted (Ctrl+V, the clipboard button, or dragged onto the page) or the address of an
image, fetched by the server. A progress bar shows the image on its way, then being saved. The
framing, the image chosen and the image added are saved at once. A click on an item's thumbnail opens its images
big, in the page, to go from one to the next and close with the cross, Échap or a click outside. See
[Images](images.md) for the details.

![The image page of an item, on a phone](images/app-item-image.png)

## Events

« Événements » (`/evenements`) lists the events the person organises or joined, upcoming first,
then past ones, the most recent first. A past event whose secret can be lifted says so; a shared
event shows the people icon and how many they are, and the person's lists for it. An event has a
name, a type (birthday, Christmas, other), a date and a delay before its secret lifts by itself (none
by default: the day after the event). A Christmas event is shown in the Christmas theme, unless the person chose another
one. A list can be for an event, an event can be made from a list and shared by several people:
see [Events](events.md).

![The events](images/app-events.png)

An event's page shows:

- **Its people**: their names, « vous », and who organises it. The organiser's « invite » button
  gives an invitation link to send, shown once, with a button to copy it and one to stop it
  ([Events](events.md#an-event-shared-by-several-people)).
- **The secret**: when it lifts by itself (the day after the event, or midnight on the last day of the delay, a clock), and from
  when it can be lifted by hand (the end of the event day). From then on, a « Lever le secret »
  button, behind a checkbox that confirms the choice, which is final. On a shared event, each person
  lifts their own.
- **Who may join**, in the organiser's settings: private (padlock) or public (globe). A public event
  shows its open link and its easy-to-type address ([Events](events.md#public-or-private)).
- **« Quitter l'événement »** (the door), for anyone but the organiser, behind a checkbox. Who left
  only sees the secret on the page, with « Rejoindre de nouveau » for a public event; on
  « Événements », the event shows « Quitté », and a public one a globe.
- **The person's lists for it**, each with a broken link to take it out, and a choice of their other
  lists to attach. Every wish of an attached list is in the event.
- **The event's items**: those of the attached lists (« Avec la liste … ») and those picked one by
  one, which can be removed, and below them the open items of the other lists, to add in one tap. An
  item stays in its list: the event only selects it.
- **Its settings**, for the organiser, folded away and saved as they change. Once anyone lifted
  their secret, or once its day is over, the date and the delay no longer change.

Once its day is over, its lists are frozen: nothing can be attached, added or taken out any more, and
the page no longer offers to share it or to invite anyone ([Frozen lists](frozen-lists.md)).

![A Christmas event: its secret, its items, and the items to add](images/app-event-christmas.png)

Once the secret is lifted, the items show on the guests' own cards: status icon, bar of a shared gift
or a pool, copies, and the gauge of the whole event. Each one adds the amount of each contribution,
or the reservation, under the name the guest gave (« Quelqu'un (anonyme) » when they chose to stay
anonymous), with the word they left for the owner, if any. Before, the API gives nothing of it: the
page cannot show what the owner must not see.

The page of a list that is for the event shows the same cards, with what its owner can still do on a
frozen list: received, and on to another list ([Frozen lists](frozen-lists.md), [Events](events.md#the-secret-at-midnight-or-by-hand)). While the
secret is kept past the event's day, the list says until when, with a link to lift it. For a list
without an event, the same cards come once its secret is lifted in « Quand je le décide » mode, with every button of the
owner (a wish's image moves into its « ⋯ » menu); in the
other mode, what was given shows under each item marked received.

![Who gave what, once the secret is lifted](images/app-event-lifted-dark.png)

## Sharing

« Partager » (`/partage`) makes one link per guest or per group, « Mamie », « Les cousins », for a
list or an event. A list page (the share button, three linked dots, at its top) and an event page lead there with that one already chosen. A link may
end on a chosen day; without one, it works until it is revoked.

The link's address is shown **once**, right after it is made, with « Envoyer… » (a paper plane,
where the device can share: the phone's share menu, texts, messages, e-mail), « Copier le lien »
(the copy icon) and « Montrer le QR code » (a square of squares). The QR code is drawn on the server
(a single SVG path, black on white in every theme) with the name of the link under it; « Imprimer »
prints it alone on the page, « Télécharger » saves it as an SVG image. Like the address, it is shown
only then: only its hash is kept, so it can never be shown again. Making a link
also marks the device as the owner's (`__Secure-wishalia.owner_device`), so that the public view
recognises them and spoils nothing, even without a session.

![A new link, ready to copy](images/app-share.png)

The active links list who each one is for, what it shares and until when. Each one can get an
**easy-to-type address** (two rings of a chain, « Choisir une adresse facile à taper »):
`wish.example.com/noel-de-lea`, suggested from the list's name and your first name, shown as it will
be typed, with a plain warning that such an address is easier to guess. Once chosen it stays on the
link's card, with buttons to copy it and to change or remove it, so it can be sent again at any time,
unlike the long address. « Ajouter une autre adresse » adds one, up to five for the list. The form of a new link has the field too, optional, and the QR code is then
the easy-to-type address's. See [Easy-to-type addresses](addresses.md).

![A share link in dark mode: its easy-to-type addresses, and the field to add one](images/app-share-address-dark.png)

**« Lien perdu ? »** (an arrow turning), on an active link, gives it a new long address, shown at the
top of the page like a new link's, once. The link stays the same: for the same people, until the same
day, with its easy-to-type address and the gifts made through it. The former address stops working, and
a guest without an account can no longer withdraw a gift made through it: the page says both before.

![A lost link: what a new one changes](images/app-share-renew.png)

A link to an event or a list whose day is over still shows it, and can only be revoked.

« Révoquer » asks once more, then the guest's link answers like an unknown one, for good, and its
easy-to-type address with it. Revoked and expired links wait folded at the bottom.

## Settings

« Réglages » (`/reglages`) holds what follows the person on every device, stored with their
account (`PATCH /manage/me`), saved as they change; « Réglages du compte », in the account menu,
leads there:

- the first name or nickname their family sees;
- the **theme**: `Automatique` (Christmas in December and for Christmas lists, neutral otherwise),
  `Neutre` or `Noël`;
- **light or dark**: as the device, light or dark. The header's display menu changes the same
  settings;
- the **language** (« Langue », « Language »): `Automatique` (the browser's), `Français` or
  `English` ([Languages](i18n.md)). A new language reloads the page.

The device keeps a copy in its cookies (`wishalia.theme`, `wishalia.mode`, `wishalia.locale`), so
that the sign-in page looks the same before the person signs in again. The sign-in page also has a
button for the other language.

**« Inviter un proche »**, for an owner of the server only, sends a relative the email that makes their
account ([Inviting a relative](authentication.md#inviting-a-relative)).

The **passkeys** (« Clés d'accès ») are listed with their name, the day they were added and whether
the phone or computer's password manager syncs them on all its devices. « Ajouter une clé d'accès »
creates one on this device, under the name typed or one guessed from the device (« iPhone »,
« Mac »...); each can be renamed (the pencil, saved as typed) or deleted (the bin). Adding a passkey needs a sign-in of less than a day: an
older session is asked to sign in again, and comes back to the settings. A device that already holds
a passkey of the account is told so. Passkeys need JavaScript; without it, or in a browser without
them, the page says so and the link by e-mail remains.

« L'application sur votre téléphone » shows how to install the app on the device in hand (Android,
iPhone and iPad, computer; every set of steps without JavaScript), an « Installer Wishalia » button
where the browser offers one, and the address an iPhone Shortcut opens, with « Copier l'adresse ».
See [Install the app](install-app.md).

When the REST API v1 is on (`hosts.api`), the page also manages the **API tokens**: a name, a
lifetime of 1 to 365 days (90 by default) and an optional read-only mode. A new token is shown once,
with « Copier le jeton »; the list shows each one's first characters, its end and when it was last
used, and « Révoquer » (the bin) ends it for good. See [REST API v1](rest-api.md).

« Assistants (Claude, ChatGPT…) », on when the server has its [MCP](mcp.md) address, gives that address
to copy and lists the applications connected, each with its site, since when, « lecture seule » and when
it was last used; the broken link disconnects one at once. An assistant that connects opens
« Connecter Claude ? »: the site that asks, what it will be able to do and what it never will, « Lecture
seule », « Autoriser » and « Refuser ».

![The page that asks before an assistant connects, in dark mode](images/app-authorize-dark.png)

![The settings](images/app-settings.png)

## Themes and accessibility

- The header's display menu chooses the device's mode, light or dark, the theme and the text size
  (up to 125 %, every layout reflowing, WCAG 1.4.4). The choice is
  kept with the account and on the device (`wishalia.mode`, `wishalia.theme` cookies), and applied
  by the server, so the page never
  flashes in the wrong colours. A theme forced by a list (`theme` of the list) colours its page, in each
  person's mode. See [Branding](branding.md).
- Every page passes axe (WCAG 2.2 AA) in light and dark, on a phone and a computer: contrast of
  4.5:1 or more, 48 px touch targets, visible focus, a « Aller au contenu » skip link, labels on
  every field and spoken feedback after each action.
- Forms work without JavaScript; with it, they answer without reloading the page.

![A Christmas list on a phone, in dark mode](images/app-list-christmas-dark.png)

The guests' screens are in [Public view](public-view.md).
