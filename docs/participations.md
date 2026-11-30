# My participations

« Mes listes », the home page of the management app, also shows **« Mes participations »**: the
lists of relatives where the person gave or chipped in, signed in, with what they gave on each.

![My participations](images/app-participations.png)

## What it shows

One card per share link the person gave through, the most recent first:

- the list's picture and name, or, for an event's link, the event's name and a « people » badge;
- « Pour Léa » (« For Léa »): whose wishes these are, every owner once for an event;
- under a line, each wish they gave to, with what they gave: the amount (their pledges on one wish
  added up, « 50 € ») or the copies they reserved (« Réservé », « 2 réservés »);
- on the right, an arrow out of the box: the card opens the list on the guests' site, where the
  person can give more, or take a gift back. A padlock instead says that the link no longer opens
  (its owner revoked it, or it expired): the gifts stay listed, without the way back.

Shown: the person's **active** gifts, made **signed in**, on wishes the guests still see. A gift
taken back, a wish archived or deleted, an archived list drop out of it.

A gift made without an account (a first name only) cannot be told apart from anybody else's: it never
shows here. Signing in on the guests' site before giving (same account, the session is shared by the
two hosts) is what makes it show.

![My participations, on a phone in dark mode](images/app-participations-dark.png)

## The way back to a list

The guests' site opens a list through its share link, whose token only its hash is kept of: the app
cannot rebuild it. The card leads instead to `https://<public host>/s/p.<link id>`, a
**participation key**. The public API opens it like the link itself only when:

- the request carries a session (the person is signed in),
- that person has an active gift made through that link,
- and the link still opens (not revoked, not expired, its list or event still public for an open link).

Anything else answers the same `404 link_not_found` as an unknown link. The link's id is no secret:
it opens nothing to someone who did not give through it, nor to the list's owner. Once the person
has taken back every gift made through it, the key closes too.

## Anti-spoil

The anti-spoil rule ([Security](security.md)) protects the owner of a list. « Mes participations »
shows the person **their own gifts only**, never anybody else's, and never anything of their own
lists (`participationsOf` of `@wishalia/domain` drops them, whatever the database gives). Its route,
`GET /manage/participations` ([Management API](api.md#my-participations)), is the one route of
`/manage` that names contributions, for that reason. Nothing changes for the owner: Léa never learns
here who gave her what.
