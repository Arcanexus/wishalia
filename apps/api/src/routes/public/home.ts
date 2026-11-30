import { type Database, schema } from "@wishalia/db";
import { matchesSearch, MAX_SEARCH_RESULTS, searchWords } from "@wishalia/domain";
import { and, asc, count, desc, eq, gte, isNotNull, isNull, ne } from "drizzle-orm";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";

import type { Auth } from "../../auth/auth.js";
import { toHeaders } from "../../auth/fastify.js";
import { parse } from "../../http.js";
import { listPictureOf, type Images } from "../../images.js";
import { SHARE_PATH } from "../manage/lists.js";

/** The most public lists (and events) searched at once: a family's instance has far fewer. */
const SEARCHED_LISTS = 500;

const homeQuery = z.object({ q: z.string().max(200).optional() });

/**
 * The home page of the public host: who is signed in, the public lists (« Trouver une
 * liste ») and the public events to come. A private list is never here, whatever is searched: only the lists their owner made
 * public, not archived, with their open link. Each result gives the owner's name, the list's name
 * and picture, how many wishes are open, and the address of its open link: never anything about a gift.
 */
export const homeRoutes: FastifyPluginAsync<{
  auth: Auth;
  db: Database;
  images: Images | null;
  now: () => Date;
}> = async (app, { auth, db, images, now }) => {
  app.get("/home", async (request, reply) => {
    const { q = "" } = parse(homeQuery, request.query);
    const words = searchWords(q);
    const session = await auth.api.getSession({ headers: toHeaders(request) });

    const rows = await db
      .select({
        name: schema.wishLists.name,
        icon: schema.wishLists.icon,
        imageKey: schema.wishLists.imageKey,
        ownerName: schema.users.displayName,
        token: schema.shareLinks.openToken,
        address: schema.shareAddresses.address,
        createdAt: schema.wishLists.createdAt,
        items: count(schema.wishes.id),
      })
      .from(schema.wishLists)
      .innerJoin(schema.users, eq(schema.users.id, schema.wishLists.ownerId))
      .innerJoin(
        schema.shareLinks,
        and(
          eq(schema.shareLinks.listId, schema.wishLists.id),
          isNotNull(schema.shareLinks.openToken),
          isNull(schema.shareLinks.revokedAt),
        ),
      )
      // Its readable address (docs/addresses.md), the one the home page then gives
      .leftJoin(
        schema.shareAddresses,
        and(
          eq(schema.shareAddresses.shareLinkId, schema.shareLinks.id),
          isNull(schema.shareAddresses.releasedAt),
        ),
      )
      .leftJoin(
        schema.wishes,
        // A series counts by its volumes (docs/series.md)
        and(
          eq(schema.wishes.listId, schema.wishLists.id),
          eq(schema.wishes.status, "open"),
          ne(schema.wishes.kind, "series"),
        ),
      )
      .where(and(eq(schema.wishLists.visibility, "public"), isNull(schema.wishLists.archivedAt)))
      .groupBy(
        schema.wishLists.id,
        schema.users.displayName,
        schema.shareLinks.openToken,
        schema.shareAddresses.address,
      )
      .orderBy(desc(schema.wishLists.createdAt))
      .limit(SEARCHED_LISTS);

    const found = rows.filter((row) => !words || matchesSearch(words, [row.ownerName, row.name]));

    // The public events to come (docs/events.md): their open link, never anything about a gift
    const today = now().toISOString().slice(0, 10);
    const eventRows = await db
      .select({
        id: schema.events.id,
        name: schema.events.name,
        kind: schema.events.kind,
        date: schema.events.date,
        organizerName: schema.users.displayName,
        token: schema.shareLinks.openToken,
        address: schema.shareAddresses.address,
      })
      .from(schema.events)
      .innerJoin(schema.users, eq(schema.users.id, schema.events.ownerId))
      .innerJoin(
        schema.shareLinks,
        and(
          eq(schema.shareLinks.eventId, schema.events.id),
          isNotNull(schema.shareLinks.openToken),
          isNull(schema.shareLinks.revokedAt),
        ),
      )
      .leftJoin(
        schema.shareAddresses,
        and(
          eq(schema.shareAddresses.shareLinkId, schema.shareLinks.id),
          isNull(schema.shareAddresses.releasedAt),
        ),
      )
      .where(and(eq(schema.events.visibility, "public"), gte(schema.events.date, today)))
      .orderBy(asc(schema.events.date))
      .limit(SEARCHED_LISTS);
    const foundEvents = eventRows.filter(
      (row) => !words || matchesSearch(words, [row.organizerName, row.name]),
    );
    // Who is signed in changes the page: never in a shared cache
    reply.header("cache-control", "private, no-store");
    return {
      me: session ? { displayName: session.user.name } : null,
      query: words ? q.trim().slice(0, 80) : "",
      lists: found.slice(0, MAX_SEARCH_RESULTS).map((row) => ({
        name: row.name,
        ownerName: row.ownerName,
        itemCount: row.items,
        // Its icon or the owner's image (signed thumbnails only)
        ...listPictureOf(images, row),
        path: row.address ? `/${row.address}` : `${SHARE_PATH}${row.token}`,
      })),
      events: foundEvents.slice(0, MAX_SEARCH_RESULTS).map((row) => ({
        name: row.name,
        kind: row.kind,
        date: row.date,
        organizerName: row.organizerName,
        path: row.address ? `/${row.address}` : `${SHARE_PATH}${row.token}`,
      })),
      more: found.length > MAX_SEARCH_RESULTS || foundEvents.length > MAX_SEARCH_RESULTS,
    };
  });
};
