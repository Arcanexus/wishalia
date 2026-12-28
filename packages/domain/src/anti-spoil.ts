/**
 * The anti-spoil rule (spec, section 3): the single function that decides whether a viewer may
 * see the contributions of an event. Every API calls it; nothing else may decide.
 *
 * - The owner of the list (recognised by their session OR by the long-lived device marker) sees
 *   nothing until the secret is lifted: by their hand once the event day is over, or by itself at
 *   midnight at the end of the reveal delay (docs/events.md).
 * - A guest (a valid share link) sees the contributions, before and after the event.
 * - An unidentified visitor sees them too; the public view folds them behind a confirmation click.
 */

export type ViewerRole = "owner" | "guest" | "anonymous";

export interface ViewerSignals {
  /** The owner of the list or event being viewed. */
  ownerId: string;
  /** The user of the session, if any. */
  sessionUserId?: string | null;
  /** Users whose device marker is present on this device. */
  deviceMarkerUserIds?: readonly string[];
  /** Whether the request carries a valid (not revoked, not expired) share link. */
  hasValidShareLink: boolean;
}

/**
 * Who is looking. Owner detection wins over everything: an owner opening their own share link is
 * still the owner (spec: "propriétaire détecté → écran d'avertissement").
 */
export function resolveViewer(signals: ViewerSignals): ViewerRole {
  const { ownerId, sessionUserId, deviceMarkerUserIds = [], hasValidShareLink } = signals;
  if (sessionUserId === ownerId || deviceMarkerUserIds.includes(ownerId)) {
    return "owner";
  }
  return hasValidShareLink ? "guest" : "anonymous";
}

export interface RevealState {
  /** Date of the event (a calendar day), as YYYY-MM-DD. */
  eventDate: string;
  /** Days after the event until the secret lifts by itself, at midnight (0 by default: from the day after). */
  revealDelayDays: number;
  /** When the owner lifted the secret by hand, null while they have not. */
  revealedAt: Date | null;
  /**
   * Whether the secret lifts by itself at the end of the delay (autoRevealAt): true for the
   * people of the event, false for someone who left it (they lift it by hand only).
   */
  autoReveal?: boolean;
  /** The time zone whose midnight ends a day (an IANA name), UTC by default. */
  timeZone?: string;
}

export const DEFAULT_REVEAL_DELAY_DAYS = 0;
const DAY_MS = 24 * 60 * 60 * 1000;

const offsetFormats = new Map<string, Intl.DateTimeFormat>();

/** How far a time zone's clocks are ahead of UTC at this instant, in milliseconds. */
function zoneOffset(instant: number, timeZone: string): number {
  let format = offsetFormats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    offsetFormats.set(timeZone, format);
  }
  const parts = Object.fromEntries(
    format.formatToParts(new Date(instant)).map((part) => [part.type, Number(part.value)]),
  ) as Record<string, number>;
  const local = Date.UTC(
    parts.year ?? 0,
    (parts.month ?? 1) - 1,
    parts.day ?? 1,
    parts.hour ?? 0,
    parts.minute ?? 0,
    parts.second ?? 0,
  );
  return local - (instant - (instant % 1000));
}

/** Whether the runtime knows this IANA time zone (« Europe/Paris », « UTC »). */
export function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/**
 * Midnight at the end of a calendar day (YYYY-MM-DD) plus some days, in a time zone: the evening's
 * midnight, as the people of the event live it.
 */
export function endOfDay(day: string, timeZone = "UTC", plusDays = 0): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) {
    throw new RangeError(`An event date is YYYY-MM-DD, got ${day}`);
  }
  if (!Number.isInteger(plusDays) || plusDays < 0) {
    throw new RangeError(`The reveal delay is a whole number of days, got ${plusDays}`);
  }
  const [, year, month, date] = match;
  const wall = Date.UTC(Number(year), Number(month) - 1, Number(date) + 1 + plusDays);
  // The wall-clock midnight, moved by the zone's offset (checked again across a change of time)
  const first = wall - zoneOffset(wall, timeZone);
  return new Date(wall - zoneOffset(first, timeZone));
}

/**
 * First instant at which the owner may lift the secret by hand: the end of the event day (its
 * midnight). Using the end of the day keeps a late-evening contribution sealed.
 */
export function revealAvailableAt({
  eventDate,
  timeZone,
}: Pick<RevealState, "eventDate" | "timeZone">): Date {
  return endOfDay(eventDate, timeZone);
}

/** When the secret lifts by itself: the midnight that ends the delay's last day. */
export function autoRevealAt({
  eventDate,
  revealDelayDays,
  timeZone,
}: Pick<RevealState, "eventDate" | "revealDelayDays" | "timeZone">): Date {
  return endOfDay(eventDate, timeZone, revealDelayDays);
}

