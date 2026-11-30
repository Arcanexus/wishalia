/**
 * Events and their lists (docs/events.md): pure rules. A list may be for one event: the event's
 * date is then the list's end date, and every item of the list is in the event. An event may be
 * shared: its organiser invites the others, each one brings their own lists, and each one keeps
 * their own secret.
 */
import type { RevealState } from "./anti-spoil.js";

/** Who someone is in an event: the one who made it, or a person who joined it. */
export type EventRole = "organizer" | "member";

/** Only the organiser changes what everyone shares: the name, the type, the date and the delay. */
export function canEditEvent(role: EventRole): boolean {
  return role === "organizer";
}

/**
 * The secret of one person's items for an event: the event's date and delay, and when that person
 * lifted it. One person lifting it never lifts it for the others (anti-spoil, per person).
 */
export function memberRevealState(
  event: { date: string; revealDelayDays: number },
  member: { revealedAt: Date | null } | null | undefined,
): RevealState {
  return {
    eventDate: event.date,
    revealDelayDays: event.revealDelayDays,
    revealedAt: member?.revealedAt ?? null,
  };
}

/**
 * The date and the delay are the same for everyone: once one person lifted their secret, changing
 * them would move a reveal that already happened. Until then the organiser may change them.
 */
export function canMoveEventDate(members: readonly { revealedAt: Date | null }[]): boolean {
  return members.every((member) => member.revealedAt === null);
}

/** Whether a list's end date (its event's day, YYYY-MM-DD) is past, on the given day (YYYY-MM-DD). */
export function isListEnded(endDate: string | null, today: string): boolean {
  return endDate !== null && endDate < today;
}

export type GiftEventChoice = { eventId: string | null } | { refused: "not_found" };

/**
 * Which event a gift counts for, so that the right secret keeps it:
 * - on an event link, the link's event, and no other;
 * - on a list link, the event the guest picked among the item's;
 * - otherwise the event of the item's list while it still takes gifts, or none (the list's own
 *   secret then keeps it).
 */
export function giftEvent(input: {
  /** The event of an event link, null on a list link. */
  pinned: string | null;
  /** The event the guest asked for, if any. */
  requested?: string | undefined;
  /** The events the item is in: those that selected it, and its list's. */
  itemEvents: readonly string[];
  /** The event of the item's list, and whether it still takes gifts. */
  listEvent: { id: string; open: boolean } | null;
}): GiftEventChoice {
  const { pinned, requested, itemEvents, listEvent } = input;
  if (pinned !== null) {
    return requested === undefined || requested === pinned ? { eventId: pinned } : { refused: "not_found" };
  }
  if (requested !== undefined) {
    return itemEvents.includes(requested) ? { eventId: requested } : { refused: "not_found" };
  }
  return { eventId: listEvent?.open ? listEvent.id : null };
}
