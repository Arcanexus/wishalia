# MCP: Wishalia in an assistant

An assistant such as Claude, ChatGPT or Le Chat can read your lists and add wishes to them: « add
this lamp to my Christmas list », « what is on my list under 30 euros? ». Wishalia is an
[MCP](https://modelcontextprotocol.io) server for that, next to the [REST API v1](rest-api.md),
with the same rights: **never any contribution data**.

It is on as soon as the API v1 has an address (see [Chart values](chart-values.md)), and off with
`mcp.enabled: false`:

| Chart value                           | Address of the MCP server                  |
| ------------------------------------- | ------------------------------------------ |
| `hosts.api: api.wishalia.example.com` | `https://api.wishalia.example.com/mcp`     |
| `apiV1.onAppHost: true`               | `https://app.wishalia.example.com/api/mcp` |

## Connecting an assistant

« Réglages », « Assistants (Claude, ChatGPT…) » shows the address to copy. Then, one of two ways:

- **By signing in** (OAuth), with nothing else to copy. Give the address to the assistant, as a custom
  connector. It opens a page of Wishalia, where you sign in as usual and answer « Autoriser » or
  « Refuser ». « Lecture seule » lets it see and never change.
- **By key**: a personal access token (`wsh_…`), made under « Jetons d'API » on the same page, for the
  assistants and tools that send a header of your choice.

| Assistant               | How                                                                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Claude (web, apps)      | Settings, Connectors, « Add custom connector »: the address, then sign in.                                               |
| ChatGPT                 | Developer mode, a new app with the address, then sign in. It takes no key.                                               |
| Le Chat                 | A custom MCP connector with the address: sign in, or give the token.                                                     |
| Claude Code, by sign-in | `claude mcp add --transport http wishalia https://api.wishalia.example.com/mcp`, then `/mcp`.                            |
| Claude Code, by key     | `claude mcp add --transport http wishalia https://api.wishalia.example.com/mcp --header "Authorization: Bearer wsh_..."` |
| Any other client        | Streamable HTTP at the address, with OAuth or `Authorization: Bearer wsh_…`.                                             |

![The page that asks before an assistant connects](images/app-authorize.png)

The page says which site the request comes from. The name is what the application says of itself: the
site is what counts. If you asked for nothing, refuse.

The settings list the connected applications, with their site, since when, whether they only read and
when they were last used. « Déconnecter » ends the access at once, for good.

> An assistant on the web calls Wishalia from its own servers: that address and `hosts.app` must
> then be reachable from the Internet. On a private network, use an assistant that runs on your computer.

## What it can do

| Tool           | What                                                                                          | Read-only |
| -------------- | --------------------------------------------------------------------------------------------- | --------- |
| `list_lists`   | The lists, with their event.                                                                  | yes       |
| `list_wishes`  | The wishes of a list.                                                                         | yes       |
| `get_wish`     | One wish.                                                                                     | yes       |
| `list_events`  | The events, organised or joined.                                                              | yes       |
| `add_wish`     | Adds a wish, from a link or a few words; its page is then read ([Enrichment](enrichment.md)). | no        |
| `update_wish`  | Changes a wish.                                                                               | no        |
| `archive_wish` | Archives a wish, which can be restored. Not one already received.                             | no        |
| `move_wishes`  | Transfers wishes to another list ([Moving and copying](move-copy.md)).                        | no        |
| `copy_wishes`  | Copies wishes to another list.                                                                | no        |
| `create_list`  | Makes a list.                                                                                 | no        |
| `create_event` | Makes an event.                                                                               | no        |

A read-only access does not even see the tools that write. Prices are in euros, not in cents.

Left out on purpose:

- **Who gives what**, « Mes participations » included: an assistant could repeat it.
- **What can't be undone**: deleting, and lifting a secret. The titles of the wishes come from shops'
  pages, and a page could try to give orders to the assistant. Whatever it is talked into, nothing is
  lost: it all stays in the app, for you to do.

Every change is written in the wish's history, as any other.

## How it works

`/mcp` speaks Streamable HTTP without a session, in the protocol's 2026-07-28 version and the earlier
ones. Each tool runs a route of the API v1 inside the API: same checks, same errors, same anti-spoil
rule, no second code path.

An access is refused with `401` and the address of `/.well-known/oauth-protected-resource`, from which
an application finds the rest by itself. `<api>` is `https://<hosts.api>`, or `https://<hosts.app>/api`:

| Address                                                                         | What                                                                   |
| ------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `<api>/mcp`                                                                     | The MCP server.                                                        |
| `/.well-known/oauth-protected-resource`, then `/mcp` or `/api/mcp`, on its host | What protects it, and by whom (RFC 9728).                              |
| `<hosts.app>/.well-known/oauth-authorization-server/auth`                       | The addresses below (RFC 8414).                                        |
| `<api>/oauth/register`                                                          | An application makes itself known (RFC 7591), 20 a minute per address. |
| `<hosts.app>/auth/oauth2/authorize`, then `/autoriser`                          | The person signs in and answers, on the management app.                |
| `<api>/oauth/token`, `/oauth/revoke`                                            | The application gets, renews and gives back its tokens.                |

- Scopes: `wishes:read`, `wishes:write`, `offline_access` (to renew).
- PKCE (S256) is required, and an access is only good for `<api>/mcp`: neither the REST API nor
  the management app takes it.
- An access token (`wso_…`) lasts an hour, its renewal (`wsr_…`) 30 days and works once. Only their
  SHA-256 are stored.
- An application that registers and that nobody allows is forgotten after 7 days.
- Each token has `API_RATE_LIMIT` requests a minute, as on the API v1.

The management app reads `GET /manage/connected-apps` (the address and the applications),
`POST /manage/connected-apps/request` (what a request asks for, for the page that answers it) and
`DELETE /manage/connected-apps/:id`.
