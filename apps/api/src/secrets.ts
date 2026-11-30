import type { schema } from "@wishalia/db";
import { type ItemSecretState, memberRevealState, type RevealState } from "@wishalia/domain";

import { type Reveals, revealKey } from "./events.js";

type EventRow = Pick<typeof schema.events.$inferSelect, "id" | "date" | "revealDelayDays">;
type WishRow = typeof schema.wishes.$inferSelect;
type ListRow = Pick<typeof schema.wishLists.$inferSelect, "revealMode" | "revealedAt">;

/**
 * The secret of the contributions of an event for one person's items: each person of an event
 * lifts their own (docs/events.md). Someone who is not, or no longer, one of its people keeps it.
 */
export const revealState = (event: EventRow, ownerId: string, reveals: Reveals): RevealState =>
  memberRevealState(event, { revealedAt: reveals.get(revealKey(event.id, ownerId)) ?? null });

/** The secret of the contributions made to an item without an event: its list's mode decides. */
export const itemSecret = (wish: Pick<WishRow, "status">, list: ListRow): ItemSecretState => ({
  mode: list.revealMode,
  itemReceived: wish.status === "received",
  listRevealedAt: list.revealedAt,
});
