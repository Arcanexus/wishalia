<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/logo-dark.svg">
    <img src="docs/images/logo.svg" alt="Wishalia logo" width="120">
  </picture>
</p>

<h1 align="center">Wishalia</h1>

<p align="center">
  <strong>Self-hosted wishlists for a family: events, shared gifts, and a strict anti-spoil rule.</strong>
</p>

<p align="center">
  <a href="https://arcanexus.github.io/wishalia/"><strong>Website</strong></a> ·
  <a href="https://github.com/Arcanexus/wishalia/wiki"><strong>Documentation</strong></a> ·
  <a href="https://github.com/Arcanexus/wishalia/wiki/User-guide"><strong>User guide</strong></a> ·
  <a href="https://github.com/Arcanexus/wishalia/releases"><strong>Releases</strong></a>
</p>

<p align="center">
  <a href="https://github.com/Arcanexus/wishalia/releases"><img src="https://img.shields.io/github/v/release/Arcanexus/wishalia?include_prereleases&sort=semver&label=version" alt="Latest version"></a>
  <a href="https://github.com/Arcanexus/wishalia/actions/workflows/docker-publish.yml"><img src="https://github.com/Arcanexus/wishalia/actions/workflows/docker-publish.yml/badge.svg?branch=main" alt="Build"></a>
  <a href="https://github.com/Arcanexus/wishalia/actions/workflows/tests.yml"><img src="https://github.com/Arcanexus/wishalia/actions/workflows/tests.yml/badge.svg?branch=main" alt="Tests"></a>
  <a href="https://github.com/Arcanexus/wishalia/actions/workflows/tests.yml"><img src="https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/Arcanexus/wishalia/main/.github/badges/coverage.json" alt="Coverage"></a>
  <a href="https://github.com/Arcanexus/wishalia/actions/workflows/codeql.yml"><img src="https://github.com/Arcanexus/wishalia/actions/workflows/codeql.yml/badge.svg?branch=main" alt="CodeQL"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/Arcanexus/wishalia" alt="License"></a>
</p>

---

Wishalia lets a family keep several wishlists, pick items for recurring events (birthdays,
Christmas), and chip in together for the same gift. Its core promise: **the owner of a list never
sees who gave what**, until the secret lifts after the event: by itself at midnight once the delay is over, or by hand. The rule is enforced on the
server, not hidden in the page.

