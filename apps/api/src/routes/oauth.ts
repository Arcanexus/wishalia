import type { Database } from "@wishalia/db";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";

import type { Auth } from "../auth/auth.js";
import { sendWebResponse } from "../auth/fastify.js";
import { forgetEndedOAuth, oauthIssuer } from "../auth/oauth.js";
import type { Config } from "../config.js";
import { HttpError } from "../http.js";
import { createRateLimiter } from "../rate-limit.js";

interface OAuthRoutesDeps {
  auth: Auth;
  config: Config;
  db: Database;
  now: () => Date;
}

const REGISTRATIONS_PER_MINUTE = 20;
const FORM = "application/x-www-form-urlencoded";

/**
 * What an application may say of itself. The rest is dropped (RFC 7591 allows it): no address the
 * server would fetch (keys, logo), no logout callback.
 */
const registration = z.object({
  redirect_uris: z.array(z.string().max(2000)).min(1).max(10),
  client_name: z.string().trim().min(1).max(80).optional(),
  client_uri: z
    .url({ protocol: /^https$/ })
    .max(500)
    .optional()
    .catch(undefined),
  application_type: z.enum(["web", "native"]).optional(),
  grant_types: z.array(z.string().max(100)).max(10).optional(),
  response_types: z.array(z.string().max(100)).max(10).optional(),
  token_endpoint_auth_method: z.enum(["none", "client_secret_basic", "client_secret_post"]).optional(),
});

/**
 * Where applications register, get their tokens and give them back (docs/mcp.md), on the API's
 * host: these calls come from their servers, never from a browser. Better Auth answers; its other
 * OAuth routes are closed (see authRoutes).
 */
export const oauthRoutes: FastifyPluginAsync<OAuthRoutesDeps> = async (app, { auth, config, db, now }) => {
  const registrations = createRateLimiter(REGISTRATIONS_PER_MINUTE);
  app.addContentTypeParser(FORM, { parseAs: "string" }, (_request, body, done) => done(null, body));

  /** The call as Better Auth takes it: no cookie, so that it never acts for a session. */
  const forward = (request: FastifyRequest, path: string, type: string, body: string) => {
    const headers = new Headers({
      accept: "application/json",
      "content-type": type,
      "x-forwarded-for": request.ip,
    });
    if (request.headers.authorization) headers.set("authorization", request.headers.authorization);
    return auth.handler(
      new Request(`${oauthIssuer(config)}/oauth2/${path}`, { method: "POST", headers, body }),
    );
  };

  app.post("/register", async (request, reply) => {
    if (!registrations.hit(request.ip, now()).allowed) throw new HttpError(429, "rate_limited");
    const input = registration.safeParse(request.body);
    if (!input.success) {
      const [issue] = input.error.issues;
      return reply.status(400).send({
        error: issue?.path[0] === "redirect_uris" ? "invalid_redirect_uri" : "invalid_client_metadata",
        error_description: `${issue?.path.join(".")}: ${issue?.message}`,
      });
    }
    await forgetEndedOAuth(db, now());
    // Without the header: a registration is open, a token given here would be read as a session's
    delete request.headers.authorization;
    const response = await forward(request, "register", "application/json", JSON.stringify(input.data));
    return sendWebResponse(reply, response);
  });

  for (const path of ["token", "revoke"]) {
    app.post(`/${path}`, async (request, reply) => {
      if (typeof request.body !== "string") {
        return reply.status(400).send({ error: "invalid_request", error_description: `${FORM} expected` });
      }
      // Signed assertions are not offered (authorizationServerMetadata)
      if (new URLSearchParams(request.body).has("client_assertion")) {
        return reply.status(401).send({ error: "invalid_client" });
      }
      return sendWebResponse(reply, await forward(request, path, FORM, request.body));
    });
  }
};
