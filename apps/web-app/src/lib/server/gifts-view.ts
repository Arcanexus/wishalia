import { cents, fundingSummary, isLive } from "@wishalia/domain";
import type { PublicItem } from "@wishalia/ui/public/types.ts";
import { sortForGuests } from "@wishalia/ui/public/view.ts";

import { itemStage } from "#lib/stage.ts";
import type { Gift, HistoryEntry, Item } from "#lib/types.ts";

import { giftsFor } from "./events.ts";

/** What the owner sees once their secret is lifted: the guests' cards, and who gave what. */
export interface GiftsView {
  items: PublicItem[];
  /** Item id → its gifts, with the amounts and the words the guests never see. */
  gifts: Record<string, Gift[]>;
}

const orNull = (amount: number | null) => (amount === null ? null : cents(amount));

/**
 * The owner's items as the guests' view draws them (docs/events.md), with what was given. Built
 * from the histories alone, where the API only leaves the gifts whose secret is lifted: a sealed
 * one is neither shown nor counted. An item received or archived shows its gifts all the same.
 * `eventId` is the event looked at: what can be given again at each of them is judged on it only.
 */
export function giftsView(
  items: readonly Item[],
  histories: Readonly<Record<string, readonly HistoryEntry[]>>,
  eventId: string | null,
): GiftsView {
  const gifts: Record<string, Gift[]> = {};
  for (const item of items) {
    const found = giftsFor(histories[item.id] ?? [], item.repeatable ? [null, eventId] : undefined);
    if (found.length > 0) gifts[item.id] = found;
  }
  // What was archived without a gift is out, as for the guests; a series stays for its volumes
  const shown = (item: Item) => item.status !== "archived" || gifts[item.id] !== undefined;
  const kept = items.filter(
    (item) => shown(item) || items.some((volume) => volume.parentId === item.id && gifts[volume.id]),
  );
  const ids = new Set(kept.map((item) => item.id));
  const cards = kept
    .filter((item) => !item.parentId || ids.has(item.parentId))
    .map((item): PublicItem => {
      const given = gifts[item.id] ?? [];
      const stage = itemStage(item);
      return {
        id: item.id,
        listId: item.listId,
        kind: item.kind,
        parentId: item.parentId,
        repeatable: item.repeatable,
        title: item.title,
        url: item.url,
        notes: item.notes,
        image: item.image ?? null,
        stage: isLive(stage) ? (stage as "reading" | "images") : null,
        priceCents: item.priceCents,
        targetCents: item.targetCents,
        quantity: item.quantity,
        // Received: the guests' card then only says thanks. Here who gave it matters more
        status: item.status === "open" || given.length > 0 ? "open" : "received",
        eventIds: [],
        funding: {
          ...fundingSummary(
            {
              kind: item.kind,
              repeatable: item.repeatable,
              targetCents: orNull(item.targetCents),
              quantity: item.quantity,
              priceCents: orNull(item.priceCents),
            },
            given.map((gift) => ({
              eventId: gift.eventId,
              status: "active" as const,
              amountCents: orNull(gift.amountCents),
              // A reservation without a number of copies is one copy
              units: gift.amountCents === null ? (gift.units ?? 1) : null,
            })),
          ),
          contributors: given.map((gift) => ({ name: gift.name, mine: false })),
        },
      };
    });
  return { items: sortForGuests(cards), gifts };
}
