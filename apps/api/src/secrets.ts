import type { schema } from "@wishalia/db";
import {
  type EventMemberSecret,
  type ItemSecretState,
  memberRevealState,
  type RevealState,
} from "@wishalia/domain";

import { type Reveals, revealKey } from "./events.js";

type EventRow = Pick<typeof schema.events.$inferSelect, "id" | "date" | "revealDelayDays">;
type WishRow = typeof schema.wishes.$inferSelect;
type ListRow = Pick<typeof schema.wishLists.$inferSelect, "revealMode" | "revealedAt">;

/** The time zone whose midnight ends an event's day (TIME_ZONE), set once when the app starts. */
let eventTimeZone = "UTC";
export function useEventTimeZone(timeZone: string): void {
  eventTimeZone = timeZone;
}
export const timeZone = () => eventTimeZone;

/** One person's secret of an event, in the configured time zone (docs/events.md). */
export const eventSecret = (
  event: Pick<EventRow, "date" | "revealDelayDays">,
  member: EventMemberSecret | null | undefined,
): RevealState => memberRevealState(event, member, eventTimeZone);

/**
 * The secret of the contributions of an event for one person's items: each person of an event
 * lifts their own, or it lifts by itself at the end of the delay while they are in it. Someone who
 * left lifts it by hand only; someone who never was in it keeps it.
 */
export const revealState = (event: EventRow, ownerId: string, reveals: Reveals): RevealState =>
  eventSecret(event, reveals.get(revealKey(event.id, ownerId)) ?? null);

/** The secret of the contributions made to an item without an event: its list's mode decides. */
export const itemSecret = (wish: Pick<WishRow, "status">, list: ListRow): ItemSecretState => ({
  mode: list.revealMode,
  itemReceived: wish.status === "received",
  listRevealedAt: list.revealedAt,
});
