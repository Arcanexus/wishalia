import { error } from "@sveltejs/kit";
import { appMessages } from "@wishalia/i18n/messages/app";

import { ApiError, apiJson } from "#lib/server/api.ts";
import {
  editItem,
  gatherVolumes,
  moveItem,
  moveVolume,
  takeOutVolume,
  ungroupSeries,
  orderItems,
  quickAdd,
  refreshItem,
  refreshList,
  sendToList,
  setItemStatus,
  deleteItem,
} from "#lib/server/items.ts";
import { removeListPageAddress, saveListPageAddress } from "#lib/server/addresses.ts";
import { revokeShareLink } from "#lib/server/share-links.ts";
import {
  archiveList,
  createListEvent,
  deleteList,
  revealList,
  saveListEvent,
  saveListSettings,
} from "#lib/server/lists.ts";
import { giftsFor, givenOf, historiesOf } from "#lib/server/events.ts";
import type { Gift, Given, Item, List, ShareLink, WishEvent } from "#lib/types.ts";

import type { Actions, PageServerLoad } from "./$types";

export const load: PageServerLoad = async (event) => {
  const { id } = event.params;
  // What the live page reloads when the worker moves on (docs/live-updates.md)
  event.depends("wishalia:list");
  let lists: List[];
  let items: Item[];
  let events: WishEvent[];
  let links: ShareLink[];
  try {
    [lists, items, events, links] = await Promise.all([
      apiJson<List[]>(event, "/manage/lists"),
      apiJson<Item[]>(event, `/manage/lists/${encodeURIComponent(id)}/items`),
      // The events the list may be for (docs/events.md)
      apiJson<WishEvent[]>(event, "/manage/events"),
      // Its share links, at the top of its settings with its name (docs/management-app.md, « List settings »)
      apiJson<ShareLink[]>(event, "/manage/share-links"),
    ]);
  } catch (failure) {
    // Someone else's list, a deleted one or a mistyped address: the same answer
    if (failure instanceof ApiError && (failure.status === 404 || failure.status === 400)) {
      error(404, appMessages(event.locals.locale).missing.list);
    }
    throw failure;
  }
  const list = lists.find((candidate) => candidate.id === id);
  if (!list) error(404, appMessages(event.locals.locale).missing.list);
  // A theme the owner forces on the list colours the whole page (docs/branding.md)
  event.locals.listTheme = list.theme;
  // The lists an item can move to
  const others = lists.filter((candidate) => !candidate.archivedAt);

  // Who gave what, where its secret is lifted. The API gives nothing before (anti-spoil), and the
  // histories are only asked for where there may be something: outside any event, the whole list
  // once the owner lifted it, or each received item (the default); for an event, every item once
  // the secret of one of theirs is lifted (docs/events.md).
  const listEvent = events.find((candidate) => candidate.id === list.event?.id);
  const outside = new Set(
    items
      .filter((item) => (list.revealMode === "manual" ? list.secretLifted : item.status === "received"))
      .map((item) => item.id),
  );
  const asked = events.some((candidate) => candidate.secretLifted)
    ? items
    : items.filter((item) => outside.has(item.id));
  const histories = await historiesOf(
    event,
    asked.map((item) => item.id),
  );
  const gifts: Record<string, Gift[]> = {};
  const given: Record<string, Given> = {};
  for (const item of asked) {
    // What can be given again at every event is judged on this one only
    const only = item.repeatable ? [null, list.event?.id ?? null] : undefined;
    const found = giftsFor(histories[item.id] ?? [], only);
    // « Nobody gave it » is only said where the secret is lifted
    if (found.length > 0 || outside.has(item.id) || listEvent?.secretLifted) gifts[item.id] = found;
    const covered = givenOf(item, found);
    if (covered) given[item.id] = covered;
  }
  return {
    list,
    items,
    lists: others,
    gifts,
    given,
    // Where the owner's own secret of the list's event stands, once its day is over
    eventSecret: listEvent?.canReveal
      ? { lifted: listEvent.secretLifted, autoRevealOn: listEvent.autoRevealOn }
      : null,
    events: events.map(({ id, name, kind, date }) => ({ id, name, kind, date })),
    shareLinks: links.filter((link) => link.scope === "list" && link.listId === list.id && link.active),
  };
};

export const actions: Actions = {
  add: (event) => quickAdd(event, event.params.id),
  // Series (docs/series.md): a volume added, wishes put in, one taken out, the series undone
  addVolume: (event) => quickAdd(event),
  gather: (event) => gatherVolumes(event),
  takeOut: (event) => takeOutVolume(event),
  ungroup: (event) => ungroupSeries(event),
  moveVolume: (event) => moveVolume(event, event.params.id),
  status: (event) => setItemStatus(event),
  edit: (event) => editItem(event),
  move: (event) => moveItem(event, event.params.id),
  // To another list, moved with everything or copied (docs/move-copy.md)
  transfer: (event) => sendToList(event, event.params.id),
  order: (event) => orderItems(event, event.params.id),
  refresh: (event) => refreshItem(event),
  refreshAll: (event) => refreshList(event, event.params.id),
  settings: (event) => saveListSettings(event, event.params.id),
  // The event it is for (docs/events.md): one chosen, or one made from the list
  listEvent: (event) => saveListEvent(event, event.params.id),
  newEvent: (event) => createListEvent(event, event.params.id),
  // The easy-to-type address of a public list (docs/addresses.md)
  // and of its share links, from its settings; a link revoked from its danger zone
  address: (event) => saveListPageAddress(event, event.params.id),
  removeAddress: (event) => removeListPageAddress(event, event.params.id),
  revoke: (event) => revokeShareLink(event),
  reveal: (event) => revealList(event, event.params.id),
  archive: (event) => archiveList(event, event.params.id),
  deleteList: (event) => deleteList(event, event.params.id),
  deleteItem: (event) => deleteItem(event),
};
