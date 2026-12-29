/**
 * Moving and copying a wish to another list (docs/move-copy.md).
 *
 * - Moved, a wish keeps everything: what was given or reserved, its images, its volumes, its
 *   events, its history. A pool not reached at Christmas goes on on the birthday list.
 * - Copied, a wish keeps everything that describes it (words, link, price, kind, images, volumes)
 *   and starts with nothing given: a pledge counts once, on the wish it was made for.
 * - Transferred out of a frozen list (docs/frozen-lists.md), a wish stays there as it was, for the
 *   record, and goes on in the other list: a new wish that carries what was already given. Transferred again, from either
 *   list, it is that one that goes further: what was given to it always counts once.
 *
 * Anti-spoil: all are always allowed, with the same words and the same answer, whatever was given.
 * A gift keeps the secret of the list it was made on, wherever its wish goes, and its giver's name
 * stays with the guests of that list.
 */

/** What a copy takes from its original: what describes the wish, never what was given to it. */
export interface CopiedFields {
  kind: "unique" | "quantity" | "pool" | "series";
  repeatable: boolean;
  title: string;
  url: string | null;
  notes: string | null;
  imageCrop: { x: number; y: number; width: number; height: number } | null;
  priceCents: number | null;
  foundTitle: string | null;
  foundPriceCents: number | null;
  targetCents: number | null;
  quantity: number | null;
  enrichment: "pending" | "running" | "done" | "failed" | null;
}

/**
 * The fields of a copy. It is open, whatever its original is now: a received gift copied is wished
 * again. A link still being read is read again for the copy; one already read keeps what was found.
 */
export function copiedWish(original: CopiedFields): CopiedFields & { status: "open" } {
  const reading = original.enrichment === "pending" || original.enrichment === "running";
  return {
    kind: original.kind,
    repeatable: original.repeatable,
    title: original.title,
    url: original.url,
    notes: original.notes,
    imageCrop: original.imageCrop,
    priceCents: original.priceCents,
    foundTitle: original.foundTitle,
    foundPriceCents: original.foundPriceCents,
    targetCents: original.targetCents,
    quantity: original.quantity,
    enrichment: reading ? (original.url ? "pending" : null) : original.enrichment,
    status: "open",
  };
}

/**
 * The list a gift was made on: the list of the link it came through. A gift made through an event
 * link has its event's secret instead (null); one whose link is unknown counts as made where its
 * wish is now.
 */
export function giftListOf(linkListId: string | null | undefined, wishListId: string): string {
  return linkListId ?? wishListId;
}

/**
 * Whether a gift was made on another list than the one its wish is on now: it came along when the
 * wish was moved. Its giver chose to give to the guests of that list, so their name stays there.
 */
export function cameAlong(linkListId: string | null | undefined, wishListId: string): boolean {
  return linkListId !== null && linkListId !== undefined && linkListId !== wishListId;
}

/**
 * The volumes a series takes along out of a frozen list: those still to be received, but the ones
 * that already go on elsewhere. `complete` holds only what its owner may already see, so that
 * nothing is said of a gift still secret.
 */
export function volumesToTransfer<T extends { id: string; status: "open" | "received" | "archived" }>(
  volumes: readonly T[],
  known: { continued: ReadonlySet<string>; complete: ReadonlySet<string> },
): T[] {
  return volumes.filter(
    ({ id, status }) => status === "open" && !known.continued.has(id) && !known.complete.has(id),
  );
}
