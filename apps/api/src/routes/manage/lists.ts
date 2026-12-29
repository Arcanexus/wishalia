import { type Database, schema } from "@wishalia/db";
import { LIST_ICONS, mergedOrder } from "@wishalia/domain";
import { and, asc, count, eq, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";

import {
  ADDRESS_CHANGES_PER_MINUTE,
  addressFields,
  addressInput,
  addressQuery,
  currentAddresses,
  removeAddress,
  restoreAddresses,
  setAddress,
} from "../../addresses.js";
import { listEventsOf, membershipOf, setListEvent } from "../../events.js";
import { first, HttpError, notFound, parse, userId } from "../../http.js";
import { frozenBy, refuseFrozen, refuseOver } from "../../frozen.js";
import type { Tx } from "../../history.js";
import { imagesOf, listPictureOf, removeInBackground } from "../../images.js";
import { createList, newListInput } from "../../new-list.js";
import { isTransferred, wishLinksOf } from "../../origins.js";
import { deleteItems } from "../../removal.js";
import { createRateLimiter } from "../../rate-limit.js";
import { hashToken, newToken } from "../../tokens.js";
import type { ListDeps } from "./index.js";
import { listImageRoutes } from "./list-images.js";
import { type OpenLink, ownerItem, ownerList } from "./serialize.js";

/** A new list, for an event or none (docs/events.md). */
export const listInput = newListInput;
export const listPatch = z
  .object({
    name: z.string().trim().min(1).max(100),
    position: z.number().int().min(0),
    archived: z.boolean(),
    /** Forced on everyone who opens the list; null lets each person's theme apply. */
    theme: z.enum(["neutral", "christmas"]).nullable(),
    /** How the secret of the contributions without an event lifts (frozen once lifted). */
    revealMode: z.enum(["received", "manual"]),
    /** Private: share links only. Public: the home page's search finds it, anyone may take part. */
    visibility: z.enum(["private", "public"]),
    /**
     * The icon shown next to its name (docs/list-pictures.md); null shows the default one.
     * Choosing one removes the image the owner had sent.
     */
    icon: z.enum(LIST_ICONS).nullable(),
    /**
     * The event the list is for (docs/events.md), one its owner organises or joined; null takes
     * it out. Its day becomes the list's end date.
     */
    eventId: z.uuid().nullable(),
  })
  .partial()
  .strict();
/** What a frozen list may still be told (docs/frozen-lists.md). */
const KEPT_WHEN_FROZEN = new Set(["archived", "position"]);
export const idParams = z.object({ listId: z.uuid() });
/** `?archived=true` gives the archived lists, to restore or delete them. */
const listsQuery = z.object({ archived: z.enum(["true", "false"]).optional() });

/** A list of the owner that is not deleted: a deleted list answers 404 everywhere. */
export const ownedList = (listId: string, ownerId: string) =>
  and(
    eq(schema.wishLists.id, listId),
    eq(schema.wishLists.ownerId, ownerId),
    isNull(schema.wishLists.deletedAt),
  );
/** The list's open items, every one of them, in their new order. */
export const orderInput = z.object({ itemIds: z.array(z.uuid()).min(1).max(1000) }).strict();

/** Who an open link is for, as the guests' page greets them. */
export const OPEN_LINK_AUDIENCE = "tout le monde";

/** Where a guest opens a share link: the public host, then the token. */
export const SHARE_PATH = "/s/";

const openLinkOf = (listId: string) =>
  and(
    eq(schema.shareLinks.listId, listId),
    isNotNull(schema.shareLinks.openToken),
    isNull(schema.shareLinks.revokedAt),
  );

/**
 * Turns a list public or private. Public: it gets an open link, the address the home page's
 * search gives (kept if it has one). Private: its open link is revoked, so that the address stops
 * working at once; the links per guest or group are left as they are.
 */
async function setVisibility(
  tx: Tx,
  list: { id: string; ownerId: string },
  visibility: "private" | "public",
  at: Date,
) {
  if (visibility === "private") {
    await tx.update(schema.shareLinks).set({ revokedAt: at }).where(openLinkOf(list.id));
    return;
  }
  const [open] = await tx
    .select({ id: schema.shareLinks.id })
    .from(schema.shareLinks)
    .where(openLinkOf(list.id));
  if (open) return;
  const token = newToken();
  const created = first(
    await tx
      .insert(schema.shareLinks)
      .values({
        ownerId: list.ownerId,
        tokenHash: hashToken(token),
        openToken: token,
        scope: "list",
        listId: list.id,
        audience: OPEN_LINK_AUDIENCE,
      })
      .returning({ id: schema.shareLinks.id }),
  );
  // Public again: the readable addresses it had come back with it (docs/addresses.md), since a
  // private list's open link is revoked but keeps its addresses
  const former = await tx
    .select({ id: schema.shareLinks.id })
    .from(schema.shareLinks)
    .where(and(eq(schema.shareLinks.listId, list.id), isNotNull(schema.shareLinks.openToken)));
  await restoreAddresses(
    tx,
    { id: created.id, ownerId: list.ownerId, listId: list.id, eventId: null },
    former.map((row) => row.id),
    at,
  );
}

/** List id → its open link, for the public lists among them: its address, and its readable ones. */
export async function openUrlsOf(db: Database, publicOrigin: string, listIds: string[]) {
  const urls = new Map<string, OpenLink>();
  if (listIds.length === 0) return urls;
  const rows = await db
    .select({
      id: schema.shareLinks.id,
      listId: schema.shareLinks.listId,
      token: schema.shareLinks.openToken,
    })
    .from(schema.shareLinks)
    .where(
      and(
        inArray(schema.shareLinks.listId, listIds),
        isNotNull(schema.shareLinks.openToken),
        isNull(schema.shareLinks.revokedAt),
      ),
    );
  const addresses = await currentAddresses(
    db,
    rows.map((row) => row.id),
  );
  for (const row of rows) {
    if (!row.listId || !row.token) continue;
    urls.set(row.listId, {
      url: new URL(`${SHARE_PATH}${row.token}`, publicOrigin).toString(),
      ...addressFields(publicOrigin, addresses.get(row.id)),
    });
  }
  return urls;
}

export const listRoutes: FastifyPluginAsync<ListDeps> = async (app, { db, now, images, publicOrigin }) => {
  await app.register(listImageRoutes, { db, now, images, publicOrigin });
  const picture = (row: { icon: string | null; imageKey: string | null }) => listPictureOf(images, row);
  /** A list as its owner sees it, with its event (docs/events.md). */
  const describeList = async (row: typeof schema.wishLists.$inferSelect, open: OpenLink | null) => {
    const events = await listEventsOf(db, [row.eventId]);
    return ownerList(row, 0, open, picture(row), (row.eventId && events.get(row.eventId)) || null, now());
  };

  const openUrls = (listIds: string[]) => openUrlsOf(db, publicOrigin, listIds);
  const addressLimiter = createRateLimiter(ADDRESS_CHANGES_PER_MINUTE);

  /**
   * The owner's lists, in their order, with the number of open items (the volumes of an open
   * series count one by one, the series itself does not, nor a wish transferred since); with `?archived=true`, the
   * archived ones instead (never the deleted ones).
   */
  app.get("/lists", async (request) => {
    const ownerId = userId(request);
    const { archived } = parse(listsQuery, request.query);
    const rows = await db
      .select({
        list: schema.wishLists,
        items: count(schema.wishes.id),
        transferred: sql<number>`(count(${schema.wishes.id}) FILTER (WHERE ${isTransferred}))::int`,
      })
      .from(schema.wishLists)
      .leftJoin(
        schema.wishes,
        and(
          eq(schema.wishes.listId, schema.wishLists.id),
          eq(schema.wishes.status, "open"),
          ne(schema.wishes.kind, "series"),
          // A volume counts while its series is open (docs/series.md)
          sql`(${schema.wishes.parentId} IS NULL OR EXISTS (SELECT 1 FROM "wishes" AS "series" WHERE "series"."id" = ${schema.wishes.parentId} AND "series"."status" = 'open'))`,
        ),
      )
      .where(
        and(
          eq(schema.wishLists.ownerId, ownerId),
          archived === "true"
            ? and(isNotNull(schema.wishLists.archivedAt), isNull(schema.wishLists.deletedAt))
            : isNull(schema.wishLists.archivedAt),
        ),
      )
      .groupBy(schema.wishLists.id)
      .orderBy(asc(schema.wishLists.position), asc(schema.wishLists.createdAt));
    const [urls, events] = await Promise.all([
      openUrls(rows.filter((row) => row.list.visibility === "public").map((row) => row.list.id)),
      listEventsOf(
        db,
        rows.map((row) => row.list.eventId),
      ),
    ]);
    return rows.map((row) => {
      const event = (row.list.eventId && events.get(row.list.eventId)) || null;
      // Those transferred are only kept for the record, but on a frozen list, where they all are
      const items = frozenBy(event, now()) ? row.items : row.items - row.transferred;
      return ownerList(row.list, items, urls.get(row.list.id) ?? null, picture(row.list), event, now());
    });
  });

  /** A new list, last of the owner's, for an event of theirs, a new one or none. */
  app.post("/lists", async (request, reply) => {
    const input = parse(listInput, request.body);
    const ownerId = userId(request);
    const { list, event } = await db.transaction((tx) => createList(tx, ownerId, input, now()));
    return reply.status(201).send(ownerList(list, 0, null, picture(list), event, now()));
  });

  app.patch("/lists/:listId", async (request) => {
    const { listId } = parse(idParams, request.params);
    const patch = parse(listPatch, request.body);
    const mine = ownedList(listId, userId(request));
    if (patch.revealMode !== undefined) {
      const [before] = await db.select().from(schema.wishLists).where(mine);
      if (!before) throw notFound();
      if (before.revealedAt && patch.revealMode !== before.revealMode) {
        throw new HttpError(409, "secret_already_lifted");
      }
    }
    let replaced: string | null = null;
    const me = userId(request);
    const list = await db.transaction(async (tx) => {
      // A frozen list is only archived, restored or put elsewhere among the others
      if (
        Object.entries(patch).some(([field, value]) => value !== undefined && !KEPT_WHEN_FROZEN.has(field))
      ) {
        const [own] = await tx.select({ id: schema.wishLists.id }).from(schema.wishLists).where(mine);
        if (!own) throw notFound();
        await refuseFrozen(tx, own.id, now());
      }
      // Only into an event of its owner's, organised or joined (404 otherwise, like a missing one)
      const joined = patch.eventId ? await membershipOf(tx, me, patch.eventId) : null;
      if (patch.eventId !== undefined) {
        const [before] = await tx.select().from(schema.wishLists).where(mine).for("update");
        if (!before) throw notFound();
        // An event that is over takes no list (docs/frozen-lists.md)
        if (joined && before.eventId !== patch.eventId) refuseOver(joined.event, now());
        await setListEvent(tx, before, patch.eventId, me, now());
      }
      // An icon chosen takes the place of the image the owner had sent: its file goes
      if (patch.icon !== undefined) {
        const [before] = await tx
          .select({ imageKey: schema.wishLists.imageKey })
          .from(schema.wishLists)
          .where(mine)
          .for("update");
        replaced = before?.imageKey ?? null;
      }
      const [row] = await tx
        .update(schema.wishLists)
        .set({
          ...(patch.icon !== undefined ? { icon: patch.icon, imageKey: null } : {}),
          ...(patch.name !== undefined ? { name: patch.name } : {}),
          ...(patch.position !== undefined ? { position: patch.position } : {}),
          ...(patch.archived !== undefined ? { archivedAt: patch.archived ? now() : null } : {}),
          ...(patch.theme !== undefined ? { theme: patch.theme } : {}),
          ...(patch.revealMode !== undefined ? { revealMode: patch.revealMode } : {}),
          ...(patch.visibility !== undefined ? { visibility: patch.visibility } : {}),
          // Set by setListEvent above, with its history: written again so that the update is never empty
          ...(patch.eventId !== undefined ? { eventId: patch.eventId } : {}),
        })
        .where(mine)
        .returning();
      if (row && patch.visibility !== undefined) await setVisibility(tx, row, patch.visibility, now());
      return row;
    });
    if (!list) throw notFound();
    if (replaced && images) await images.storage.delete(replaced).catch(() => undefined);
    const urls = list.visibility === "public" ? await openUrls([list.id]) : new Map<string, OpenLink>();
    return describeList(list, urls.get(list.id) ?? null);
  });

  /**
   * Puts the list's open items in a new order (drag and drop); a series moves as one, its volumes
   * keep their own order (PUT /items/:id/order). The app saves in the background, so the order may
   * be a moment behind (docs/management-app.md, « Order »): an id that is no longer an open item
   * of the list is left out, an open item it does not name stays in front (mergedOrder). An id
   * given twice is refused (400). No history: the order says nothing about a gift.
   */
  app.put("/lists/:listId/order", async (request, reply) => {
    const { listId } = parse(idParams, request.params);
    const { itemIds } = parse(orderInput, request.body);
    await db.transaction(async (tx) => {
      const [list] = await tx
        .select({ id: schema.wishLists.id })
        .from(schema.wishLists)
        .where(ownedList(listId, userId(request)));
      if (!list) throw notFound();
      await refuseFrozen(tx, listId, now());
      const open = await tx
        .select({ id: schema.wishes.id })
        .from(schema.wishes)
        .where(
          and(
            eq(schema.wishes.listId, listId),
            eq(schema.wishes.status, "open"),
            isNull(schema.wishes.parentId),
            isNull(schema.wishes.deletedAt),
          ),
        )
        .orderBy(asc(schema.wishes.position), asc(schema.wishes.createdAt));
      const order = mergedOrder(
        itemIds,
        open.map((row) => row.id),
      );
      if (!order) throw new HttpError(400, "invalid_request");
      for (const [position, id] of order.entries()) {
        await tx.update(schema.wishes).set({ position }).where(eq(schema.wishes.id, id));
      }
    });
    return reply.code(204).send();
  });

  /**
   * Lifts the secret of the contributions made without an event to the list's items, in `manual`
   * mode: from then on the owner sees who gave what. Final, and possible whenever they decide.
   */
  app.post("/lists/:listId/reveal", async (request) => {
    const { listId } = parse(idParams, request.params);
    const mine = ownedList(listId, userId(request));
    const [list] = await db.select().from(schema.wishLists).where(mine);
    if (!list) throw notFound();
    if (list.revealMode !== "manual") throw new HttpError(409, "reveal_on_received");
    const urls = list.visibility === "public" ? await openUrls([list.id]) : new Map<string, OpenLink>();
    if (list.revealedAt) return describeList(list, urls.get(list.id) ?? null);
    const row = first(await db.update(schema.wishLists).set({ revealedAt: now() }).where(mine).returning());
    return describeList(row, urls.get(row.id) ?? null);
  });

  /**
   * The items of a list, open ones first in their order, then received and archived ones. The
   * volumes of a series come too, each with its parentId: the app shows them inside their series.
   */
  /**
   * The readable address of a public list's open link (docs/addresses.md): « /livres-de-lea » on
   * the public host, one more or in the place of another. Only while the list is public; they come
   * back with the list when it turns public again.
   */
  app.put("/lists/:listId/address", async (request) => {
    const { listId } = parse(idParams, request.params);
    const input = parse(addressInput, request.body);
    const ownerId = userId(request);
    const at = now();
    if (!addressLimiter.hit(ownerId, at).allowed) throw new HttpError(429, "rate_limited");
    const list = await db.transaction(async (tx) => {
      const [row] = await tx.select().from(schema.wishLists).where(ownedList(listId, ownerId));
      if (!row) throw notFound();
      await refuseFrozen(tx, listId, at);
      const [open] = await tx
        .select({ id: schema.shareLinks.id })
        .from(schema.shareLinks)
        .where(openLinkOf(listId));
      if (row.visibility !== "public" || !open) throw new HttpError(409, "list_not_public");
      await setAddress(tx, { id: open.id, ownerId, listId, eventId: null }, input, at);
      return row;
    });
    const urls = await openUrls([list.id]);
    return describeList(list, urls.get(list.id) ?? null);
  });

  /** Without the address named, or without any: the open link keeps working by its long address. */
  app.delete("/lists/:listId/address", async (request) => {
    const { listId } = parse(idParams, request.params);
    const { address } = parse(addressQuery, request.query);
    const [list] = await db
      .select()
      .from(schema.wishLists)
      .where(ownedList(listId, userId(request)));
    if (!list) throw notFound();
    await refuseFrozen(db, listId, now());
    const open = await db
      .select({ id: schema.shareLinks.id })
      .from(schema.shareLinks)
      .where(and(eq(schema.shareLinks.listId, listId), isNotNull(schema.shareLinks.openToken)));
    await removeAddress(
      db,
      open.map((row) => row.id),
      address,
      now(),
    );
    const urls = list.visibility === "public" ? await openUrls([list.id]) : new Map<string, OpenLink>();
    return describeList(list, urls.get(list.id) ?? null);
  });

  app.get("/lists/:listId/items", async (request) => {
    const { listId } = parse(idParams, request.params);
    const [list] = await db
      .select({ id: schema.wishLists.id })
      .from(schema.wishLists)
      .where(ownedList(listId, userId(request)));
    if (!list) throw notFound();
    const rows = await db
      .select()
      .from(schema.wishes)
      .where(and(eq(schema.wishes.listId, listId), isNull(schema.wishes.deletedAt)))
      .orderBy(
        sql`CASE ${schema.wishes.status} WHEN 'open' THEN 0 WHEN 'received' THEN 1 ELSE 2 END`,
        asc(schema.wishes.position),
        asc(schema.wishes.createdAt),
      );
    const [pictures, links] = await Promise.all([imagesOf(db, images, rows), wishLinksOf(db, rows)]);
    return rows.map((row) => ({
      ...ownerItem(row, pictures.get(row.id) ?? null),
      /** The wish it was copied or goes on from, and the one it goes on with (docs/frozen-lists.md). */
      origin: links.origins.get(row.id) ?? null,
      continuedIn: links.continuations.get(row.id) ?? null,
    }));
  });

  /**
   * Deletes a list for good (docs/archive-delete.md), archived or not: it and every one of its
   * items leave every screen and API, its share links stop working, and the gifts still pledged
   * to its items are cancelled (their guests are told). Always allowed, whatever was given: saying
   * no would give a gift away (anti-spoil). Deleting twice answers 404.
   */
  app.delete("/lists/:listId", async (request, reply) => {
    const { listId } = parse(idParams, request.params);
    const ownerId = userId(request);
    const at = now();
    const files = await db.transaction(async (tx) => {
      const [before] = await tx
        .select({ imageKey: schema.wishLists.imageKey })
        .from(schema.wishLists)
        .where(ownedList(listId, ownerId))
        .for("update");
      const [list] = await tx
        .update(schema.wishLists)
        .set({
          deletedAt: at,
          archivedAt: sql`coalesce(${schema.wishLists.archivedAt}, ${at.toISOString()}::timestamptz)`,
          imageKey: null,
        })
        .where(ownedList(listId, ownerId))
        .returning({ id: schema.wishLists.id });
      if (!list) throw notFound();
      // Its own image goes with it (read before the row forgets it)
      const listImage = before?.imageKey ?? null;
      await tx
        .update(schema.shareLinks)
        .set({ revokedAt: at })
        .where(and(eq(schema.shareLinks.listId, listId), isNull(schema.shareLinks.revokedAt)));
      // Their readable addresses stop too, held for the owner a while (docs/addresses.md)
      await tx
        .update(schema.shareAddresses)
        .set({ releasedAt: at })
        .where(
          and(
            inArray(
              schema.shareAddresses.shareLinkId,
              tx
                .select({ id: schema.shareLinks.id })
                .from(schema.shareLinks)
                .where(eq(schema.shareLinks.listId, listId)),
            ),
            isNull(schema.shareAddresses.releasedAt),
          ),
        );
      const items = await tx
        .select({ id: schema.wishes.id })
        .from(schema.wishes)
        .where(and(eq(schema.wishes.listId, listId), isNull(schema.wishes.deletedAt)));
      const itemFiles = await deleteItems(
        tx,
        items.map((item) => item.id),
        ownerId,
        at,
        { listId },
      );
      return listImage ? [...itemFiles, listImage] : itemFiles;
    });
    // The files go after the answer: the person does not wait for the bucket
    void removeInBackground(images, files, request.log);
    return reply.code(204).send();
  });
};
