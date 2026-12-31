# Architecture

A TypeScript monorepo (pnpm + Turborepo) with four deployable components and shared packages.

```
apps/
  api/          Fastify: /manage/* (owner) and /public/* (share links), separate scopes
  web-app/      SvelteKit: the management app, for the owner
  web-public/   SvelteKit: the home page and the public view of the share links
  worker/       background jobs: completing the items from their link (price tracking to come)
packages/
  domain/       pure business rules (amounts, funding, the anti-spoil rule)
  db/           Drizzle schema, versioned migrations, PostgreSQL client
  metrics/      Prometheus registry and /metrics server, shared by the four components
  ui/           design tokens, fonts, logo and header button, shared by the two frontends
  config/       shared TypeScript settings
charts/wishalia Helm chart of the four components
docs/           this documentation, published to the wiki
site/           the product website (GitHub Pages)
```

## Requests

People only reach the two frontends, through the ingress. The frontends call the API inside the
cluster, server side: the browser never talks to the API directly, which keeps the API off the
internet and lets the anti-spoil check run before anything reaches a page.

```
browser ──> ingress ──> web-public ──┐
                   └──> web-app ─────┴──> api ──> PostgreSQL
                                                  ▲
                                       worker ────┘   (its queue is a column in PostgreSQL)

Prometheus ──> :9464/metrics of each component (inside the cluster only)
```

The [REST API v1](rest-api.md), for scripts and home automation, is served by the API on its own
host (`hosts.api`), or under `/api` of the management app's (`apiV1.onAppHost`): personal access tokens the owner creates and revokes, the same rights
as `/manage` (the same routes) and never any contribution data. The ingress forwards `/v1` and what
MCP needs, and `/manage` and `/public` stay internal.

The [MCP server](mcp.md), for assistants, sits next to it (`/mcp`): each tool runs a route of the API
v1 in the API itself. It takes the same tokens or an OAuth access, which Better Auth grants
(`@better-auth/oauth-provider`) and the management app asks the person for.

## Choices

| Topic      | Choice                    | Why                                                                        |
| ---------- | ------------------------- | -------------------------------------------------------------------------- |
| Frontends  | SvelteKit 3, adapter-node | Little JavaScript sent to the browser: fast on a modest phone.             |
| API        | Fastify 5                 | Fast, typed, schema-based validation.                                      |
| Database   | PostgreSQL + Drizzle      | One store for the data and the job queue (no Redis).                       |
| Auth       | Better Auth               | OIDC for the owner, passkeys and magic links for the family, no passwords. |
| Amounts    | Integers in cents         | No floating point on money.                                                |
| Deployment | One Helm chart, ArgoCD    | Matches the homelab GitOps flow.                                           |
| Metrics    | prom-client, own port     | Prometheus standard; a separate port keeps `/metrics` off the ingress.     |

## Performance

The pages are made on the server and must stay quick on a modest phone, on a slow network.

- **Compressed pages.** The two frontends compress (gzip) the pages and the data they render, in
  `@wishalia/ui/compress.ts`: a list of 60 wishes is sent in about 50 KB. The static files are
  compressed once, at build time. The ingress has nothing to do; one that compresses too leaves
  these answers alone. The one exception is explained in [Security](security.md#defences-in-place).
- **Nothing per wish that can wait.** A list repeats its card for each wish, so what a card holds
  counts many times over: the dialog to move or copy a wish is only made when it is opened.
- **One call per question, not per wish.** Who gave what on a whole list or event is one call to
  the API, in a fixed number of queries.
- **Images** are lazy, in the size shown, and made once
  ([the thumbnail cache](images.md#the-thumbnail-cache)).

The CI checks the [weight of the pages](development.md#page-weight), so that none of this comes
undone unnoticed.
