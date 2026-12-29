import { schema } from "@wishalia/db";
import { DEFAULT_REVEAL_DELAY_DAYS } from "@wishalia/domain";
import { sql } from "drizzle-orm";
import { z } from "zod";

import { type Membership, membershipOf } from "./events.js";
import { refuseOver } from "./frozen.js";
import type { Tx } from "./history.js";
import { first } from "./http.js";

/** What everyone of an event shares. */
export const eventFields = {
  name: z.string().trim().min(1).max(100),
  kind: z.enum(["birthday", "christmas", "other"]),
  date: z.iso.date(),
  revealDelayDays: z.number().int().min(0).max(365),
};
/** A new event, with what is left out set to its default. */
export const newEventFields = {
  ...eventFields,
  kind: eventFields.kind.default("other"),
  revealDelayDays: eventFields.revealDelayDays.default(DEFAULT_REVEAL_DELAY_DAYS),
};

/** A new list, for no event, for one its owner is in, or for a new one made with it. */
export const newListInput = z
  .object({
    name: z.string().trim().min(1).max(100),
    eventId: z.uuid().optional(),
    event: z.object(newEventFields).strict().optional(),
  })
  .refine((input) => input.eventId === undefined || input.event === undefined, {
    path: ["event"],
    message: "eventId or event, not both",
  });

/** A new event, organised by its maker. */
export async function createEvent(
  tx: Tx,
  me: string,
  input: Omit<typeof schema.events.$inferInsert, "ownerId">,
): Promise<Membership> {
  const event = first(
    await tx
      .insert(schema.events)
      .values({ ...input, ownerId: me })
      .returning(),
  );
  const member = first(
    await tx.insert(schema.eventMembers).values({ eventId: event.id, userId: me }).returning(),
  );
  return { event, member, role: "organizer" };
}

/** A new list, after the owner's others, for the event asked: one not over yet (409 event_over). */
export async function createList(tx: Tx, me: string, input: z.output<typeof newListInput>, at: Date) {
  let event: typeof schema.events.$inferSelect | null = null;
  if (input.eventId) event = (await membershipOf(tx, me, input.eventId)).event;
  if (input.event) {
    refuseOver(input.event, at);
    event = (await createEvent(tx, me, input.event)).event;
  }
  if (event) refuseOver(event, at);
  const list = first(
    await tx
      .insert(schema.wishLists)
      .values({
        ownerId: me,
        name: input.name,
        position: sql`(SELECT coalesce(max(${schema.wishLists.position}) + 1, 0) FROM ${schema.wishLists} WHERE ${schema.wishLists.ownerId} = ${me})`,
        ...(event ? { eventId: event.id, eventSince: at } : {}),
      })
      .returning(),
  );
  return { list, event };
}
