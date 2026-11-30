import type { Database } from "@wishalia/db";
import { schema } from "@wishalia/db";
import { isShareLinkActive, linkOfParticipationKey, resolveViewer, type ViewerRole } from "@wishalia/domain";
import { and, eq, isNull } from "drizzle-orm";
import type { FastifyPluginAsync } from "fastify";

import type { Auth } from "../../auth/auth.js";
import { toHeaders } from "../../auth/fastify.js";
import type { Config } from "../../config.js";
import type { Images } from "../../images.js";
import {
  deviceMarkerCookieName,
  hashToken,
  isWellFormedToken,
  readCookie,
  readDeviceMarker,
} from "../../tokens.js";
import { resolveAddress } from "../../addresses.js";
import { createRateLimiter } from "../../rate-limit.js";
import { contributionRoutes } from "./contributions.js";
import { homeRoutes } from "./home.js";
import { viewRoutes } from "./view.js";

export interface PublicDeps {
  auth: Auth;
  config: Config;
  db: Database;
  now: () => Date;
  secret: string;
  images: Images | null;
}

/** Gifts per minute and per address through the open link of a public list. */
export const OPEN_LINK_GIFTS_PER_MINUTE = 5;

/** The header that carries the token of the share link. Never the URL: no token in the access logs. */
export const SHARE_TOKEN_HEADER = "x-share-token";
/** Or the readable address of the link (docs/addresses.md), when the guest typed that one. */
export const SHARE_ADDRESS_HEADER = "x-share-address";
/**
 * Or a participation key (`p.<link id>`, docs/participations.md): the way back to a link from
 * « Mes participations » in the app, for a signed-in person with an active gift through it.
 */
export const SHARE_VIA_HEADER = "x-share-via";
/**
 * Addresses that open nothing, per minute and per client address: a family member mistyping is
 * fine; past it, every address answers 429 for the rest of the minute, so nobody can try a
 * dictionary of first names to find the lists.
 */
export const ADDRESS_MISSES_PER_MINUTE = 10;

export interface ShareContext {
  link: typeof schema.shareLinks.$inferSelect;
  /** The open link of a public list or event: anyone may be looking, so the guests' names stay out. */
  open: boolean;
  /** Who is looking, by the single rule (resolveViewer): the owner wins over the link. */
  viewer: ViewerRole;
  /**
   * Who is looking at the items of this person, by the same rule: an event link may show the
   * lists of several people (docs/events.md), and each one is the owner of their own items only.
   */
  viewerOf: (ownerId: string) => ViewerRole;
  /** The signed-in person, when there is a session (a family member with an account). */
  sessionUser: { id: string; displayName: string } | null;
}

declare module "fastify" {
  interface FastifyRequest {
    /** The share link of a /public request, set by its guard. Null elsewhere. */
    share: ShareContext | null;
  }
}

/**
 * Routes of the public view (<product>.<domain>), reached through share links. Every route but
 * /ping needs a valid link: unknown, revoked and expired links all answer the same 404.
 * Contributions are only returned after the single anti-spoil check (canSeeContributions).
 */
export const publicRoutes: FastifyPluginAsync<PublicDeps> = async (app, deps) => {
  const { auth, config, db, now, secret, images } = deps;
  // Anyone may give through an open link: a few gifts a minute per address, so that nobody
  // reserves a whole list in one go
  const openLinkLimiter = createRateLimiter(OPEN_LINK_GIFTS_PER_MINUTE);
  const addressMisses = createRateLimiter(ADDRESS_MISSES_PER_MINUTE);
  app.addHook("onRequest", async (request) => {
    request.scope = "public";
  });
  app.get("/ping", async (request) => ({ scope: request.scope }));
  // The home page (« Trouver une liste »): the public lists only, no share link needed
  await app.register(homeRoutes, { auth, db, images, now });

  await app.register(async (shared) => {
    shared.addHook("onRequest", async (request, reply) => {
      const token = request.headers[SHARE_TOKEN_HEADER];
      const address = request.headers[SHARE_ADDRESS_HEADER];
      const via = linkOfParticipationKey(request.headers[SHARE_VIA_HEADER]);
      let link: typeof schema.shareLinks.$inferSelect | undefined;
      let session: Awaited<ReturnType<typeof auth.api.getSession>> | undefined;
      if (isWellFormedToken(token)) {
        [link] = await db
          .select()
          .from(schema.shareLinks)
          .where(eq(schema.shareLinks.tokenHash, hashToken(token)));
      } else if (address !== undefined) {
        const at = now();
        if (addressMisses.exceeded(request.ip, at)) {
          return reply.status(429).send({ error: "rate_limited" });
        }
        const resolved = await resolveAddress(db, address, at);
        // An address given up: the guests go to the link's new one (the page redirects)
        if (resolved?.kind === "moved") {
          return reply.status(404).send({ error: "link_moved", address: resolved.address });
        }
        link = resolved?.link;
        if (!link || !isShareLinkActive(link, at)) addressMisses.hit(request.ip, at);
      } else if (via !== null) {
        // The link's id is no secret: it opens only for whom gave through it, signed in
        session = await auth.api.getSession({ headers: toHeaders(request) });
        if (session) {
          [link] = await db
            .select({ link: schema.shareLinks })
            .from(schema.shareLinks)
            .innerJoin(schema.contributions, eq(schema.contributions.shareLinkId, schema.shareLinks.id))
            .where(
              and(
                eq(schema.shareLinks.id, via),
                eq(schema.contributions.contributorId, session.user.id),
                eq(schema.contributions.status, "active"),
              ),
            )
            .limit(1)
            .then((rows) => rows.map((row) => row.link));
        }
      }
      if (!link || !isShareLinkActive(link, now())) {
        return reply.status(404).send({ error: "link_not_found" });
      }
      // An open link only opens a list or an event that is still public (revoked when it turns
      // private; this holds even if a revocation was missed)
      if (link.openToken !== null) {
        const [target] = link.listId
          ? await db
              .select({ id: schema.wishLists.id })
              .from(schema.wishLists)
              .where(
                and(
                  eq(schema.wishLists.id, link.listId),
                  eq(schema.wishLists.visibility, "public"),
                  isNull(schema.wishLists.archivedAt),
                ),
              )
          : link.eventId
            ? await db
                .select({ id: schema.events.id })
                .from(schema.events)
                .where(and(eq(schema.events.id, link.eventId), eq(schema.events.visibility, "public")))
            : [];
        if (!target) return reply.status(404).send({ error: "link_not_found" });
      }
      session ??= await auth.api.getSession({ headers: toHeaders(request) });
      const deviceMarkerUserIds = readDeviceMarker(
        secret,
        readCookie(request.headers.cookie, deviceMarkerCookieName(config)),
      );
      const viewerOf = (ownerId: string) =>
        resolveViewer({
          ownerId,
          sessionUserId: session?.user.id ?? null,
          deviceMarkerUserIds,
          hasValidShareLink: true,
        });
      request.share = {
        link,
        open: link.openToken !== null,
        viewer: viewerOf(link.ownerId),
        viewerOf,
        sessionUser: session ? { id: session.user.id, displayName: session.user.name } : null,
      };
    });
    await shared.register(viewRoutes, { db, now, images });
    await shared.register(contributionRoutes, { db, now, openLinkLimiter });
  });
};
