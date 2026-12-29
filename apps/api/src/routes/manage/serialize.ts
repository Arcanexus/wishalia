import type { schema } from "@wishalia/db";
import {
  autoRevealDay,
  canRevealSecret,
  type EventMemberSecret,
  type EventRole,
  isSecretLifted,
  revealAvailableAt,
  stageOf,
} from "@wishalia/domain";

import type { ReadableAddress } from "../../addresses.js";
import type { ListEvent } from "../../events.js";
import { frozenBy } from "../../frozen.js";
import { eventSecret } from "../../secrets.js";
import type { ItemImage, ListPictureFields } from "../../images.js";

type WishRow = typeof schema.wishes.$inferSelect;
type ListRow = typeof schema.wishLists.$inferSelect;
type EventRow = typeof schema.events.$inferSelect;

/**
 * An item as the owner sees it. Built field by field, never by spreading a row: no contribution
 * data can slip into a /manage response (spec §3), even when a column is added later.
 */
export function ownerItem(row: WishRow, image: ItemImage | null = null) {
  return {
    id: row.id,
    listId: row.listId,
    kind: row.kind,
    /** The series this wish is a volume of (docs/series.md), null for a wish of its own. */
    parentId: row.parentId,
    repeatable: row.repeatable,
    title: row.title,
    url: row.url,
    notes: row.notes,
    /**
     * Signed thumbnail paths (small, medium, large), served by the frontends under /img, and the
     * item's other images, whole (gallery).
     */
    image,
    imageCrop: row.imageCrop,
    priceCents: row.priceCents,
    targetCents: row.targetCents,
    quantity: row.quantity,
    seriesId: row.seriesId,
    seriesNumber: row.seriesNumber,
    seriesState: row.seriesState,
    status: row.status,
    position: row.position,
    /** The completion from the link: "pending" while the worker has it to do (or is on it). */
    enrichment: row.enrichment === "running" ? "pending" : row.enrichment,
    /** While pending: "images" once the title and price are written and the images are on their way. */
    enrichmentStep: stageOf(row.enrichment, row.enrichmentStep) === "images" ? "images" : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** A public list's open link: its long address, and its readable ones (docs/addresses.md). */
export interface OpenLink {
  url: string;
  address: string | null;
  addressUrl: string | null;
  addresses: ReadableAddress[];
}

/**
 * A list as its owner sees it; open is a public list's open link (openUrl, and openAddresses when it
 * has readable ones), picture its icon and image (listPictureOf).
 */
export function ownerList(
  row: ListRow,
  itemCount: number,
  open: OpenLink | null,
  picture: ListPictureFields,
  event: ListEvent | null,
  now: Date,
) {
  const shown = row.visibility === "public" ? open : null;
  return {
    id: row.id,
    name: row.name,
    position: row.position,
    icon: picture.icon,
    image: picture.image,
    theme: row.theme,
    revealMode: row.revealMode,
    secretLifted: row.revealMode === "manual" && row.revealedAt !== null,
    visibility: row.visibility,
    openUrl: shown?.url ?? null,
    openAddress: shown?.address ?? null,
    openAddressUrl: shown?.addressUrl ?? null,
    openAddresses: shown?.addresses ?? [],
    itemCount,
    /** The event the list is for (docs/events.md); its day is the list's end date. */
    event: event ? { id: event.id, name: event.name, kind: event.kind, date: event.date } : null,
    endDate: event?.date ?? null,
    /** Its event is over: its content no longer changes (docs/frozen-lists.md). */
    frozen: frozenBy(event, now),
    createdAt: row.createdAt.toISOString(),
    archivedAt: row.archivedAt?.toISOString() ?? null,
  };
}

/** One of the people of an event, as the others see them: a name, nothing more. */
export interface EventPerson {
  displayName: string;
  organizer: boolean;
  me: boolean;
}

/**
 * An event as one of its people sees it (docs/events.md), with where their own secret stands:
 * what they need to know, and nothing more. `lists` are their own lists for it, never the others'.
 */
export function ownerEvent(
  row: EventRow,
  member: EventMemberSecret | null,
  now: Date,
  extra: {
    role: EventRole;
    people: EventPerson[];
    lists: { id: string; name: string }[];
    dateFrozen: boolean;
    open: OpenLink | null;
  },
) {
  const state = eventSecret(row, member);
  const left = Boolean(member?.leftAt);
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    date: row.date,
    revealDelayDays: row.revealDelayDays,
    /** Its day is over: it takes no more lists and gifts, and its lists are frozen. */
    over: frozenBy(row, now),
    /** From when the secret may be lifted by hand: the end of the event day. */
    revealAvailableAt: revealAvailableAt(state).toISOString(),
    /** The day at whose midnight the secret lifts by itself; null for someone who left. */
    autoRevealOn: left ? null : autoRevealDay(state),
    canReveal: canRevealSecret(state, now),
    secretLifted: isSecretLifted(state, now),
    /** Private: joined through its invitation link. Public: anyone signed in may join and leave. */
    visibility: row.visibility,
    /** The open link of a public event, its first readable address (alone, then whole), and all of them. */
    openUrl: extra.open?.url ?? null,
    openAddress: extra.open?.address ?? null,
    openAddressUrl: extra.open?.addressUrl ?? null,
    openAddresses: extra.open?.addresses ?? [],
    /** This person left it: they still see it, to lift their secret by hand. */
    left,
    /** organizer: changes the name, type, date and delay; member: joined it, may leave it. */
    role: extra.role,
    /** Once its day is over, or someone lifted their secret, the date and the delay stay as they are. */
    dateFrozen: extra.dateFrozen,
    people: extra.people,
    lists: extra.lists,
  };
}
