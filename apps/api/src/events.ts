import { schema } from "@wishalia/db";
import type { EventRole } from "@wishalia/domain";
import { and, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";

import { recordHistory, type Tx } from "./history.js";
import { notFound } from "./http.js";

type EventRow = typeof schema.events.$inferSelect;
type MemberRow = typeof schema.eventMembers.$inferSelect;

/** An event as one of its people sees it: the event, their membership and their role. */
export interface Membership {
  event: EventRow;
  member: MemberRow;
  role: EventRole;
}

/**
 * The event, if this person is one of its people (organiser or joined); anything else answers 404,
 * like a missing event, so that ids cannot be probed.
 */
export async function membershipOf(tx: Tx, userId: string, eventId: string): Promise<Membership> {
  const [row] = await tx
    .select({ event: schema.events, member: schema.eventMembers })
    .from(schema.eventMembers)
    .innerJoin(schema.events, eq(schema.events.id, schema.eventMembers.eventId))
    .where(and(eq(schema.eventMembers.eventId, eventId), eq(schema.eventMembers.userId, userId)));
  if (!row) throw notFound();
  return { ...row, role: row.event.ownerId === userId ? "organizer" : "member" };
}

/** `${eventId}:${userId}` → when that person lifted the secret of that event (null: kept). */
export type Reveals = Map<string, Date | null>;
export const revealKey = (eventId: string, userId: string) => `${eventId}:${userId}`;

/** When each of these people lifted the secret of each of these events. */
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
  for (const row of rows) reveals.set(revealKey(row.eventId, row.userId), row.revealedAt);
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
): Promise<void> {
  if (list.eventId === eventId) return;
  await tx.update(schema.wishLists).set({ eventId }).where(eq(schema.wishLists.id, list.id));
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
