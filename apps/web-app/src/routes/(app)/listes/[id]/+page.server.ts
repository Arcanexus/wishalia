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
import { giftsFor, historiesOf } from "#lib/server/events.ts";
import { giftsView } from "#lib/server/gifts-view.ts";
import { eventsToCome } from "#lib/server/new-list.ts";
import { sentTo, transferable } from "#lib/server/transfer.ts";
import type { Gift, Item, List, ShareLink, WishEvent } from "#lib/types.ts";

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
  // The lists an item can move to: never a frozen one (docs/frozen-lists.md)
  const others = lists.filter((candidate) => !candidate.archivedAt && !candidate.frozen);

  // Who gave what, where the secret is lifted: the API gives nothing before (anti-spoil). Once the
  // secret of the list's event is lifted, or the list's own when it is for none, every wish shows as
  // the guests see it, with its gifts (docs/events.md). Otherwise, the gifts made outside any event
  // show under the wishes whose secret is lifted: each received one (the default), or all of them.
  // A wish that goes on from a frozen list shows what came with it, for as much as is no longer
  // secret (docs/move-copy.md).
  const listEvent = events.find((candidate) => candidate.id === list.event?.id);
  const revealed = listEvent ? listEvent.secretLifted : list.secretLifted;
  const lifted = items.filter(
    (item) =>
      revealed ||
      item.origin?.how === "continues" ||
      (list.revealMode === "manual" ? list.secretLifted : item.status === "received"),
  );
  const histories = await historiesOf(
    event,
    lifted.map((item) => item.id),
  );
  const gifts: Record<string, Gift[]> = {};
  if (!revealed) {
    for (const item of lifted) {
      const came = item.origin?.how === "continues";
      gifts[item.id] = giftsFor(histories[item.id] ?? [], came ? undefined : [null]);
    }
  }
  return {
    list,
    items,
    lists: others,
    gifts,
    given: revealed ? giftsView(items, histories, listEvent?.id ?? null) : null,
    // The wishes that can go to another list, and what was sent just now (docs/move-copy.md)
    transferable: transferable(list, items, revealed ? histories : null, listEvent?.id ?? null).map(
      (item) => item.id,
    ),
    sent: sentTo(event.url.searchParams, others),
    // Where the owner's own secret of the list's event stands, once its day is over
    eventSecret: listEvent?.canReveal
      ? { lifted: listEvent.secretLifted, autoRevealOn: listEvent.autoRevealOn }
      : null,
    events: events.map(({ id, name, kind, date }) => ({ id, name, kind, date })),
    // Those the list may be for: a past one takes no list any more
    eventChoices: eventsToCome(events),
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
