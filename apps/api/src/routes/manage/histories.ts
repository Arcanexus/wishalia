import { type Database, schema } from "@wishalia/db";
import { canSeeHistoryEntry, giftListOf, type SecretState } from "@wishalia/domain";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";

import { revealsOf } from "../../events.js";
import { parse, userId } from "../../http.js";
import { type Origin, originsOf } from "../../origins.js";
import { itemSecret, revealState } from "../../secrets.js";
import type { ManageDeps } from "./index.js";

/** The most items whose history is asked at once: the app asks again for the rest. */
export const MAX_HISTORIES = 500;

export const historiesInput = z.object({ itemIds: z.array(z.uuid()).min(1).max(MAX_HISTORIES) }).strict();

/** A history entry as the owner gets it. */
export interface OwnerHistoryEntry {
  id: number;
  type: string;
  at: string;
  actorId: string | null;
  payload: Record<string, unknown>;
  /** The wish of a frozen list it happened on, that this one goes on from (docs/frozen-lists.md). */
  from?: { itemId: string; listId: string };
}

/**
 * The history of items of the owner, by item id, oldest entry first, in a fixed number of queries
 * whatever the number of items. An item that is not theirs, or deleted, is left out of the answer.
 * Each entry goes through the single anti-spoil rule (canSeeHistoryEntry), with the secret of its
 * own event, or of its item and the list the gift was made on. `sealed: false` leaves every sealed
 * entry out, even once a secret is lifted.
 */
