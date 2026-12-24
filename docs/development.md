# Development

## Commands

| Command                                             | What it does                                                                                            |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `pnpm dev`                                          | Starts the four components with hot reload.                                                             |
| `pnpm build`                                        | Builds every package and app (Turborepo, cached).                                                       |
| `pnpm lint`                                         | ESLint on every package.                                                                                |
| `pnpm typecheck`                                    | TypeScript, and svelte-check on the frontends.                                                          |
| `pnpm test`                                         | Vitest, package by package.                                                                             |
| `pnpm coverage`                                     | Vitest on the whole repository with coverage; fails under the thresholds.                               |
| `pnpm page-weight`                                  | Checks the weight of the pages against their budgets, after `pnpm build` ([Page weight](#page-weight)). |
| `pnpm format` / `pnpm format:check`                 | Prettier.                                                                                               |
| `pnpm --filter @wishalia/db db:migrate` / `db:seed` | Apply the migrations, load the demo data (see [Data model](data-model.md)).                             |

## Rules

- TypeScript strict everywhere. Business rules go to `packages/domain`, as pure functions with tests.
- Coverage thresholds: 90 % of lines, functions and statements, 85 % of branches.
- Every change updates, in the same pull request, the documentation (`docs/`), the tests, the chart
  and the CHANGELOG when they are concerned.
- No secret in the code or the chart: configuration only through environment variables.
- Migrations are versioned in `packages/db/migrations` and never edited once released.

## Page weight

`pnpm build && pnpm page-weight`, run by the CI on every pull request, starts the built API and the
two built frontends on an in-memory database with a list of 60 wishes, asks for four pages as a
browser does, and fails when one goes over its budget:

- its HTML, as rendered (what a phone has to read) and as sent (what the network carries);
- its scripts and styles, as sent;
- the calls it makes to the API, which must not grow with the number of wishes.

The budgets are at the top of `.github/scripts/page_weight.mjs`. When a page goes over, first look
for what is repeated for each wish; raise a budget only for something people get in return.

## Images

```sh
docker build --build-arg APP=api -t wishalia-api .
```

`APP` is `api`, `worker`, `web-app` or `web-public`. The CI builds the four images for amd64 and
arm64.

## Releases

1. Move the `[Unreleased]` section of the CHANGELOG to `[X.Y.Z] - <date>`.
2. Set the version in `package.json` and in `charts/wishalia/Chart.yaml` (`version` and `appVersion`).
3. Tag `vX.Y.Z`: the CI checks the versions, publishes the images and the chart, then the
   GitHub Release with its [SBOMs](security.md#sbom), read from the published images. Releases are
   immutable: a file cannot be added to one afterwards. If the release job fails, run it again.

The documentation in `docs/` is published to the wiki on every merge to `main`.
