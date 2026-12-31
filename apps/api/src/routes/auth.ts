import type { Database } from "@wishalia/db";
import { schema } from "@wishalia/db";
import { and, eq, gt } from "drizzle-orm";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";

import { signInUrl, type Auth } from "../auth/auth.js";
import { sendWebResponse, toHeaders, toWebRequest } from "../auth/fastify.js";
import { authorizationServerMetadata, CONSENT_PAGE, mcpAddress, oauthIssuer } from "../auth/oauth.js";
import type { Config } from "../config.js";
import { HttpError, notFound, parse } from "../http.js";
import { createRateLimiter } from "../rate-limit.js";
import { hashToken, isWellFormedToken } from "../tokens.js";

interface AuthRoutesDeps {
  auth: Auth;
  config: Config;
  db: Database;
  now: () => Date;
  /** Off without emails, like the magic links the invitations sign in with. */
  invitations: boolean;
}

/** The token goes in the body, never in a URL: no token in the access logs. */
const opened = z.object({ token: z.string().refine(isWellFormedToken) }).strict();
const accepted = opened.extend({ name: z.string().trim().min(1).max(80) });
const INVITATION_TRIES_PER_MINUTE = 20;

/**
 * Better Auth endpoints (/auth/*): sign in with OIDC, a passkey or a magic link, sign out,
 * sessions. The management app proxies /auth/* here, so that the cookies stay on its host.
 */
export const authRoutes: FastifyPluginAsync<AuthRoutesDeps> = async (
  app,
  { auth, config, db, now, invitations },
) => {
  const answer = (request: FastifyRequest) => auth.handler(toWebRequest(request, config));
  app.route({
    method: ["GET", "POST"],
    url: "/*",
    handler: async (request, reply) => sendWebResponse(reply, await answer(request)),
  });

  // An assistant connecting to /mcp (docs/mcp.md): the two steps a person takes in their browser.
  // The rest of the OAuth plugin is closed here; /oauth/* has what applications call themselves
  for (const url of ["/oauth2/*", "/admin/*", "/.well-known/*"]) {
    app.all(url, async () => {
      throw notFound();
    });
  }
  if (config.API_ORIGIN && mcpAddress(config)) {
    const metadata = authorizationServerMetadata(config, new URL(config.API_ORIGIN).origin);
    app.get("/.well-known/oauth-authorization-server", async () => metadata);
    app.post("/oauth2/consent", async (request, reply) => sendWebResponse(reply, await answer(request)));
    app.get("/oauth2/authorize", async (request, reply) => {
      // Always a page a person opens, though the management app passes it on by fetch: without this
      // the plugin answers a fetch with JSON, not with a redirect
      request.headers["sec-fetch-mode"] = "navigate";
      request.headers.accept = "text/html";
      const response = await answer(request);
      // A request with no address to go back to: said on a page of the app, not on the plugin's
      const failed = response.headers.get("location")?.startsWith(`${oauthIssuer(config)}/error`);
      return failed ? reply.redirect(CONSENT_PAGE, 302) : sendWebResponse(reply, response);
    });
  }

  if (!invitations) return;
  const limiter = createRateLimiter(INVITATION_TRIES_PER_MINUTE);
  const { accountInvitations, users } = schema;

  /** The invitation of a link; one replaced, cancelled, ended or used answers like an unknown one. */
  const invitationOf = async (token: string, ip: string) => {
    const at = now();
    if (!limiter.hit(ip, at).allowed) throw new HttpError(429, "rate_limited");
    const [row] = await db
      .select({
        email: accountInvitations.email,
        name: accountInvitations.name,
        inviter: users.displayName,
      })
      .from(accountInvitations)
      .innerJoin(users, eq(users.id, accountInvitations.inviterId))
      .where(and(eq(accountInvitations.tokenHash, hashToken(token)), gt(accountInvitations.expiresAt, at)));
    if (!row) throw new HttpError(404, "invitation_not_found");
    return row;
  };

  /** What an invitation says, before accepting it. Opening it changes nothing: mail scanners do. */
  app.post("/invitation", async (request) => invitationOf(parse(opened, request.body).token, request.ip));

  /**
   * Makes the invited person's account and signs them in: the link came to their mailbox, which is
   * what a magic link proves too. It never signs in to an account that exists already.
   */
  app.post("/invitation/accept", async (request, reply) => {
    if (request.headers.origin !== config.APP_ORIGIN) throw new HttpError(403, "invalid_origin");
    const { token, name } = parse(accepted, request.body);
    const { email } = await invitationOf(token, request.ip);
    const [account] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
    if (account) throw new HttpError(404, "invitation_not_found");
    const headers = toHeaders(request);
    const url = await signInUrl(auth, { email, name, headers });
    // The body's length and type are not this request's
    headers.delete("content-length");
    headers.delete("content-type");
    const signedIn = await auth.handler(new Request(url, { headers }));
    const cookies = signedIn.headers.getSetCookie();
    if (!cookies.some((cookie) => cookie.includes("session_token="))) {
      throw new HttpError(409, "not_accepted");
    }
    return reply.status(204).header("set-cookie", cookies).send();
  });
};
