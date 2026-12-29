/**
 * Events and their lists (docs/events.md): pure rules. A list may be for one event: the event's
 * date is then the list's end date, and every item of the list is in the event. An event may be
 * shared: its organiser invites the others, each one brings their own lists, and each one keeps
 * their own secret.
 */
import { autoRevealAt, canRevealSecret, isSecretLifted, type RevealState } from "./anti-spoil.js";

/** Who someone is in an event: the one who made it, or a person who joined it. */
export type EventRole = "organizer" | "member";

/** Only the organiser changes what everyone shares: the name, the type, the date and the delay. */
export function canEditEvent(role: EventRole): boolean {
  return role === "organizer";
}

/** One person of an event, as the secret sees them: when they lifted it, and whether they left. */
export interface EventMemberSecret {
  revealedAt: Date | null;
  /** When they left the event, null while they are in it. */
  leftAt?: Date | null;
}

/**
 * The secret of one person's items for an event: the event's date and delay, and that person's own
 * reveal. It lifts by itself at midnight at the end of the delay for the people still in it; who
 * left lifts it by hand only, and someone who never was in it keeps it. One person's secret never
 * lifts the others' (anti-spoil, per person).
 */
export function memberRevealState(
  event: { date: string; revealDelayDays: number },
  member: EventMemberSecret | null | undefined,
  timeZone = "UTC",
): RevealState {
  return {
    eventDate: event.date,
    revealDelayDays: event.revealDelayDays,
    revealedAt: member?.revealedAt ?? null,
    autoReveal: member !== null && member !== undefined && !member.leftAt,
    timeZone,
  };
}

/**
 * The date and the delay are the same for everyone: once one person's secret is lifted (by hand or
 * by itself), changing them would move a reveal that already happened. Until then the organiser may
 * change them.
 */
export function canMoveEventDate(
  event: { date: string; revealDelayDays: number },
  members: readonly EventMemberSecret[],
  now: Date,
  timeZone = "UTC",
): boolean {
  return members.every((member) => !isSecretLifted(memberRevealState(event, member, timeZone), now));
}

/**
 * Whether a new date or delay would lift the secret on the spot, for everyone and for good: by
 * itself, its delay already over, or by hand, its day already over while the event's is still to
 * come. The organiser may move an event, never end the others' secret by doing so.
 */
export function liftsSecretAtOnce(
  event: { date: string; revealDelayDays: number },
  next: { date: string; revealDelayDays: number },
  now: Date,
  timeZone = "UTC",
): boolean {
  const byHand = (date: string) => canRevealSecret({ eventDate: date, timeZone }, now);
  const autoAt = autoRevealAt({ eventDate: next.date, revealDelayDays: next.revealDelayDays, timeZone });
  return now.getTime() >= autoAt.getTime() || (byHand(next.date) && !byHand(event.date));
}

/**
 * Who may leave an event: anyone but its organiser, who holds it for the others. Leaving is free,
 * in a public event as in a private one; the secret of who left then lifts by hand only.
 */
export function canLeaveEvent(role: EventRole): boolean {
  return role === "member";
}

/** An event is private (joined through its invitation link) or public (anyone signed in may join). */
export type EventVisibility = "private" | "public";

/** Who may join: anyone in a public event, only the holders of the invitation in a private one. */
export function canJoinEvent(visibility: EventVisibility, invited: boolean): boolean {
  return visibility === "public" || invited;
}

/** Whether a list's end date (its event's day, YYYY-MM-DD) is past, on the given day (YYYY-MM-DD). */
export function isListEnded(endDate: string | null, today: string): boolean {
  return endDate !== null && endDate < today;
}

/**
 * Whether an event is over: from the midnight that ends its day. It then takes no new gift and no
 * new list, and its date no longer moves, whatever delay still keeps its secret.
 */
export function isEventOver(date: string, now: Date, timeZone = "UTC"): boolean {
  return canRevealSecret({ eventDate: date, timeZone }, now);
}

/**
 * Whether a list is frozen (docs/frozen-lists.md): the event it is for is over. Its content no
 * longer changes; its wishes can still be ticked off as received, copied or transferred. A list for
 * no event never freezes.
 */
export function isListFrozen(eventDate: string | null, now: Date, timeZone = "UTC"): boolean {
  return eventDate !== null && isEventOver(eventDate, now, timeZone);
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
