import helmet from "@fastify/helmet";
import type { Database } from "@wishalia/db";
import { negotiateLocale, type Locale } from "@wishalia/i18n";
import type { HttpMetrics } from "@wishalia/metrics";
import Fastify, { type FastifyInstance } from "fastify";

import { appMailer, authSecret, createAuth } from "./auth/auth.js";
import type { Mailer } from "./auth/mailer.js";
import { mcpAddress } from "./auth/oauth.js";
import { apiPath, type Config } from "./config.js";
import type { Images } from "./images.js";
import { createPageFetcher, type FetchPage } from "./remote.js";
import { useEventTimeZone } from "./secrets.js";
import { registerErrorHandler } from "./http.js";
import { authRoutes } from "./routes/auth.js";
import { healthRoutes } from "./routes/health.js";
import { manageRoutes } from "./routes/manage/index.js";
import { mcpRoutes } from "./routes/mcp/index.js";
import { oauthRoutes } from "./routes/oauth.js";
import { publicRoutes } from "./routes/public/index.js";
import { v1Routes } from "./routes/v1/index.js";

export type Scope = "manage" | "public" | "v1";

declare module "fastify" {
  interface FastifyRequest {
    /** Which API the request belongs to. The two scopes never share a route. */
    scope: Scope | null;
    /** The language of the request (Accept-Language, then DEFAULT_LOCALE), for the words it stores. */
    locale: Locale;
  }
}

/** Builds the API without listening, so that tests can call it with app.inject(). */
export interface AppDeps {
  db: Database;
  metrics?: HttpMetrics;
  mailer?: Mailer | undefined;
  /** The clock, for the reveal rules. Tests move it. */
  now?: () => Date;
  /** The S3 bucket and imgproxy (docs/images.md); without them, items have no image. */
  images?: Images | null;
  /** Reads the public page of a list on another service, for an import (docs/import.md). */
  fetchPage?: FetchPage;
}

export async function buildApp(
  config: Config,
  { db, metrics, mailer, now = () => new Date(), images = null, fetchPage = createPageFetcher() }: AppDeps,
): Promise<FastifyInstance> {
  const resource = mcpAddress(config);
  // All the outside may reach here. The ingress only forwards these paths; the API checks it too, so
  // that the internal routes (/manage, /public, /auth) never answer there
  const open = resource ? /^\/(v1\/|oauth\/|mcp$|mcp\?|\.well-known\/oauth-protected-resource)/ : /^\/v1\//;
  const prefix = config.API_ORIGIN ? apiPath(config.API_ORIGIN) : "";

  const app = Fastify({
    logger: config.NODE_ENV === "test" ? false : { level: config.LOG_LEVEL },
    // Behind the ingress controller, which terminates TLS
    trustProxy: true,
    // Ids are generated, never taken from the request
    genReqId: () => crypto.randomUUID(),
    // /api/v1/lists is /v1/lists. Any other path under /api stays as it is: no route, so 404
    rewriteUrl: ({ url = "/" }) => {
      const inner = prefix && url.startsWith(`${prefix}/`) ? url.slice(prefix.length) : url;
      return open.test(inner) ? inner : url;
    },
  });

  useEventTimeZone(config.TIME_ZONE);
  app.decorateRequest("scope", null);
  app.decorateRequest("user", null);
  app.decorateRequest("share", null);
  app.decorateRequest("locale", config.DEFAULT_LOCALE);
  app.addHook("onRequest", async (request) => {
    request.locale = negotiateLocale(request.headers["accept-language"], config.DEFAULT_LOCALE);
  });
  registerErrorHandler(app);

  const secret = authSecret(config);
  const log = (message: string) => app.log.info(message);
  const auth = createAuth({ config, db, mailer, secret, now, log });
  // The invitations go by the same way as the magic links, and are off with them
  const mail = appMailer(config, mailer, log);

  if (metrics) {
    // The route pattern (/manage/items/:id), never the URL: no id in the metrics, bounded series
    app.addHook("onResponse", async (request, reply) => {
      metrics.observe({
        method: request.method,
        route: request.routeOptions.url,
        status: reply.statusCode,
        seconds: reply.elapsedTime / 1000,
      });
    });
  }

  // The API only serves JSON: the strictest CSP, no framing, no referrer
  await app.register(helmet, {
    contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
    referrerPolicy: { policy: "no-referrer" },
  });

  await app.register(healthRoutes, { config, db });
  await app.register(authRoutes, { prefix: "/auth", auth, config, db, now, invitations: mail !== undefined });
  await app.register(manageRoutes, {
    prefix: "/manage",
    auth,
    config,
    db,
    now,
    secret,
    images,
    fetchPage,
    mailer: mail,
  });
  await app.register(publicRoutes, { prefix: "/public", auth, config, db, now, secret, images });
  if (config.API_ORIGIN) {
    const apiHost = new URL(config.API_ORIGIN).host;
    app.addHook("onRequest", async (request, reply) => {
      if (request.host === apiHost && !open.test(request.url)) {
        return reply.status(404).send({ error: "not_found" });
      }
    });
    await app.register(v1Routes, { prefix: "/v1", config, db, now, images });
    if (resource) {
      await app.register(mcpRoutes, { config, db, now, resource });
      await app.register(oauthRoutes, { prefix: "/oauth", auth, config, db, now });
    }
  }

  return app;
}
