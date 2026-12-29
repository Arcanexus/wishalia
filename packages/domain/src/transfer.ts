/**
 * Moving and copying a wish to another list (docs/move-copy.md).
 *
 * - Transferred, a wish is made again in the other list and goes on there: it carries what was
 *   already given or reserved, its images and its history, and may be changed. The one it comes
 *   from stays on its list, frozen, for the record. Any wish goes, given in full or received too,
 *   as often as its owner wants: the one that goes on goes further, so that what was given to it
 *   always counts once.
 * - Copied, a wish keeps everything that describes it (words, link, price, kind, images, volumes)
 *   and starts with nothing given: a pledge counts once, on the wish it was made for.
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
 * The volumes a series takes along to another list: those still to be received, or all of them
 * when every one was. Never one that already goes on elsewhere, nor an archived one.
 */
export function volumesToTransfer<T extends { id: string; status: "open" | "received" | "archived" }>(
  volumes: readonly T[],
  continued: ReadonlySet<string>,
): T[] {
  const here = volumes.filter(({ id, status }) => status !== "archived" && !continued.has(id));
  const missing = here.filter(({ status }) => status === "open");
  return missing.length > 0 ? missing : here;
}
