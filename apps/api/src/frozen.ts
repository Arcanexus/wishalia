import { schema } from "@wishalia/db";
import { isEventOver, isListFrozen } from "@wishalia/domain";
import { eq } from "drizzle-orm";

import type { Tx } from "./history.js";
import { HttpError } from "./http.js";
import { timeZone } from "./secrets.js";

/** Whether the event of a list is over, so that the list is frozen (docs/frozen-lists.md). */
export const frozenBy = (event: { date: string } | null | undefined, at: Date): boolean =>
  isListFrozen(event?.date ?? null, at, timeZone());

/** Whether a list is frozen, read from the database. */
export async function isFrozen(tx: Tx, listId: string, at: Date): Promise<boolean> {
  const [row] = await tx
    .select({ date: schema.events.date })
    .from(schema.wishLists)
    .innerJoin(schema.events, eq(schema.events.id, schema.wishLists.eventId))
    .where(eq(schema.wishLists.id, listId));
  return frozenBy(row, at);
}

/** Refuses (409) to change the content of a frozen list. */
export async function refuseFrozen(tx: Tx, listId: string, at: Date): Promise<void> {
  if (await isFrozen(tx, listId, at)) throw new HttpError(409, "list_frozen");
}

/** Refuses (409) what only an event still to come, or on its day, takes: a list, another date. */
export function refuseOver(event: { date: string }, at: Date): void {
  if (isEventOver(event.date, at, timeZone())) throw new HttpError(409, "event_over");
}