/** The day (YYYY-MM-DD) at whose midnight the secret lifts by itself: the event's day plus the delay. */
export function autoRevealDay({
  eventDate,
  revealDelayDays,
}: Pick<RevealState, "eventDate" | "revealDelayDays">): string {
  const end = endOfDay(eventDate, "UTC", revealDelayDays);
  return new Date(end.getTime() - DAY_MS).toISOString().slice(0, 10);
}

/** Whether the owner may lift the secret by hand now. */
export function canRevealSecret(state: Pick<RevealState, "eventDate" | "timeZone">, now: Date): boolean {
  return now.getTime() >= revealAvailableAt(state).getTime();
}

/**
 * Whether the secret is lifted: by the owner's hand (once the event day is over), or by itself at
 * the end of the delay for the people still in the event.
 */
export function isSecretLifted(state: RevealState, now: Date): boolean {
  const byHand =
    state.revealedAt !== null && canRevealSecret(state, now) && state.revealedAt.getTime() <= now.getTime();
  return byHand || (state.autoReveal === true && now.getTime() >= autoRevealAt(state).getTime());
}

/** When this secret lifts, by hand or by itself, whichever comes first; null while nothing says so. */
function secretLiftsAt(state: RevealState): number | null {
  const times: number[] = [];
  if (state.revealedAt) {
    times.push(Math.max(state.revealedAt.getTime(), revealAvailableAt(state).getTime()));
  }
  if (state.autoReveal === true) times.push(autoRevealAt(state).getTime());
  return times.length > 0 ? Math.min(...times) : null;
}

/**
 * How the secret of the contributions made without an event lifts, chosen per list (a list is not
 * always tied to an event):
 * - `received` (default): when the owner marks the item received, since the gift has arrived;
 * - `manual`: when the owner lifts the secret of the list, whenever they decide.
 */
export type ListRevealMode = "received" | "manual";
export const DEFAULT_LIST_REVEAL_MODE: ListRevealMode = "received";

/** The secret of a contribution made without an event: kept by its item and its list. */
export interface ItemSecretState {
  mode: ListRevealMode;
  itemReceived: boolean;
  /** When the owner lifted the secret of the list (`manual` mode), null while it is kept. */
  listRevealedAt: Date | null;
  /** The event of the list the gift was made on, when it has one: its secret may cover the gift too. */
  listEvent?: ListEventSecret | null;
}

/** A gift made without an event, on a list that is for one now (docs/events.md). */
export interface ListEventSecret {
  /** The owner's own secret of that event. */
  secret: RevealState;
  /** Since when the list is for the event; null when unknown, and the event then lifts nothing. */
  since: Date | null;
  /** When the gift was made. */
  givenAt: Date;
}

/**
 * Whether a gift made outside the list's event shows with that event's gifts: its secret is lifted,
 * and both the gift and the list were there before. A gift made after stays secret (it is for the
 * next time), and putting a list into an event already over never lifts anything.
 */
function isLiftedWithListEvent({ secret, since, givenAt }: ListEventSecret, now: Date): boolean {
  const liftedAt = secretLiftsAt(secret);
  if (liftedAt === null || !isSecretLifted(secret, now)) return false;
  return since !== null && since.getTime() < liftedAt && givenAt.getTime() < liftedAt;
}

function isItemSecretLifted(state: ItemSecretState, now: Date): boolean {
  if (state.listEvent && isLiftedWithListEvent(state.listEvent, now)) return true;
  if (state.mode === "received") return state.itemReceived;
  return state.listRevealedAt !== null && state.listRevealedAt.getTime() <= now.getTime();
}

/** What keeps a contribution secret: its event, or its item when it has no event. */
export type SecretState = RevealState | ItemSecretState;

/** Whether a secret is lifted now, for an event or for an item. */
export function isLifted(state: SecretState, now: Date): boolean {
  return "mode" in state ? isItemSecretLifted(state, now) : isSecretLifted(state, now);
}

/** THE rule. Whether this viewer may see the contributions this secret covers, now. */
export function canSeeContributions(viewer: ViewerRole, state: SecretState, now: Date): boolean {
  if (viewer === "owner") {
    return isLifted(state, now);
  }
  return true;
}

/** Visibility of an item history entry (spec, section 7). */
export type HistoryVisibility = "owner" | "guests" | "sealed";

/**
 * Whether a viewer may see a history entry:
 * - `owner`: not secret, everyone who can see the item sees it (creation, edits, price changes);
 * - `guests`: never shown to the owner (a reservation, for instance);
 * - `sealed`: contributions, shown to guests, and to the owner once the secret is lifted.
 */
export function canSeeHistoryEntry(
  visibility: HistoryVisibility,
  viewer: ViewerRole,
  state: SecretState,
  now: Date,
): boolean {
  switch (visibility) {
    case "owner":
      return true;
    case "guests":
      return viewer !== "owner";
    case "sealed":
      return canSeeContributions(viewer, state, now);
  }
}
