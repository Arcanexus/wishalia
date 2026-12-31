import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import { schema } from "@wishalia/db";
import { and, desc, eq, max } from "drizzle-orm";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";

import { READ_SCOPE, WRITE_SCOPE } from "../../auth/oauth.js";
import { HttpError, notFound, parse, userId } from "../../http.js";
import type { ManageDeps } from "./index.js";

const requestInput = z.object({ query: z.string().min(1).max(8000) }).strict();
const appParams = z.object({ appId: z.uuid() });

/** Where the answer goes: the site's name, or the application itself on this device. */
function destination(redirectUri: string) {
  const url = URL.parse(redirectUri);
  if (!url) throw new HttpError(400, "invalid_oauth_request");
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  const web = url.protocol === "https:" || url.protocol === "http:";
  return { site: web && !local ? url.host : null };
}

/**
 * The applications a person lets into their lists (docs/mcp.md): what the consent page shows, those
 * already connected, and disconnecting one, which takes effect at once.
 */
export const connectedAppRoutes: FastifyPluginAsync<
  ManageDeps & { secret: string; address: string }
> = async (app, { db, secret, address }) => {
  const { oauthAccessTokens, oauthClients, oauthConsents, oauthRefreshTokens } = schema;

  /** What an application asks for, read from the signed query the consent page was opened with. */
  app.post("/connected-apps/request", async (request) => {
    const { query } = parse(requestInput, request.body);
    if (!(await verifyOAuthQueryParams(query, secret))) throw new HttpError(400, "invalid_oauth_request");
    const params = new URLSearchParams(query);
    const [client] = await db
      .select({ name: oauthClients.name })
      .from(oauthClients)
      .where(eq(oauthClients.clientId, params.get("client_id") ?? ""));
    if (!client) throw new HttpError(400, "invalid_oauth_request");
    const scopes = (params.get("scope") ?? "").split(" ");
    return {
      name: client.name,
      ...destination(params.get("redirect_uri") ?? ""),
      reads: scopes.includes(READ_SCOPE),
      writes: scopes.includes(WRITE_SCOPE),
      scopes,
    };
  });

  app.get("/connected-apps", async (request) => {
    const rows = await db
      .select({
        id: oauthConsents.id,
        name: oauthClients.name,
        redirectUris: oauthClients.redirectUris,
        scopes: oauthConsents.scopes,
        createdAt: oauthConsents.createdAt,
        // A token is good for an hour: the last one made says when the application was last here
        lastUsedAt: max(oauthRefreshTokens.createdAt),
      })
      .from(oauthConsents)
      .innerJoin(oauthClients, eq(oauthClients.clientId, oauthConsents.clientId))
      .leftJoin(
        oauthRefreshTokens,
        and(
          eq(oauthRefreshTokens.clientId, oauthConsents.clientId),
          eq(oauthRefreshTokens.userId, oauthConsents.userId),
        ),
      )
      .where(eq(oauthConsents.userId, userId(request)))
      .groupBy(oauthConsents.id, oauthClients.id)
      .orderBy(desc(oauthConsents.createdAt));
    return {
      address,
      apps: rows.map((row) => ({
        id: row.id,
        name: row.name,
        site: row.redirectUris[0] ? destination(row.redirectUris[0]).site : null,
        readOnly: !row.scopes.includes(WRITE_SCOPE),
        connectedAt: row.createdAt.toISOString(),
        lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
      })),
    };
  });

  /** Its tokens stop working at once; it asks again if it comes back. */
  app.delete("/connected-apps/:appId", async (request, reply) => {
    const { appId } = parse(appParams, request.params);
    const me = userId(request);
    await db.transaction(async (tx) => {
      const [consent] = await tx
        .delete(oauthConsents)
        .where(and(eq(oauthConsents.id, appId), eq(oauthConsents.userId, me)))
        .returning({ clientId: oauthConsents.clientId });
      if (!consent) throw notFound();
      for (const tokens of [oauthAccessTokens, oauthRefreshTokens]) {
        await tx.delete(tokens).where(and(eq(tokens.clientId, consent.clientId), eq(tokens.userId, me)));
      }
    });
    return reply.status(204).send();
  });
};