> **Status:** latest release, [v1.1.0](https://github.com/Arcanexus/wishalia/releases/tag/v1.1.0): once an event is over, its lists are frozen for the record and what is missing goes on in another list, an owner invites a relative from the app, a lost share link gets a new one, and a list has up to five easy-to-type addresses, on the first stable version (1.0.0). The four components build, test, ship as images and deploy with the Helm
> chart. The data model, the business rules (funding, anti-spoil), the sign-in (OIDC, passkeys,
> magic links), the management API, the public view API (share links, contributions) and the REST
> API v1 (personal access tokens, OpenAPI) are in place and tested. The management app has its
> screens (signing in, inviting a relative by email, passkeys, lists with their icon or image, quick add, editing, reordering, series of volumes
> (one card for a manga or book series, each volume given on its own), archiving and deleting lists
> and items, transferring one or several wishes to another list, or a new one, with what was given and a frozen original kept for the record, or copying them, lists frozen for the record once their event is over, a list's preview, events (a list for an event ends on its day, an event made from a list,
> one event shared by the whole family through an invitation link, or public for anyone to join and leave, each person keeping their own secret; once it lifts, the day after, the owner's list shows the guests' view, with who gave what, and keeps its buttons), sharing, settings (a list's, on their own page, with its name and sharing at the top, a danger zone at the bottom), all saved as they change, with icons and
> header menus, a help menu, a text size, a « ⋯ » menu on the cards, a reorder mode, a search, a
> barcode scan, a QR code for each link and up to five easy-to-type addresses such as `wish.example.com/noel-lea` for each list), and the family sees a shared list or event in the public view, where
> they reserve a gift, share any gift by giving part of it (up to its price, when it has one), chip in to a pool, and withdraw, with chips to keep what is still to give, one occasion, the cheapest first or their
> own gifts. The public host's home page welcomes visitors, signs them in,
> and finds the lists their owners made public. The worker completes the items added with a link (title,
> price, images; Amazon included), each step showing up live on the owner's and the guests' pages with no reload, and reads them again on demand, keeping what the owner typed, and the owner can choose, add (a file, a pasted image or an image's address, with a progress bar) and frame the image of each item (on a volume or in S3, through imgproxy, each thumbnail made once as soon as the image is added and then kept in a cache);
> a click opens an item's images big, to go through them with the arrows, the keyboard or a swipe.
> The app installs on a phone, and a wish comes in from the share menu of any app (a Shortcut on iPhone).
> Lists kept elsewhere come in by import: Wishlistr, a CSV or JSON file, or pasted text.
> Everything speaks French and English, with dates and amounts in the reader's format.

<p align="center">
  <img src="docs/images/app-lists.png" alt="The management app: a greeting, the quick add field and three lists, one frozen since its event" width="640">
</p>

|                          |                                                                              |
| ------------------------ | ---------------------------------------------------------------------------- |
| 🤫 **Nothing spoiled**   | No amount, name or progress shown to the owner, link previews included.      |
| 🎁 **Gifts together**    | Several contributions per item, across events, overshoot allowed.            |
| 🔎 **Private or public** | Private lists by link only; public ones found from the home page.            |
| 🔗 **Easy to type**      | A short address per link, `wish.example.com/noel-lea`, to read out or print. |
| 📅 **Lists and events**  | A list for an event ends on its day; shared events, private or public.       |
| 📚 **Series**            | The volumes of a series on one card, each reserved on its own.               |
| 🎄 **A face per list**   | Sixteen icons in the theme's colours, or your own image.                     |
| 🗃️ **Tidy up**           | Archive a list or a wish and restore it, or delete it for good, at once.     |
| 🔀 **Carry on**          | Past lists stay as they were; send what is missing on to the next one.       |
| 🧾 **My participations** | The lists you gave to, with what you gave, a tap away from your own.         |
| 👵 **For every age**     | Large touch targets, bigger text on demand, help on every page, no password. |
| 💌 **Invite the family** | An email, one button, and a relative has their account, without a password.  |
| 💾 **Nothing to save**   | Every setting is saved as it changes: no « Save » button to forget.          |
| 📱 **On the phone**      | Installs like an app; « Partager » from any shop adds a wish.                |
| 🤖 **Ask an assistant**  | Claude, ChatGPT and others read and fill your lists (MCP), never spoiling.   |
| 📥 **Bring your lists**  | Import from Wishlistr, a CSV or JSON export, or a pasted list.               |
| 🌍 **Your language**     | French and English, chosen by the browser or in the settings.                |
| ⚡ **Light**             | Little JavaScript, compressed pages, quick on a modest phone.                |
| 🏠 **Self-hosted**       | Four images, one Helm chart (PostgreSQL included, or yours), a REST API.     |
| 📈 **Observable**        | Prometheus metrics and a ServiceMonitor, with nothing that spoils.           |
| 📋 **Traceable**         | Each release lists what its images are made of (SBOM, SPDX).                 |

## Quick start

```sh
npm install -g corepack && corepack enable && pnpm install
docker compose up -d
pnpm dev
```

New to Wishalia? The [user guide](docs/user-guide.md) ([guide d'utilisation](docs/guide-utilisateur.md)
en français) explains it to the whole family. Then see the [quick start](docs/quick-start.md), the [installation on Kubernetes](docs/installation.md),
the [architecture](docs/architecture.md), the [data model](docs/data-model.md),
[authentication](docs/authentication.md), the [management app](docs/management-app.md),
[installing the app on a phone](docs/install-app.md), [easy-to-type addresses](docs/addresses.md),
[languages](docs/i18n.md), the
[management API](docs/api.md), [MCP for assistants](docs/mcp.md) and
[monitoring](docs/monitoring.md).

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) and [docs/development.md](docs/development.md). Security
issues: [SECURITY.md](SECURITY.md).

## License

[Apache-2.0](LICENSE)
