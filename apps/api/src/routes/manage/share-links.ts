import { schema } from "@wishalia/db";
import { isShareLinkActive } from "@wishalia/domain";
import { and, desc, eq, isNull } from "drizzle-orm";
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";

import {
  ADDRESS_CHANGES_PER_MINUTE,
  addressFields,
  addressInput,
  addressQuery,
  currentAddresses,
  releaseAddress,
  removeAddress,
  setAddress,
} from "../../addresses.js";
import { membershipOf } from "../../events.js";
import { refuseFrozen, refuseOver } from "../../frozen.js";
import { first, HttpError, notFound, parse, userId } from "../../http.js";
import { createRateLimiter } from "../../rate-limit.js";
import {
  deviceMarkerCookieName,
  deviceMarkerSetCookie,
  hashToken,
  newToken,
  readCookie,
  readDeviceMarker,
  writeDeviceMarker,
} from "../../tokens.js";
import type { ShareDeps } from "./index.js";
import { SHARE_PATH } from "./lists.js";

type ShareLinkRow = typeof schema.shareLinks.$inferSelect;

const shareLinkInput = z.discriminatedUnion("scope", [
  z.object({
    scope: z.literal("list"),
    listId: z.uuid(),
    audience: z.string().trim().min(1).max(60),
    expiresAt: z.iso.datetime({ offset: true }).nullable().default(null),
  }),
  z.object({
    scope: z.literal("event"),
    eventId: z.uuid(),
    audience: z.string().trim().min(1).max(60),
    expiresAt: z.iso.datetime({ offset: true }).nullable().default(null),
  }),
]);
const shareLinkParams = z.object({ shareLinkId: z.uuid() });

/**
 * A share link as its owner sees it. The token is never stored, so never listed again; its
 * readable addresses (docs/addresses.md) are, since they are meant to be read.
 */
function ownerShareLink(row: ShareLinkRow, now: Date, addresses: string[] | undefined, publicOrigin: string) {
  return {
    id: row.id,
    scope: row.scope,
    listId: row.listId,
    eventId: row.eventId,
    audience: row.audience,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
    active: isShareLinkActive(row, now),
    createdAt: row.createdAt.toISOString(),
    ...addressFields(publicOrigin, addresses),
  };
}

/**
 * Routes of the share links, per guest or per group (spec §3): « Lien pour Mamie », « Les
 * cousins ». Creating a link, or saying it was copied, puts the device marker on the owner's
 * device, so that the public view recognises them even without a session.
 */
