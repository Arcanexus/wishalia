import { fail, redirect } from "@sveltejs/kit";

import { giftsView } from "#lib/server/gifts-view.ts";
import type { HistoryEntry, Item, List } from "#lib/types.ts";

import { ApiError, apiJson } from "./api.ts";
import { aboutEvent, newListIn } from "./new-list.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The most wishes the API sends at once (docs/api.md). */
const MAX_TRANSFERRED = 200;
/** How the address of the list's page says what was sent. */
const SENT = { move: "transferees", copy: "dupliquees" } as const;

/**
 * The wishes of a list that can go to another one (docs/move-copy.md), series whole: any of them,
 * given in full or received too, but those archived.
 */
export const transferable = (items: readonly Item[]): Item[] =>
  items.filter((item) => item.status !== "archived" && !item.parentId);

/**
 * Which of them miss nothing any more: received, or given in full as far as the owner may see
 * it. While the secret is kept, `histories` is null and nothing tells them apart (anti-spoil).
 */
export function settled(
  items: readonly Item[],
  histories: Readonly<Record<string, readonly HistoryEntry[]>> | null,
  eventId: string | null,
): Map<string, "received" | "complete"> {
  const complete = new Set(
    histories
      ? giftsView(items, histories, eventId)
          .items.filter(
            (card) => card.kind !== "series" && !card.repeatable && card.funding?.state === "complete",
          )
          .map((card) => card.id)
      : [],
  );
  const own = (item: Item) =>
    item.status === "received" ? "received" : complete.has(item.id) ? "complete" : null;
  const found = new Map<string, "received" | "complete">();
  for (const item of transferable(items)) {
    if (item.kind !== "series") {
      const state = own(item);
      if (state) found.set(item.id, state);
      continue;
    }
    const states = items
      .filter((volume) => volume.parentId === item.id && volume.status !== "archived")
      .map(own);
    if (states.length > 0 && states.every((state) => state !== null)) {
      found.set(item.id, states.every((state) => state === "received") ? "received" : "complete");
    }
  }
  return found;
}

/**
 * Sends the wishes ticked to a list there is, or to a new one with its event, moved or copied
 * (docs/move-copy.md), then goes back to the list they were on, which says where they went.
 */
export async function transferItems(event: Parameters<typeof apiJson>[0], pageListId: string) {
  const form = await event.request.formData();
  const itemIds = [...new Set(form.getAll("itemIds").map(String))];
  const how = String(form.get("how") ?? "");
  const target = String(form.get("listId") ?? "");
  const wanted = newListIn(form);
  const typed = { itemIds, target, values: wanted.values };
  const refuse = (status: number, error: string, about: "transfer" | "list" | "event" = "transfer") =>
    fail(status, { transfer: { error, about, ...typed } });

  if (itemIds.length === 0) return refuse(400, "no_item");
  if (
    (how !== "move" && how !== "copy") ||
    itemIds.length > MAX_TRANSFERRED ||
    !itemIds.every((id) => UUID.test(id))
  ) {
    return refuse(400, "invalid_request");
  }
  if (target !== "new" && !UUID.test(target)) return refuse(400, "no_list");
  if (how === "move" && target === pageListId) return refuse(409, "same_list");
  if (target === "new" && !wanted.list) {
    return refuse(400, wanted.error ?? "invalid_request", wanted.about);
  }

  let sent: { listId: string; items: Item[] };
  try {
    sent = await apiJson(event, "/manage/items/transfer", {
      method: "POST",
      body: { itemIds, how, ...(target === "new" ? { newList: wanted.list } : { listId: target }) },
    });
  } catch (failure) {
    if (!(failure instanceof ApiError)) throw failure;
    const about = target === "new" && wanted.list?.event && aboutEvent(failure.code) ? "event" : "transfer";
    return refuse(failure.status, failure.code, about);
  }
  const said = new URLSearchParams({
    [SENT[how]]: String(sent.items.length),
    vers: sent.listId,
  });
  redirect(303, `/listes/${pageListId}?${said}`);
}

/** What the list's page says after a transfer, read back from its address. */
export function sentTo(query: URLSearchParams, lists: readonly Pick<List, "id" | "name">[]) {
  const to = lists.find((list) => list.id === query.get("vers"));
  const how = query.has(SENT.move) ? "move" : query.has(SENT.copy) ? "copy" : null;
  const count = how ? Number(query.get(SENT[how])) : 0;
  if (!to || !how || !Number.isInteger(count) || count < 1) return null;
  return { how, count, listId: to.id, name: to.name } as const;
}
