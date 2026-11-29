import type { schema } from "@wishalia/db";
import { canRevealSecret, isSecretLifted, revealAvailableAt, stageOf } from "@wishalia/domain";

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

/** A public list's open link: its long address, and its readable one (docs/addresses.md). */
export interface OpenLink {
  url: string;
  address: string | null;
  addressUrl: string | null;
}

/**
 * A list as its owner sees it; open is a public list's open link (openUrl, and openAddress when it
 * has a readable one), picture its icon and image (listPictureOf).
 */
export function ownerList(
  row: ListRow,
  itemCount: number,
  open: OpenLink | null,
  picture: ListPictureFields,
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
    itemCount,
    createdAt: row.createdAt.toISOString(),
    archivedAt: row.archivedAt?.toISOString() ?? null,
  };
}

/** An event, with where its secret stands: what the owner needs to know, and nothing more. */
export function ownerEvent(row: EventRow, now: Date) {
  const state = { eventDate: row.date, revealDelayDays: row.revealDelayDays, revealedAt: row.revealedAt };
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    date: row.date,
    revealDelayDays: row.revealDelayDays,
    revealAvailableAt: revealAvailableAt(state).toISOString(),
    canReveal: canRevealSecret(state, now),
    secretLifted: isSecretLifted(state, now),
  };
}
