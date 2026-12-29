import { error } from "@sveltejs/kit";
import { appMessages } from "@wishalia/i18n/messages/app";

import { ApiError, apiJson } from "#lib/server/api.ts";
import { historiesOf } from "#lib/server/events.ts";
import { eventsToCome } from "#lib/server/new-list.ts";
import { settled, transferable, transferItems } from "#lib/server/transfer.ts";
import type { Item, List, WishEvent } from "#lib/types.ts";

import type { Actions, PageServerLoad } from "./$types";

/**
 * « Transférer ou dupliquer des envies » (docs/move-copy.md): one wish or several, to a list there
 * is or to a new one. `?envie=` ticks one in advance, from its own button.
 */
export const load: PageServerLoad = async (event) => {
  const { id } = event.params;
  let lists: List[];
  let items: Item[];
  let events: WishEvent[];
  try {
    [lists, items, events] = await Promise.all([
      apiJson<List[]>(event, "/manage/lists"),
      apiJson<Item[]>(event, `/manage/lists/${encodeURIComponent(id)}/items`),
      apiJson<WishEvent[]>(event, "/manage/events"),
    ]);
  } catch (failure) {
    if (failure instanceof ApiError && (failure.status === 404 || failure.status === 400)) {
      error(404, appMessages(event.locals.locale).missing.list);
    }
    throw failure;
  }
  const list = lists.find((candidate) => candidate.id === id);
  if (!list) error(404, appMessages(event.locals.locale).missing.list);
  event.locals.listTheme = list.theme;

  // What was given only tells the wishes apart once the secret is lifted (anti-spoil)
  const listEvent = events.find((candidate) => candidate.id === list.event?.id);
  const known = listEvent ? listEvent.secretLifted : list.secretLifted;
  const histories = known
    ? await historiesOf(
        event,
        items.map((item) => item.id),
      )
    : null;
  const states = settled(items, histories, listEvent?.id ?? null);
  // What is still missing first, what already went on elsewhere last
  const rank = (item: Item) => (item.continuedIn ? 2 : states.has(item.id) ? 1 : 0);
  const wishes = transferable(items).sort((a, b) => rank(a) - rank(b));
  return {
    list,
    wishes: wishes.map((item) => ({
      id: item.id,
      title: item.title,
      kind: item.kind,
      priceCents: item.priceCents,
      // A series without an image of its own shows its first volume's
      image:
        (item.image ?? items.find((volume) => volume.parentId === item.id && volume.image)?.image)?.small ??
        null,
      continuedIn: item.continuedIn?.listName ?? null,
      state: states.get(item.id) ?? null,
    })),
    lists: lists
      .filter((candidate) => !candidate.frozen)
      .map(({ id, name, icon, image }) => ({ id, name, icon, image })),
    events: eventsToCome(events),
    ticked: event.url.searchParams.get("envie"),
  };
};

export const actions: Actions = {
  default: (event) => transferItems(event, event.params.id),
};
