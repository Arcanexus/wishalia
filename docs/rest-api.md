# REST API v1

A REST API for scripts and home automation (Home Assistant, a shortcut that adds an item, a
dashboard). It serves the lists, items and events of the owner of a token, at an address of its own, and
**never any contribution data**: it has the rights of the management app, through the same routes
(see [Management API](api.md)).

The API v1 is off until the chart gives it an address (see [Chart values](chart-values.md)), one of:

- **its own host**, `hosts.api: api.wishalia.example.com`: `https://api.wishalia.example.com/v1`;
- **the management app's host**, `apiV1.onAppHost: true`: `https://app.wishalia.example.com/api/v1`,
  with no other DNS name nor certificate.

The ingress then forwards `/v1` only there (and what [MCP](mcp.md) needs, when it is on), and the API
refuses everything else: `/manage`, `/public` and `/auth` stay internal. The examples below use a host
of its own.

An assistant (Claude, ChatGPT…) goes through [MCP](mcp.md), with the same tokens or by signing in.

## Personal access tokens

An owner creates a token in the management app (« Réglages »), gives it a name (« Home Assistant ») and a
lifetime of 1 to 365 days (90 by default), and may make it **read-only**. The token is shown once:
only its SHA-256 is stored, with its first characters (`wsh_Ab3d`) to recognise it. It can be
revoked at any time, for good.

| Route                                | Body                                       | Answer                                                    |
| ------------------------------------ | ------------------------------------------ | --------------------------------------------------------- |
| `GET /manage/api-tokens`             |                                            | The tokens, newest first, with `active` and `lastUsedAt`. |
| `POST /manage/api-tokens`            | `name`, `expiresInDays`? (90), `readOnly`? | `201`, the token with its `token`, given once.            |
| `POST /manage/api-tokens/:id/revoke` |                                            | The token, revoked. Revoking twice changes nothing.       |

A token never creates another one: these routes are only in `/manage`, behind a session.

## Calling the API

```sh
curl -H "Authorization: Bearer wsh_..." https://api.wishalia.example.com/v1/lists
curl -X POST -H "Authorization: Bearer wsh_..." -H "Content-Type: application/json" \
  -d '{"input": "https://example.com/une-lampe"}' https://api.wishalia.example.com/v1/items
```

- Only the `Authorization: Bearer` header authenticates: a session cookie is ignored, so no browser
  can be made to call the API on someone's behalf.
- A missing, wrong, expired or revoked token answers `401 invalid_token`; a read-only token answers
  `403 read_only_token` to anything but `GET`.
- Each token has `API_RATE_LIMIT` requests a minute (120 by default, per API replica), then gets
  `429 rate_limited` with `Retry-After`. Every answer carries `RateLimit-Limit`,
  `RateLimit-Remaining` and `RateLimit-Reset`. Wrong tokens are counted per address, which slows guessing down.

## Routes

The description is served at `GET /v1/openapi.json` (OpenAPI 3.1, no token needed): import it in
any OpenAPI client. Its request bodies come from the schemas the routes validate with.

| Route                                                                                               | What                                                                                                                      |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `GET /v1/me`                                                                                        | The owner of the token.                                                                                                   |
| `GET`, `POST /v1/lists`; `PATCH`, `DELETE /v1/lists/:id`                                            | Lists; `?archived=true` lists the archived ones, `DELETE` deletes for good ([Archiving and deleting](archive-delete.md)). |
| `GET /v1/lists/:id/items`; `POST /v1/lists/:id/reveal`                                              | Items of a list; lifting its secret (manual).                                                                             |
| `POST /v1/items`; `GET`, `PATCH`, `DELETE /v1/items/:id`                                            | Quick add, edits, archiving (`status`), deletion; `PATCH` with another `listId` transfers and answers the new item.       |
| `POST /v1/items/:id/copy`; `POST /v1/items/transfer`                                                | Copying an item; sending items to another list or a new one ([Moving and copying](move-copy.md)).                         |
| `POST /v1/items/:id/refresh`; `POST /v1/lists/:id/refresh`                                          | Reading the link of an item, or of a list's items, again ([Enrichment](enrichment.md#reading-a-link-again)).              |
| `GET /v1/items/:id/history`                                                                         | The history, without any sealed entry, even once a secret is lifted.                                                      |
| `POST /v1/lists/:id/series`; `POST /v1/items/:id/volumes`, `/order`, `/ungroup`                     | Grouping items into a series, adding volumes, ordering them, undoing it ([Series](series.md)).                            |
| `PUT`, `DELETE /v1/lists/:id/image`                                                                 | The list's own image, shown instead of its icon (`icon` in `PATCH`); [Pictures of the lists](list-pictures.md).           |
| `GET /v1/items/:id/images`; `PUT`, `PATCH /v1/items/:id/image`; `DELETE /v1/items/:id/image/upload` | The images of an item: send one, choose one, frame it, remove the one sent ([Images](images.md)).                         |
| `GET`, `POST /v1/events`; `PATCH /v1/events/:id`                                                    | Events, those the token's owner organises or joined ([Events](events.md)). `POST` takes `listId` to make one for a list.  |
| `GET /v1/events/:id/items`; `PUT`, `DELETE .../:itemId`                                             | The owner's items in an event: those of their lists for it, and those picked.                                             |
| `POST /v1/events/:id/reveal`                                                                        | Lifting the owner's own secret of an event.                                                                               |
| `POST`, `DELETE /v1/events/:id/invitation`; `POST /v1/events/invitation`, `/v1/events/join`         | An event's invitation link (organiser), what an invitation is for, joining it.                                            |

The answers and errors are those of the [Management API](api.md). Share links and tokens are not in
the API v1.
