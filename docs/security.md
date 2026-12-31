# Security

Security is the first of the three priorities of the project, before ease of use and performance.

## The anti-spoil rule

The owner of a list never sees the contributions to their items: no amount, no name, no
percentage, no history, until they lift the secret after the event. The rule is enforced **on the
server**, by a single function of `@wishalia/domain` that every API calls, and covered by tests.

| Viewer | Recognised by                                                                 | Sees the contributions                                                                                                                                                                                                                                                                                                                                                                 |
| ------ | ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Owner  | their session, or the device marker set when they create or copy a share link | only once the secret is lifted: by itself at midnight (`TIME_ZONE`) at the end of the event day, or of the reveal delay if it has one, while they are in the event, or by their hand from the end of the event day (who left an event lifts it by hand only); without an event, as the list says: once they mark the item received (default), or once they lift the secret of the list |
| Guest  | a valid share link (not revoked, not expired)                                 | yes, before and after the event                                                                                                                                                                                                                                                                                                                                                        |

Without a valid link, the public view shows nothing at all: every `/public` route but a ping
answers `404`. The device marker is an HMAC of the owner's id with `AUTH_SECRET`, so nobody can
forge the marker of someone else; changing `AUTH_SECRET` drops every marker and every session.
Owner detection wins: an owner opening their own share link is still the owner. The owner may still
open their link on a device that knows nothing of them (a borrowed phone, a private window): for a
visitor without an account, nothing given on this device and no answer yet, the public view leaves
the funding **out of the page** until they say « Je ne suis pas Léa » (see
[Public view](public-view.md#a-visitor-nobody-knows)). The functions are
`resolveViewer`, `canSeeContributions` and `canSeeHistoryEntry`; the history visibilities are in
[Data model](data-model.md).
A gift made without an event keeps the secret of the list it was made on, wherever its wish is
moved: moving a wish to a list whose secret is lifted shows nothing more
([Moving and copying](move-copy.md)). The secret of the event that list is for lifts it too, if the gift
was made, and the list put into the event, before that secret was lifted ([Events](events.md)). While
one gift is still secret on a wish whose event is lifted, the owner's look at their own link hides the
funding of all their wishes: one hidden among others would give it away. Moving and copying are always allowed, with the same answer,
whatever was given.
« Mes participations » shows a person only their own gifts, and never one on their own lists
(`participationsOf`, [My participations](participations.md)); its way back to a list (a participation
key, the link's id) opens only for a session with an active gift through that link.
It also closes the indirect leaks: page titles and link previews never reflect the state of a list,
the owner gets no notification of a contribution, and no Prometheus metric describes contributions
(see [Monitoring](monitoring.md)).

## Separation of the two apps

|                   | Public view                | Management app           |
| ----------------- | -------------------------- | ------------------------ |
| Host              | `<product>.<domain>`       | `app.<product>.<domain>` |
| API routes        | `/public/*`                | `/manage/*`              |
| Contribution data | after the anti-spoil check | never (\*)               |

(\*) But the person's own gifts on the lists of others, « Mes participations »
(`GET /manage/participations`): never one on their own lists, never anybody else's
([My participations](participations.md)).

The [REST API v1](rest-api.md), when on, has its own host (`hosts.api`), or `/api` on the management app's
(`apiV1.onAppHost`): the ingress only forwards `/v1` and what MCP needs there, and the API refuses any
other route. It authenticates by personal access token only, never by the session's cookie, even on the
management app's host, and has the rights of the management app: no contribution data.

The [MCP server](mcp.md) shares that address (`/mcp`, `/oauth/*` and its discovery page) and those
rights, less what can't be undone: an assistant neither deletes nor lifts a secret, since the pages of
shops it reads could carry orders for it. It takes the same tokens, or an access the person allows on
a page of the management app: PKCE, an exact return address, the site that asks shown on the page, an
hour of life renewed by a single-use token, all stored hashed, and one tap to end it. Registering is
open, as assistants need, limited per address, and gives no access by itself.

The API is internal: only the two frontends reach it, server side, and a NetworkPolicy enforces it.
The frontends, the only pods on the Internet side, hold no secret: the chart gives `existingSecret`
to the API and the worker only ([Configuration](configuration.md#in-the-secret)).

## Defences in place

- Content Security Policy: `default-src 'none'` on the API; a nonce-based policy written by
  SvelteKit on the frontends, with `frame-ancestors 'none'`.
- Compressed pages never help guess a secret from their size (the BREACH attack): a page is sent
  uncompressed when another site opened it with words of its own in the address (`Sec-Fetch-Site`
  and a query). A share link opened from a webmail has no query, and stays compressed.
- `Referrer-Policy: same-origin` on the two frontends (`no-referrer` on the API), so that a share link
  token never leaks to another site. Not `no-referrer` on the frontends: browsers would then send
  `Origin: null` with a plain form, which the CSRF check refuses.
- `X-Content-Type-Options`, `X-Frame-Options`, `Cross-Origin-Opener-Policy`, a `Permissions-Policy`
  that turns off the microphone, location and payment, and the camera everywhere but in the
  management app's own pages (`camera=(self)`), for the barcode scan of the quick add: the browser
  asks the person first, the image never leaves the device (the browser's `BarcodeDetector` reads
  it), and only the number read is used. The guests' frontend keeps the camera off.
- Easy-to-type addresses of share links ([Easy-to-type addresses](addresses.md)) can be guessed,
  by design, and the owner is told so: at least 4 characters, reserved words for the host's pages,
  ten misses a minute per client address before every address answers `429`, the same `404` as an
  unknown token, and a released address held 30 days for its owner, so that nobody takes over the
  guests of an address printed on a card.
- Cookies: the session shared between the two hosts is `__Secure-` (a `__Host-` cookie cannot be
  shared), `__Host-` is kept for host-only cookies such as CSRF.
- Sign-in: no password anywhere; OIDC, passkeys and single-use magic links (stored hashed), on
  invitation only. Origin and CSRF checks always on, rate limit on `/auth/*`. See
  [Authentication](authentication.md).
- Invitations to have an account: made by the owners only, a few a minute, their link sent to the
  invited mailbox and never shown to the inviter, stored hashed, used once, ended after 14 days. They
  open no account that exists already, and opening their page changes nothing.
- A way back (`retour`, after signing in or a display choice) is a path of the same site only, read
  as a browser reads it (`safeReturnPath`).
- Reading a page or an image (the worker, the API) has one time limit for the whole read and a size
  limit, and the page is searched in a time that grows no faster than its size: a slow or odd site
  never holds the others up ([Enrichment](enrichment.md#safety)).
- Ownership: every `/manage` route checks the owner and answers 404 for anything else, so that ids
  cannot be probed. Stored links are cleaned and limited to `http(s)`. Errors never carry details.
- Personal access tokens: only their SHA-256 hash is stored, they always expire (a year at most),
  can be read-only, revoked, and are rate limited per token.
- Share links: only the SHA-256 hash of a token is stored, so a database leak opens no private list.
  The token travels in a header (`X-Share-Token`) between the public view and the API, never in an
  API URL. The withdraw key of a contribution is stored the same way.
- Public lists: a list is private unless its owner makes it public, and the home page's search only
  ever reads the public ones. A public list's open link is the only token kept in clear, since its
  address is public by design; it opens nothing once the list is private or archived. Through it,
  nobody else's name is shown, and gifts are limited to 5 a minute per address. The search gives
  names and counts only, never anything about a gift, and pages stay `noindex`.
- Images: the worker fetches a page's images through the same SSRF guard as the page, and the API
  uses that guard (shared in `@wishalia/storage`) for an image address the owner gives, 20 a minute
  per owner, the address never kept; every
  image (the page's or the owner's) is read from its bytes: JPEG, PNG, WebP, GIF, AVIF or HEIC only,
  never SVG, 10 MB and 50 megapixels at most. Browsers only get signed imgproxy paths, served on
  the frontends' own host (`img-src 'self'`); imgproxy reads only the image files (the volume, read-only, or the bucket), is reachable only from
  the two frontends, and drops EXIF data. See [Images](images.md).
- Installed app: the share menu only fills the « Ajouter une envie » page (a `GET`), it never adds a
  wish by itself, so no other site can add one by sending someone to `/ajouter`; the add is a form
  post behind SvelteKit's CSRF check. The service worker caches only the app's code and static
  files, never a page, an API answer or an image, and leaves every other request to the network.
  The manifest is public and holds only the app's name. See [Install the app](install-app.md).
- Imports: a file or a pasted text is 1 MB and 500 wishes at most, parsed as data only (CSV,
  JSON, lines), never run or rendered: text is kept as text, links go through the same cleaning,
  amounts are integers in cents. A Wishlistr list is read from `https://www.wishlistr.com/<name>/`
  only, an address the API builds itself (never the one typed), without following redirects, with a
  time and size limit and 10 reads a minute per person. No password of another service is ever asked
  for. See [Importing a list](import.md).
- History: `item_events` is append-only, enforced by a database trigger.
- Metrics: `/metrics` listens on a port of its own that the ingress never routes, and only the
  `metrics.allowFrom` peers may scrape the API and the worker. Labels carry route patterns, never a
  URL, so no id or share link token ends up in Prometheus.
- Containers: non-root user 10001, read-only root filesystem, no Linux capability, seccomp
  `RuntimeDefault`, no service account token, no npm in the runtime image, and Alpine's security
  fixes taken at every build (`apk upgrade`), before the Node.js image itself is rebuilt.
- Supply chain: install scripts are allowed for esbuild only; Dependabot, CodeQL, `pnpm audit` and
  a Trivy scan of the images run in CI. Each release carries its [SBOMs](#sbom).

## SBOM

From version 1.0.2 on, every [release](https://github.com/Arcanexus/wishalia/releases) carries
its software bills of materials (SBOM), the inventories of what it is made of, in SPDX JSON, written by
[Syft](https://github.com/anchore/syft):

| File                                              | What it lists                                                                                                           |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `wishalia-<app>-<version>-linux-<arch>.spdx.json` | A published image (`api`, `worker`, `web-app`, `web-public`; `amd64`, `arm64`): Alpine packages, Node.js, npm packages. |
| `wishalia-<version>-sources.spdx.json`            | Every npm package of `pnpm-lock.yaml`, development tools included.                                                      |

The build bundles some packages into the frontends (Svelte, SvelteKit, the fonts): an image no longer
shows them, only the sources' file does. The other images the chart can deploy (PostgreSQL, Garage,
imgproxy, nginx) are not in these files.

To look for known vulnerabilities in a version you run, with [Grype](https://github.com/anchore/grype):

```sh
gh release download vX.Y.Z --repo Arcanexus/wishalia --pattern '*.spdx.json'
grype sbom:wishalia-api-X.Y.Z-linux-amd64.spdx.json
```

## Reporting a vulnerability

See [SECURITY.md](../SECURITY.md).
