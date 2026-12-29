/**
 * Archiving and deleting (docs/archive-delete.md). Archived: hidden from the guests, kept, and
 * restorable by the owner. Deleted: for good, out of every screen and API.
 *
 * Anti-spoil: the owner is never told whether someone meant to give a gift they archive or delete,
 * since that alone would give the gift away. Both are always allowed, with the same words. The
 * guests who meant to give it are the ones who are told, on their own link.
 */

/** How long a guest is told that a gift they meant to give was deleted. */
export const DELETED_NOTICE_DAYS = 30;
const DAY_MS = 86_400_000;

export type GoneState = "archived" | "deleted" | "moved";

export interface GoneSignals {
  /** The item's status: an archived item is out of the guests' view. */
  status: "open" | "received" | "archived";
  /** When the item was deleted, null while it is not. */
  deletedAt: Date | null;
  /** The guest's contribution. */
  contribution: { status: "active" | "withdrawn"; withdrawnAt: Date | null };
  /**
   * The item went to another list of the owner than the one the guest gave on (docs/move-copy.md):
   * their gift went along with it.
   */
  movedAway?: boolean;
  /**
   * The item was transferred out of a frozen list (docs/frozen-lists.md): it goes on in another
   * list, with the gift, even once archived or deleted where it was given.
   */
  continued?: boolean;
}

/**
 * What a guest is told about one of their gifts whose item left the list, or null when there is
 * nothing to say: its item is still there, or the guest took the gift back themselves.
 *
 * - archived: the item is out of the list for now; the gift is kept, in case the owner restores it,
 *   and the guest may take it back.
 * - deleted: the item is gone for good and the gift was cancelled with it; said for
 *   DELETED_NOTICE_DAYS days.
 * - moved: the item went to another list, and the gift with it: it still counts there, and the
 *   guest may take it back.
 */
export function goneGift(signals: GoneSignals, now: Date): GoneState | null {
  const { status, deletedAt, contribution } = signals;
  if (signals.continued && contribution.status === "active" && (deletedAt || status === "archived")) {
    return "moved";
  }
  if (deletedAt) {
    // Only a gift the deletion cancelled: one taken back before stays the guest's own doing
    const cancelledByDeletion =
      contribution.status === "active" ||
      (contribution.withdrawnAt !== null && contribution.withdrawnAt.getTime() === deletedAt.getTime());
    if (!cancelledByDeletion) return null;
    return now.getTime() - deletedAt.getTime() <= DELETED_NOTICE_DAYS * DAY_MS ? "deleted" : null;
  }
  if (contribution.status !== "active") return null;
  if (status === "archived") return "archived";
  return signals.movedAway ? "moved" : null;
}

/**
 * What a deletion removes from an item, beside marking it: its link, its notes, its image and
 * its place in the queue of the worker. Its title stays, for the guests' notice.
 */
export function deletedItemFields(at: Date) {
  return {
    status: "archived" as const,
    deletedAt: at,
    url: null,
    notes: null,
    foundTitle: null,
    foundPriceCents: null,
    imageId: null,
    imageCrop: null,
    enrichment: null,
    updatedAt: at,
  };
}