export const shareLinkRoutes: FastifyPluginAsync<ShareDeps> = async (app, { config, db, now, secret }) => {
  const origin = config.PUBLIC_ORIGIN;
  const addressLimiter = createRateLimiter(ADDRESS_CHANGES_PER_MINUTE);
  const markDevice = (request: FastifyRequest, reply: FastifyReply) => {
    const existing = readDeviceMarker(
      secret,
      readCookie(request.headers.cookie, deviceMarkerCookieName(config)),
    );
    reply.header(
      "set-cookie",
      deviceMarkerSetCookie(config, writeDeviceMarker(secret, existing, userId(request))),
    );
  };

  app.get("/share-links", async (request) => {
    const rows = await db
      .select()
      .from(schema.shareLinks)
      // The open links of the public lists are the lists' own: their setting turns them on and off
      .where(and(eq(schema.shareLinks.ownerId, userId(request)), isNull(schema.shareLinks.openToken)))
      .orderBy(desc(schema.shareLinks.createdAt));
    const at = now();
    const addresses = await currentAddresses(
      db,
      rows.map((row) => row.id),
    );
    return rows.map((row) => ownerShareLink(row, at, addresses.get(row.id), origin));
  });

  /** The token is in the answer, once: the owner copies or sends the URL. */
  app.post("/share-links", async (request, reply) => {
    const input = parse(shareLinkInput, request.body);
    const ownerId = userId(request);
    const at = now();
    const expiresAt = input.expiresAt === null ? null : new Date(input.expiresAt);
    if (expiresAt && expiresAt.getTime() <= at.getTime()) {
      throw new HttpError(400, "invalid_request", {
        issues: [{ path: "expiresAt", message: "must be in the future" }],
      });
    }
    if (input.scope === "list") {
      const [list] = await db
        .select({ id: schema.wishLists.id })
        .from(schema.wishLists)
        .where(
          and(
            eq(schema.wishLists.id, input.listId),
            eq(schema.wishLists.ownerId, ownerId),
            isNull(schema.wishLists.deletedAt),
          ),
        );
      if (!list) throw notFound();
      await refuseFrozen(db, list.id, at);
    } else {
      // Any of the event's people may share it: the link shows everyone's lists (docs/events.md)
      const { event } = await membershipOf(db, ownerId, input.eventId);
      // Over, it takes no new gift: the links it has keep showing it (docs/frozen-lists.md)
      refuseOver(event, at);
    }
    const token = newToken();
    const row = first(
      await db
        .insert(schema.shareLinks)
        .values({
          ownerId,
          tokenHash: hashToken(token),
          scope: input.scope,
          listId: input.scope === "list" ? input.listId : null,
          eventId: input.scope === "event" ? input.eventId : null,
          audience: input.audience,
          expiresAt,
        })
        .returning(),
    );
    markDevice(request, reply);
    return reply.status(201).send({
      ...ownerShareLink(row, at, [], origin),
      token,
      url: new URL(`${SHARE_PATH}${token}`, config.PUBLIC_ORIGIN).toString(),
    });
  });

  /** Revoking is final and idempotent: the guest's link then answers like an unknown one. */
  app.post("/share-links/:shareLinkId/revoke", async (request) => {
    const { shareLinkId } = parse(shareLinkParams, request.params);
    const ownerId = userId(request);
    const at = now();
    const mine = and(
      eq(schema.shareLinks.id, shareLinkId),
      eq(schema.shareLinks.ownerId, ownerId),
      isNull(schema.shareLinks.openToken),
    );
    const row = await db.transaction(async (tx) => {
      const revoked = await tx
        .update(schema.shareLinks)
        .set({ revokedAt: at })
        .where(and(mine, isNull(schema.shareLinks.revokedAt)))
        .returning({ id: schema.shareLinks.id });
      // Its readable addresses stop with it, held for the owner a while (docs/addresses.md)
      if (revoked[0]) await releaseAddress(tx, revoked[0].id, at);
      const [found] = await tx.select().from(schema.shareLinks).where(mine);
      return found;
    });
    if (!row) throw notFound();
    return ownerShareLink(row, at, [], origin);
  });

  /** The link of the owner that is still active, for its address; anything else is a 404. */
  const activeLink = async (request: FastifyRequest) => {
    const { shareLinkId } = parse(shareLinkParams, request.params);
    const [row] = await db
      .select()
      .from(schema.shareLinks)
      .where(
        and(
          eq(schema.shareLinks.id, shareLinkId),
          eq(schema.shareLinks.ownerId, userId(request)),
          isNull(schema.shareLinks.openToken),
        ),
      );
    if (!row || !isShareLinkActive(row, now())) throw notFound();
    return row;
  };

  const describeLink = async (row: ShareLinkRow, at: Date) =>
    ownerShareLink(row, at, (await currentAddresses(db, [row.id])).get(row.id), origin);

  /** Refuses (409) what only a list or an event that still takes gifts gets: a new way in. */
  const refuseEnded = async (link: ShareLinkRow, at: Date) => {
    if (link.listId) await refuseFrozen(db, link.listId, at);
    if (link.eventId) refuseOver((await membershipOf(db, link.ownerId, link.eventId)).event, at);
  };

  /**
   * A new long address for a link whose own was lost: only its hash is kept, so it cannot be shown
   * again. Same link: for the same people, until the same day, with its readable address and every
   * gift made through it. The former long address stops working. The answer carries the new one, once.
   */
  app.post("/share-links/:shareLinkId/renew", async (request, reply) => {
    const link = await activeLink(request);
    const at = now();
    await refuseEnded(link, at);
    const token = newToken();
    const [row] = await db
      .update(schema.shareLinks)
      .set({ tokenHash: hashToken(token) })
      // Revoked meanwhile: it stays so
      .where(and(eq(schema.shareLinks.id, link.id), isNull(schema.shareLinks.revokedAt)))
      .returning();
    if (!row) throw notFound();
    markDevice(request, reply);
    return {
      ...(await describeLink(row, at)),
      token,
      url: new URL(`${SHARE_PATH}${token}`, config.PUBLIC_ORIGIN).toString(),
    };
  });

  /**
   * A readable address for the link (docs/addresses.md): « /noel-de-lea » opens what the link
   * opens. One more, or in the place of another, which then leads to it for a while.
   */
  app.put("/share-links/:shareLinkId/address", async (request) => {
    const input = parse(addressInput, request.body);
    const at = now();
    if (!addressLimiter.hit(userId(request), at).allowed) throw new HttpError(429, "rate_limited");
    const link = await activeLink(request);
    await refuseEnded(link, at);
    await db.transaction((tx) => setAddress(tx, link, input, at));
    return describeLink(link, at);
  });

  /** Without the address named, or without any: the link keeps working by its long address. */
  app.delete("/share-links/:shareLinkId/address", async (request) => {
    const { address } = parse(addressQuery, request.query);
    const link = await activeLink(request);
    const at = now();
    await removeAddress(db, [link.id], address, at);
    return describeLink(link, at);
  });

  /** The owner copied a link from the app: mark this device too (spec §3, owner detection). */
  app.post("/device-marker", async (request, reply) => {
    markDevice(request, reply);
    return reply.status(204).send();
  });
};
