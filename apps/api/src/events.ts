import { schema } from "@wishalia/db";
import type { EventMemberSecret, EventRole } from "@wishalia/domain";
import { and, eq, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";

import { addressFields, currentAddresses, type ReadableAddress, restoreAddresses } from "./addresses.js";
import { recordHistory, type Tx } from "./history.js";
import { notFound } from "./http.js";
import { hashToken, newToken } from "./tokens.js";

type EventRow = typeof schema.events.$inferSelect;
type MemberRow = typeof schema.eventMembers.$inferSelect;

/** An event as one of its people sees it: the event, their membership and their role. */
export interface Membership {
  event: EventRow;
  member: MemberRow;
  role: EventRole;
}

/**
 * The event, if this person is one of its people (organiser or joined, and not left); anything
 * else answers 404, like a missing event, so that ids cannot be probed. `left: true` also finds
 * the event of someone who left it, for what they may still do: see it and lift their secret.
 */
export async function membershipOf(
  tx: Tx,
  userId: string,
  eventId: string,
  options: { left?: boolean } = {},
): Promise<Membership> {
  const [row] = await tx
    .select({ event: schema.events, member: schema.eventMembers })
    .from(schema.eventMembers)
    .innerJoin(schema.events, eq(schema.events.id, schema.eventMembers.eventId))
    .where(and(eq(schema.eventMembers.eventId, eventId), eq(schema.eventMembers.userId, userId)));
  if (!row || (row.member.leftAt && !options.left)) throw notFound();
  return { ...row, role: row.event.ownerId === userId ? "organizer" : "member" };
}

/** `${eventId}:${userId}` → that person's secret of that event: their reveal, and whether they left. */
export type Reveals = Map<string, EventMemberSecret>;
export const revealKey = (eventId: string, userId: string) => `${eventId}:${userId}`;

/** Where each of these people stands with the secret of each of these events. */
export async function revealsOf(
  tx: Tx,
  eventIds: readonly string[],
  userIds: readonly string[],
): Promise<Reveals> {
  const reveals: Reveals = new Map();
  if (eventIds.length === 0 || userIds.length === 0) return reveals;
  const rows = await tx
    .select()
    .from(schema.eventMembers)
    .where(
      and(
        inArray(schema.eventMembers.eventId, [...new Set(eventIds)]),
        inArray(schema.eventMembers.userId, [...new Set(userIds)]),
      ),
    );
  for (const row of rows) {
    reveals.set(revealKey(row.eventId, row.userId), { revealedAt: row.revealedAt, leftAt: row.leftAt });
  }
  return reveals;
}

/**
 * What a list says of its event: its name, type and day (the list's end date). Only to the
 * list's owner and to its guests, who already see the event through it.
 */
export interface ListEvent {
  id: string;
  name: string;
  kind: EventRow["kind"];
  date: string;
}

export async function listEventsOf(
  tx: Tx,
  eventIds: readonly (string | null)[],
): Promise<Map<string, ListEvent>> {
  const ids = [...new Set(eventIds.filter((id): id is string => id !== null))];
  const found = new Map<string, ListEvent>();
  if (ids.length === 0) return found;
  const rows = await tx
    .select({
      id: schema.events.id,
      name: schema.events.name,
      kind: schema.events.kind,
      date: schema.events.date,
    })
    .from(schema.events)
    .where(inArray(schema.events.id, ids));
  for (const row of rows) found.set(row.id, row);
  return found;
}

/**
 * The items an event holds, for its pages and links: those it selected (a series brings its
 * volumes elsewhere), and every item of the lists that are for it. Never an archived or deleted
 * item, nor one of an archived list.
 */
export const inEvent = (eventId: string) =>
  and(
    ne(schema.wishes.status, "archived"),
    isNull(schema.wishLists.archivedAt),
    or(
      eq(schema.wishLists.eventId, eventId),
      sql`EXISTS (SELECT 1 FROM ${schema.eventWishes} WHERE ${schema.eventWishes.eventId} = ${eventId} AND ${schema.eventWishes.wishId} = coalesce(${schema.wishes.parentId}, ${schema.wishes.id}))`,
    ),
  );

/**
 * Puts a list into an event, or takes it out (eventId null). Every item of the list follows: its
 * history says so, seen by the owner only (nothing about a gift). The caller checked the person
 * is one of the event's people.
 */
export async function setListEvent(
  tx: Tx,
  list: { id: string; eventId: string | null },
  eventId: string | null,
  actorId: string,
  at: Date,
): Promise<void> {
  if (list.eventId === eventId) return;
  await tx
    .update(schema.wishLists)
    .set({ eventId, eventSince: eventId ? at : null })
    .where(eq(schema.wishLists.id, list.id));
  const items = await tx
    .select({ id: schema.wishes.id })
    .from(schema.wishes)
    .where(and(eq(schema.wishes.listId, list.id), isNull(schema.wishes.deletedAt)));
  const entry = (type: "added_to_event" | "removed_from_event", id: string, event: string) => ({
    wishId: id,
    type,
    actorId,
    payload: { eventId: event, listId: list.id },
    visibility: "owner" as const,
  });
  const before = list.eventId;
  await recordHistory(tx, [
    ...(before ? items.map((item) => entry("removed_from_event", item.id, before)) : []),
    ...(eventId ? items.map((item) => entry("added_to_event", item.id, eventId)) : []),
  ]);
}

/** Who the open link of a public event is for, as the guests' page greets them. */
const OPEN_EVENT_AUDIENCE = "tout le monde";

/** The open link of an event: made when it turns public, revoked when it turns private. */
export const openEventLinkOf = (eventId: string) =>
  and(
    eq(schema.shareLinks.eventId, eventId),
    isNotNull(schema.shareLinks.openToken),
    isNull(schema.shareLinks.revokedAt),
  );

/**
 * Turns an event public or private, like a list (docs/events.md). Public: it gets an open link,
 * the one the home page's search gives, made by its organiser (and its readable addresses come back
 * if it had some). Private: that link is revoked at once; the links of each person stay.
 */
export async function setEventVisibility(
  tx: Tx,
  event: { id: string; ownerId: string },
  visibility: "private" | "public",
  at: Date,
): Promise<void> {
  if (visibility === "private") {
    await tx.update(schema.shareLinks).set({ revokedAt: at }).where(openEventLinkOf(event.id));
    return;
  }
  const [open] = await tx
    .select({ id: schema.shareLinks.id })
    .from(schema.shareLinks)
    .where(openEventLinkOf(event.id));
  if (open) return;
  const token = newToken();
  const [created] = await tx
    .insert(schema.shareLinks)
    .values({
      ownerId: event.ownerId,
      tokenHash: hashToken(token),
      openToken: token,
      scope: "event",
      eventId: event.id,
      audience: OPEN_EVENT_AUDIENCE,
    })
    .returning({ id: schema.shareLinks.id });
  if (!created) return;
  const former = await tx
    .select({ id: schema.shareLinks.id })
    .from(schema.shareLinks)
    .where(and(eq(schema.shareLinks.eventId, event.id), isNotNull(schema.shareLinks.openToken)));
  await restoreAddresses(
    tx,
    { id: created.id, ownerId: event.ownerId, listId: null, eventId: event.id },
    former.map((row) => row.id),
    at,
  );
}

/** A public event's open link: its long address, and its readable ones (docs/addresses.md). */
export interface OpenEventLink {
  url: string;
  address: string | null;
  addressUrl: string | null;
  addresses: ReadableAddress[];
}

/** Event id → its open link, for the public ones among them. */
export async function openEventUrlsOf(
  tx: Tx,
  publicOrigin: string,
  eventIds: readonly string[],
): Promise<Map<string, OpenEventLink>> {
  const urls = new Map<string, OpenEventLink>();
  if (eventIds.length === 0) return urls;
  const rows = await tx
    .select({
      id: schema.shareLinks.id,
      eventId: schema.shareLinks.eventId,
      token: schema.shareLinks.openToken,
    })
    .from(schema.shareLinks)
    .where(
      and(
        inArray(schema.shareLinks.eventId, [...eventIds]),
        isNotNull(schema.shareLinks.openToken),
        isNull(schema.shareLinks.revokedAt),
      ),
    );
  const addresses = await currentAddresses(
    tx,
    rows.map((row) => row.id),
  );
  for (const row of rows) {
    if (!row.eventId || !row.token) continue;
    urls.set(row.eventId, {
      url: new URL(`/s/${row.token}`, publicOrigin).toString(),
      ...addressFields(publicOrigin, addresses.get(row.id)),
    });
  }
  return urls;
}

/**
 * Someone leaves an event (docs/events.md): their lists and the items they chose leave with them
 * (with their history), the links they made for it stop, and their row stays, marked left, so
 * that their secret lifts by hand only. The gifts already made for them stay with the event.
 */
export async function leaveEvent(tx: Tx, eventId: string, userId: string, at: Date): Promise<void> {
  const lists = await tx
    .select({ id: schema.wishLists.id, eventId: schema.wishLists.eventId })
    .from(schema.wishLists)
    .where(and(eq(schema.wishLists.eventId, eventId), eq(schema.wishLists.ownerId, userId)));
  for (const list of lists) await setListEvent(tx, list, null, userId, at);
  const chosen = await tx
    .delete(schema.eventWishes)
    .where(
      and(
        eq(schema.eventWishes.eventId, eventId),
        inArray(
          schema.eventWishes.wishId,
          tx
            .select({ id: schema.wishes.id })
            .from(schema.wishes)
            .innerJoin(schema.wishLists, eq(schema.wishLists.id, schema.wishes.listId))
            .where(eq(schema.wishLists.ownerId, userId)),
        ),
      ),
    )
    .returning({ wishId: schema.eventWishes.wishId });
  await recordHistory(
    tx,
    chosen.map((row) => ({
      wishId: row.wishId,
      type: "removed_from_event" as const,
      actorId: userId,
      payload: { eventId },
      visibility: "owner" as const,
    })),
  );
  await tx
    .update(schema.shareLinks)
    .set({ revokedAt: at })
    .where(
      and(
        eq(schema.shareLinks.eventId, eventId),
        eq(schema.shareLinks.ownerId, userId),
        isNull(schema.shareLinks.revokedAt),
      ),
    );
  await tx
    .update(schema.eventMembers)
    .set({ leftAt: at })
    .where(and(eq(schema.eventMembers.eventId, eventId), eq(schema.eventMembers.userId, userId)));
}
