import type { Database } from "@wishalia/db";
import type { FastifyPluginAsync } from "fastify";

import type { Config } from "../../config.js";
import type { Images } from "../../images.js";
import { createTokenAuth, findPersonalToken, internalCaller } from "../../token-auth.js";
import { eventRoutes } from "../manage/events.js";
import { itemRoutes } from "../manage/items.js";
import { refreshRoutes } from "../manage/refresh.js";
import { listRoutes } from "../manage/lists.js";
import { openApiDocument } from "./openapi.js";

export interface V1Deps {
  config: Config;
  db: Database;
  now: () => Date;
  images: Images | null;
}

const READ_METHODS = new Set(["GET", "HEAD"]);

/**
 * The REST API v1 (spec §8.2), on its own host, for scripts and home automation. It authenticates
 * by personal access token only (`Authorization: Bearer wsh_...`), never by cookie, so no browser
 * session can be ridden. It has the rights of /manage, through the same routes, and so never
 * returns contribution data. A read-only token only reads.
 */
export const v1Routes: FastifyPluginAsync<V1Deps> = async (app, { config, db, now, images }) => {
  const authenticate = createTokenAuth({ config, db, now });

  app.addHook("onRequest", async (request) => {
    request.scope = "v1";
  });

  /** The OpenAPI description, open: it describes the routes, not any data. */
  app.get("/openapi.json", async () => openApiDocument(config));

  await app.register(async (secured) => {
    secured.addHook("onRequest", async (request, reply) => {
      // A tool of /mcp has checked its token already (and counted it)
      const caller =
        internalCaller.getStore() ??
        (await authenticate(
          request,
          reply,
          (token, at) => findPersonalToken(db, token, at),
          () => 'Bearer realm="wishalia"',
        ));
      if (!caller) return reply;
      if (caller.readOnly && !READ_METHODS.has(request.method)) {
        return reply.status(403).send({ error: "read_only_token" });
      }
      request.user = caller.user;
    });

    secured.get("/me", async (request) => request.user);
    await secured.register(listRoutes, { db, now, images, publicOrigin: config.PUBLIC_ORIGIN });
    await secured.register(itemRoutes, { db, now, images });
    await secured.register(refreshRoutes, { db, now, images });
    await secured.register(eventRoutes, { db, now, images, publicOrigin: config.PUBLIC_ORIGIN });
  });
};
