# Easy-to-type addresses

A share link is long and random (`https://wish.example.com/s/seMAnjFlgD6_iRanedLTsHKvmjcVQe8vfhnxt0upPZk`):
safe, but nobody can read it out on the phone or copy it from a Christmas card. Each link can also
get **easy-to-type addresses**, chosen by the owner: `https://wish.example.com/noel-de-lea`. They
open exactly what the link opens, for the same guest or group, and stop with it.

**A list has up to five**, on top of the long address of each link: all on the same link, or spread
over its links as its owner likes (its share links and, once public, its open link). An event has its
own five for each person who shares it.

![A share link with three easy-to-type addresses, and the field open to add another](images/app-share-address.png)

## Choosing one

- **On the « Partager » page**, each active link has a chain button, « Choisir une adresse facile à
  taper ». It opens a field filled with a suggestion: the name of the list or event, then the
  owner's first name (« Noël » by Léa → `noel-lea`). The address is shown as the family will type it
  while it is written. Each address then shows on the link, with a button to copy it and a pencil to
  change or remove it, and « Ajouter une autre adresse » adds one. Once the list has its five, the
  page says so instead of the button. The form that makes a link offers the field too, optional.
- **In a list's settings**, under « Nom et partage », for each active share link of the list: the
  same buttons, without leaving the list.
- **In a public list's settings**, under « Adresse de la liste publique », for its open link: the first
  one is what the home page's search gives. They only work while the list is public; they come back
  with the list when it turns public again (the first ones, if the share links took some of the five
  meanwhile).

Whatever is typed is made into an address: lowercase, accents and spaces sorted out
(« Noël de Léa ! » → `noel-de-lea`), letters, digits and single hyphens, **4 to 40 characters**.
The words the host uses or may use for its own pages (`healthz`, `preferences`, `aide`, `api`,
`connexion`, `listes`…) are refused: an address never hides a page. When an address is taken, the
page offers free ones next to it (`noel-lea-2`, `noel-lea-3`…), a click takes one.

![A public list's settings: its easy-to-type address, being changed](images/app-list-address.png)

## What the guests see

The address opens the link's page directly, without a redirect, so the guest keeps what they typed.
The home page's « Ouvrir mon lien » also takes it, whole (`wish.example.com/noel-de-lea`) or alone
(`noel-de-lea`). What a guest gives through the address is kept on their device at that address, as
for the long link ([Public view](public-view.md#withdrawing)).

The long link keeps working: the addresses are other ways in, never a replacement. A link that gets a
new long address (« Lien perdu ? ») keeps its easy-to-type ones.

## Changing it, removing it

- **Changing** an address puts the new one in its place, and leaves the others alone. For **30 days**, the old one takes the guests to the new
  one, so that a card printed last week still works; then it is free again, for anyone.
- **Removing it** (« Retirer l'adresse ») stops it at once, and leads nowhere; the long link and the
  other addresses keep working. The address
  stays the owner's for 30 days: they can take it back, nobody else can.
- **Revoking the link**, deleting its list, or turning a public list private stops its addresses
  with it. Nobody else can take them for 30 days either.
- An owner can move an address from one of their links to another at once: type it on the other link.

## Security

An easy-to-type address is meant to be read and typed, so it is **easier to guess** than the
random token. The page says so to the owner, plainly, next to the field: « quelqu'un qui la tape
voit la liste, comme avec le lien. N'y mettez rien de secret ». The rest of the rules stays the same:
the anti-spoil rule, the folded gifts for a visitor nobody knows, the owner's device marker.

What keeps the addresses from being probed:

- **At least 4 characters**, and the suggestion adds the owner's first name.
- **Ten misses a minute per client address.** An address that opens nothing (unknown, revoked,
  expired) counts as a miss; past ten, every address answers `429` to that client for the rest of
  the minute, even one that exists. A family member who mistypes is never bothered; a script trying
  first names is.
- **The same 404** for an unknown address, a revoked link and an expired one, as for the tokens.
- **Twenty tries a minute per owner** to choose one, so that the « taken » answer cannot be used to
  list the addresses either.
- The address travels from the public frontend to the API in its own header (`X-Share-Address`),
  never in a URL of the API; the metrics only know the route (`/s/[token]`), never an address.
- Only the token's hash is kept, as before; the address is kept in clear, since it is public by
  design. A database leak gives the addresses, as it would give the open links of public lists.

## For developers

- Rules: pure functions of `packages/domain/src/addresses.ts` (`normalizeAddress`, `addressProblem`,
  `suggestAddress`, `addressAlternatives`, `claimAddress`, `hasAddressRoom`, `MAX_LIST_ADDRESSES`, `RESERVED_ADDRESSES`, `ADDRESS_HOLD_DAYS`).
  A new page of the public host must have its first path segment in `RESERVED_ADDRESSES`.
- Table `share_addresses` (migrations `0017` and `0024`): `address` (primary key), `owner_id`, `share_link_id`,
  `created_at`, `released_at` (null while current), `replaced_by` (the address that took its place,
  where its guests go). The limit is counted with the list or event locked, so that two additions at
  once never both take the last room; a check keeps the address form in the database too ([Data model](data-model.md)).
- API: `PUT`/`DELETE /manage/share-links/:id/address`, `PUT`/`DELETE /manage/lists/:id/address`
  (also in the [REST API v1](rest-api.md)); `PUT` takes `replaces`: the address whose place it
  takes, or null to add one (left out, the first one's); `DELETE` takes `?address=`, all of them
  without it. Past five, `409 too_many_addresses`. The links carry `addresses` (`address` and `url`
  each), and the first as `address` and `addressUrl`; the lists and events `openAddresses`,
  `openAddress` and `openAddressUrl` ([Management API](api.md#share-links)). `/public/*` takes
  `X-Share-Address` instead of `X-Share-Token`; a former address answers `404 link_moved` with the
  new `address` ([Public view API](public-api.md)).
- Public frontend: `src/hooks.ts` reroutes `/<address>` and `/<address>/suivi` to `/s/[token]`,
  which takes a token or an address; `/s/<address>` redirects to `/<address>`, where the cookies of
  the link live.