export async function historiesOf(
  db: Database,
  ownerId: string,
  itemIds: readonly string[],
  { at, sealed }: { at: Date; sealed: boolean },
): Promise<Map<string, OwnerHistoryEntry[]>> {
  const rows = await db
    .select({ wish: schema.wishes, list: schema.wishLists })
    .from(schema.wishes)
    .innerJoin(schema.wishLists, eq(schema.wishLists.id, schema.wishes.listId))
    .where(
      and(
        inArray(schema.wishes.id, [...new Set(itemIds)]),
        eq(schema.wishLists.ownerId, ownerId),
        isNull(schema.wishes.deletedAt),
      ),
    );
  const owned = new Map(rows.map((row) => [row.wish.id, row]));
  const found = new Map<string, OwnerHistoryEntry[]>(rows.map((row) => [row.wish.id, []]));
  if (rows.length === 0) return found;

  // A wish that goes on from a frozen list has what happened there too, its gifts among it
  const origins = await originsOf(
    db,
    rows.map((row) => row.wish),
  );
  /** Wish id → the items its entries are for: itself, and those that go on from it. */
  const readers = new Map<string, { itemId: string; from?: Origin }[]>();
  for (const id of owned.keys()) readers.set(id, [{ itemId: id }]);
  for (const [itemId, before] of origins) {
    for (const from of before) readers.set(from.id, [...(readers.get(from.id) ?? []), { itemId, from }]);
  }

  const entries = await db
    .select()
    .from(schema.itemEvents)
    .where(inArray(schema.itemEvents.wishId, [...readers.keys()]))
    .orderBy(asc(schema.itemEvents.at), asc(schema.itemEvents.id));

  const eventIds = [
    ...new Set(
      entries.map((entry) => entry.payload.eventId).filter((id): id is string => typeof id === "string"),
    ),
  ];
  const events = eventIds.length
    ? await db.select().from(schema.events).where(inArray(schema.events.id, eventIds))
    : [];
  const eventsById = new Map(events.map((event) => [event.id, event]));

  // A gift made without an event keeps the secret of the list it was made on, wherever its wish
  // went since (docs/move-copy.md): the list of the link it came through
  const contributionIds = [
    ...new Set(
      entries
        .filter((entry) => entry.visibility === "sealed" && typeof entry.payload.eventId !== "string")
        .map((entry) => entry.payload.contributionId)
        .filter((id): id is string => typeof id === "string"),
    ),
  ];
  /** Contribution id → the list of the link it came through, null without one. */
  const linkLists = new Map<string, string | null>();
  /** Contribution id → when it was made. */
  const givenAt = new Map<string, Date>();
  if (contributionIds.length > 0) {
    const made = await db
      .select({
        id: schema.contributions.id,
        listId: schema.shareLinks.listId,
        createdAt: schema.contributions.createdAt,
      })
      .from(schema.contributions)
      .leftJoin(schema.shareLinks, eq(schema.shareLinks.id, schema.contributions.shareLinkId))
      .where(inArray(schema.contributions.id, contributionIds));
    for (const row of made) {
      linkLists.set(row.id, row.listId);
      givenAt.set(row.id, row.createdAt);
    }
  }
  const lists = new Map(rows.map((row) => [row.list.id, row.list]));
  const otherListIds = [
    ...new Set([...linkLists.values(), ...[...origins.values()].flat().map((origin) => origin.listId)]),
  ].filter((id): id is string => id !== null && !lists.has(id));
  if (otherListIds.length > 0) {
    for (const list of await db
      .select()
      .from(schema.wishLists)
      .where(inArray(schema.wishLists.id, otherListIds))) {
      lists.set(list.id, list);
    }
  }

  // The events of those lists, whose secret also covers the gifts made before it was lifted
  const listEventIds = [...new Set([...lists.values()].map((list) => list.eventId))].filter(
    (id): id is string => id !== null && !eventsById.has(id),
  );
  if (listEventIds.length > 0) {
    for (const event of await db
      .select()
      .from(schema.events)
      .where(inArray(schema.events.id, listEventIds))) {
      eventsById.set(event.id, event);
    }
  }
  // The owner's own secret of each event: lifting it is per person (docs/events.md)
  const reveals = await revealsOf(db, [...eventsById.keys()], [ownerId]);

  for (const entry of entries) {
    if (entry.visibility === "sealed" && !sealed) continue;
    for (const { itemId, from } of readers.get(entry.wishId) ?? []) {
      const row = owned.get(itemId);
      // Deleted where it was, the wish still goes on here
      if (!row || (from && entry.type === "deleted")) continue;
      const { eventId } = entry.payload;
      let state: SecretState;
      if (typeof eventId === "string") {
        const event = eventsById.get(eventId);
        // An event that cannot be found keeps its secret
        state = event
          ? revealState(event, ownerId, reveals)
          : { eventDate: "9999-12-31", revealDelayDays: 0, revealedAt: null };
      } else {
        // A contribution without an event: its item and the list it was made on keep the secret
        const contributionId = String(entry.payload.contributionId);
        const made = giftListOf(linkLists.get(contributionId), from?.listId ?? row.list.id);
        const given = givenAt.get(contributionId);
        state = itemSecret(
          row.wish,
          lists.get(made) ?? row.list,
          given && { givenAt: given, events: eventsById, reveals },
        );
      }
      if (!canSeeHistoryEntry(entry.visibility, "owner", state, at)) continue;
      found.get(itemId)?.push({
        id: entry.id,
        type: entry.type,
        at: entry.at.toISOString(),
        actorId: entry.actorId,
        payload: entry.payload,
        ...(from ? { from: { itemId: from.id, listId: from.listId } } : {}),
      });
    }
  }
  return found;
}

/**
 * The histories of several items in one call, for the pages that show who gave what on a whole
 * list or event. A POST that writes nothing: the ids of a long list do not fit in an address.
 * Never on the REST API v1, which has the history of one item only.
 */
export const historyRoutes: FastifyPluginAsync<ManageDeps> = async (app, { db, now }) => {
  app.post("/items/histories", async (request) => {
    const { itemIds } = parse(historiesInput, request.body);
    return Object.fromEntries(await historiesOf(db, userId(request), itemIds, { at: now(), sealed: true }));
  });
};
