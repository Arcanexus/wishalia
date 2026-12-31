import type { Database } from "@wishalia/db";
import type { FastifyPluginAsync } from "fastify";

import { mayCreateAccount, type Auth } from "../../auth/auth.js";
import { toHeaders } from "../../auth/fastify.js";
import type { Mailer } from "../../auth/mailer.js";
import { mcpAddress } from "../../auth/oauth.js";
import type { Config } from "../../config.js";
import type { Images } from "../../images.js";
import type { FetchPage } from "../../remote.js";
import { apiTokenRoutes } from "./api-tokens.js";
import { connectedAppRoutes } from "./connected-apps.js";
import { eventRoutes } from "./events.js";
import { accountInvitationRoutes } from "./invitations.js";
import { historyRoutes } from "./histories.js";
import { importRoutes } from "./imports.js";
import { itemRoutes } from "./items.js";
import { refreshRoutes } from "./refresh.js";
import { listRoutes } from "./lists.js";
import { liveRoutes } from "./live.js";
import { meRoutes } from "./me.js";
import { participationRoutes } from "./participations.js";
import { shareLinkRoutes } from "./share-links.js";

/** What the routes of /manage need. `now` is injected so that tests can move the clock. */
export interface ManageDeps {
  db: Database;
  now: () => Date;
  /** The bucket and imgproxy, null when images are off. */
  images: Images | null;
}

/** What the lists also need: the public host, for the address of a public list's open link. */
export interface ListDeps extends ManageDeps {
  publicOrigin: string;
}

/** What the share links also need: the public origin of their URL and the device marker secret. */
export interface ShareDeps extends ManageDeps {
  config: Config;
  secret: string;
}

interface ManageRoutesDeps extends ShareDeps {
  auth: Auth;
  fetchPage: FetchPage;
  /** Unset when emails are off: nobody can be invited then. */
  mailer: Mailer | undefined;
}

export interface SessionUser {
  id: string;
  displayName: string;
  email: string;
}

declare module "fastify" {
  interface FastifyRequest {
    /** The signed-in person, set by the /manage guard. Null outside /manage. */
    user: SessionUser | null;
  }
}

/**
 * Routes of the management app (app.<product>.<domain>), for the owner of the lists. Every route
 * needs a session: the guard answers 401 before any handler runs.
 * Rule: no response of this scope ever carries contribution data (spec, section 3), but the
 * person's own gifts on the lists of others (GET /participations, docs/participations.md).
 */
export const manageRoutes: FastifyPluginAsync<ManageRoutesDeps> = async (
  app,
  { auth, config, db, now, secret, images, fetchPage, mailer },
) => {
  app.addHook("onRequest", async (request, reply) => {
    request.scope = "manage";
    const session = await auth.api.getSession({ headers: toHeaders(request) });
    if (!session) {
      return reply.status(401).send({ error: "unauthenticated" });
    }
    // Better Auth calls it name; the column is display_name
    const { id, name, email } = session.user;
    request.user = { id, displayName: name, email };
  });

  app.get("/ping", async (request) => ({ scope: request.scope }));

  // Assistants connect to /mcp (docs/mcp.md), when it is on
  const address = mcpAddress(config);
  await app.register(meRoutes, {
    db,
    now,
    images,
    publicOrigin: config.PUBLIC_ORIGIN,
    mcp: address !== null,
    invites: (email) => mailer !== undefined && mayCreateAccount(config, email),
  });
  await app.register(accountInvitationRoutes, { config, db, now, images, mailer });
  await app.register(listRoutes, { db, now, images, publicOrigin: config.PUBLIC_ORIGIN });
  await app.register(itemRoutes, { db, now, images });
  await app.register(historyRoutes, { db, now, images });
  await app.register(refreshRoutes, { db, now, images });
  await app.register(liveRoutes, { db, now, images });
  await app.register(eventRoutes, { db, now, images, publicOrigin: config.PUBLIC_ORIGIN });
  await app.register(participationRoutes, { db, now, images, publicOrigin: config.PUBLIC_ORIGIN });
  await app.register(shareLinkRoutes, { config, db, now, secret, images });
  await app.register(apiTokenRoutes, { db, now, images });
  if (address) await app.register(connectedAppRoutes, { db, now, images, secret, address });
  await app.register(importRoutes, { db, now, images, fetchPage });
};
