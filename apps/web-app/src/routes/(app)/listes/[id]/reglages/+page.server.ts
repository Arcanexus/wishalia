import { error } from "@sveltejs/kit";
import { appMessages } from "@wishalia/i18n/messages/app";

import { removeListPageAddress, saveListPageAddress } from "#lib/server/addresses.ts";
import { apiJson } from "#lib/server/api.ts";
import {
  archiveList,
  createListEvent,
  deleteList,
  revealList,
  saveListEvent,
  saveListSettings,
} from "#lib/server/lists.ts";
import { eventsToCome } from "#lib/server/new-list.ts";
import { revokeShareLink } from "#lib/server/share-links.ts";
import type { List, ShareLink, WishEvent } from "#lib/types.ts";

import type { Actions, PageServerLoad } from "./$types";

/** A list's settings, on a page of their own (docs/management-app.md, « List settings »). */
export const load: PageServerLoad = async (event) => {
  // What the forms saved as they change load again
  event.depends("wishalia:list");
  const [lists, events, links] = await Promise.all([
    apiJson<List[]>(event, "/manage/lists"),
    // The events the list may be for (docs/events.md)
    apiJson<WishEvent[]>(event, "/manage/events"),
    apiJson<ShareLink[]>(event, "/manage/share-links"),
  ]);
  // Someone else's list, a deleted one or a mistyped address: the same answer
  const list = lists.find((candidate) => candidate.id === event.params.id);
  if (!list) error(404, appMessages(event.locals.locale).missing.list);
  // A theme the owner forces on the list colours the whole page (docs/branding.md)
  event.locals.listTheme = list.theme;
  return {
    list,
    // Those the list may be for: a past one takes no list any more
    eventChoices: eventsToCome(events),
    shareLinks: links.filter((link) => link.scope === "list" && link.listId === list.id && link.active),
  };
};

export const actions: Actions = {
  settings: (event) => saveListSettings(event, event.params.id),
  // The event it is for (docs/events.md): one chosen, or one made from the list
  listEvent: (event) => saveListEvent(event, event.params.id),
  newEvent: (event) => createListEvent(event, event.params.id),
  // The easy-to-type address of a public list (docs/addresses.md)
  // and of its share links; a link revoked from the danger zone
  address: (event) => saveListPageAddress(event, event.params.id),
  removeAddress: (event) => removeListPageAddress(event, event.params.id),
  revoke: (event) => revokeShareLink(event),
  reveal: (event) => revealList(event, event.params.id),
  archive: (event) => archiveList(event, event.params.id),
  deleteList: (event) => deleteList(event, event.params.id),
};
