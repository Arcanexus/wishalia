import { error, fail, type RequestEvent } from "@sveltejs/kit";
import { appMessages } from "@wishalia/i18n/messages/app";

import { removeAddress, saveAddress } from "#lib/server/addresses.ts";
import { ApiError, apiJson } from "#lib/server/api.ts";
import { giftsFor, givenOf, historiesOf, readEventForm } from "#lib/server/events.ts";
import type { Gift, Given, Item, List, WishEvent } from "#lib/types.ts";

import type { Actions, PageServerLoad } from "./$types";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ApiEvent = Pick<RequestEvent, "request" | "getClientAddress" | "url" | "cookies" | "locals">;

/** The API's refusals become a message on the page; anything else is a real error. */
async function attempt<T>(key: string, run: () => Promise<T>) {
  try {
    return { value: await run() };
  } catch (failure) {
    if (failure instanceof ApiError)
      return { failure: fail(failure.status, { [key]: { error: failure.code } }) };
    throw failure;
  }
}

async function itemIdFrom(event: ApiEvent) {
  const itemId = String((await event.request.formData()).get("itemId") ?? "");
  return UUID.test(itemId) ? itemId : null;
}

export const load: PageServerLoad = async (event) => {
  const { id } = event.params;
  const NOT_FOUND = appMessages(event.locals.locale).missing.event;
  if (!UUID.test(id)) error(404, NOT_FOUND);
  const [events, lists] = await Promise.all([
    apiJson<WishEvent[]>(event, "/manage/events"),
    apiJson<List[]>(event, "/manage/lists"),
  ]);
  const found = events.find((candidate) => candidate.id === id);
  if (!found) error(404, NOT_FOUND);
  event.locals.christmas = found.kind === "christmas";
  // Who left only sees their secret, to lift it by hand (docs/events.md)
  if (found.left) {
    return { event: found, selected: [], choices: [], gifts: {}, given: {}, attachable: [], listNames: {} };
  }

  const [selected, ...byList] = await Promise.all([
    apiJson<Item[]>(event, `/manage/events/${id}/items`),
    ...lists.map((list) => apiJson<Item[]>(event, `/manage/lists/${list.id}/items`)),
  ]);
  const chosen = new Set(selected.map((item) => item.id));
  // What can still be chosen: the open items of each list, not already in the event
  const choices = lists
    .map((list, index) => ({
      list: { id: list.id, name: list.name },
      // A volume comes with its series, never alone (docs/series.md)
      items: (byList[index] ?? []).filter(
        (item) => item.status === "open" && !item.parentId && !chosen.has(item.id),
      ),
    }))
    .filter((group) => group.items.length > 0);

  // Who gave what: only once the secret is lifted, and the API gives nothing before (anti-spoil)
  const gifts: Record<string, Gift[]> = {};
  const given: Record<string, Given> = {};
  if (found.secretLifted) {
    // A series was given volume by volume: its gifts are those of its volumes
    const all = byList.flat();
    const givenTo = (item: Item) =>
      item.kind === "series" ? all.filter((volume) => volume.parentId === item.id) : [item];
    const histories = await historiesOf(
      event,
      selected.flatMap(givenTo).map((one) => one.id),
    );
    for (const item of selected) {
      gifts[item.id] = givenTo(item).flatMap((one) => giftsFor(histories[one.id] ?? [], [id]));
      // Complete or not, over every event it was given for, unless it can be given at each of them
      const covering = giftsFor(histories[item.id] ?? [], item.repeatable ? [id] : undefined);
      const covered = (gifts[item.id]?.length ?? 0) > 0 ? givenOf(item, covering) : null;
      if (covered) given[item.id] = covered;
    }
  }

  // The lists that may join it: the person's others, whatever event they are for now
  const attachable = lists
    .filter((list) => list.event?.id !== id)
    .map((list) => ({ id: list.id, name: list.name, event: list.event?.name ?? null }));
  const listNames = Object.fromEntries(lists.map((list) => [list.id, list.name]));
  return { event: found, selected, choices, gifts, given, attachable, listNames };
};

export const actions: Actions = {
  update: async (event) => {
    const { fields, failure, form } = await readEventForm(event, "update");
    if (failure) return failure;
    const frozen = form.get("frozen") === "1";
    // Once the secret is lifted the date and the delay are frozen: only the name and the type change
    const body = frozen ? { name: fields.name, kind: fields.kind } : fields;
    const result = await attempt("update", () =>
      apiJson<WishEvent>(event, `/manage/events/${event.params.id}`, { method: "PATCH", body }),
    );
    return result.failure ?? { update: { saved: true } };
  },

  addItem: async (event) => {
    const itemId = await itemIdFrom(event);
    if (!itemId) return fail(400, { items: { error: "invalid_request" } });
    const result = await attempt("items", () =>
      apiJson(event, `/manage/events/${event.params.id}/items/${itemId}`, { method: "PUT" }),
    );
    return result.failure ?? { items: { added: itemId } };
  },

  removeItem: async (event) => {
    const itemId = await itemIdFrom(event);
    if (!itemId) return fail(400, { items: { error: "invalid_request" } });
    const result = await attempt("items", () =>
      apiJson(event, `/manage/events/${event.params.id}/items/${itemId}`, { method: "DELETE" }),
    );
    return result.failure ?? { items: { removed: itemId } };
  },

  /** A list of the person for the event: all its items are in it, its day is the list's end. */
  attachList: async (event) => {
    const listId = String((await event.request.formData()).get("listId") ?? "");
    if (!UUID.test(listId)) return fail(400, { lists: { error: "invalid_request" } });
    const result = await attempt("lists", () =>
      apiJson(event, `/manage/lists/${listId}`, { method: "PATCH", body: { eventId: event.params.id } }),
    );
    return result.failure ?? { lists: { attached: listId } };
  },

  detachList: async (event) => {
    const listId = String((await event.request.formData()).get("listId") ?? "");
    if (!UUID.test(listId)) return fail(400, { lists: { error: "invalid_request" } });
    const result = await attempt("lists", () =>
      apiJson(event, `/manage/lists/${listId}`, { method: "PATCH", body: { eventId: null } }),
    );
    return result.failure ?? { lists: { detached: listId } };
  },

  /**
   * A new invitation link, for the organiser: shown once (only its hash is kept), it replaces
   * the former one. Opened by someone signed in, it lets them join (docs/events.md).
   */
  invite: async (event) => {
    const result = await attempt("invite", () =>
      apiJson<{ token: string }>(event, `/manage/events/${event.params.id}/invitation`, { method: "POST" }),
    );
    if (result.failure) return result.failure;
    return {
      invite: { url: new URL(`/evenements/rejoindre/${result.value.token}`, event.url.origin).toString() },
    };
  },

  stopInvite: async (event) => {
    const result = await attempt("invite", () =>
      apiJson(event, `/manage/events/${event.params.id}/invitation`, { method: "DELETE" }),
    );
    return result.failure ?? { invite: { stopped: true } };
  },

  /** Public (anyone may join, its open link) or private (its invitation link): the organiser's. */
  visibility: async (event) => {
    const visibility = String((await event.request.formData()).get("visibility") ?? "");
    if (visibility !== "public" && visibility !== "private") {
      return fail(400, { visibility: { error: "invalid_request" } });
    }
    const result = await attempt("visibility", () =>
      apiJson<WishEvent>(event, `/manage/events/${event.params.id}`, {
        method: "PATCH",
        body: { visibility },
      }),
    );
    return result.failure ?? { visibility: { saved: visibility } };
  },

  /** The easy-to-type address of a public event's open link (docs/addresses.md). */
  address: (event) => saveAddress(event, "events", event.params.id),
  removeAddress: (event) => removeAddress(event, "events", event.params.id),

  /** Leaves it: the person's lists go with them, and their secret lifts by hand only. */
  leave: async (event) => {
    const form = await event.request.formData();
    if (form.get("confirm") !== "oui") return fail(400, { leave: { error: "confirm" } });
    const result = await attempt("leave", () =>
      apiJson<WishEvent>(event, `/manage/events/${event.params.id}/leave`, { method: "POST" }),
    );
    return result.failure ?? { leave: { left: true } };
  },

  /** Back into a public event after leaving it. */
  rejoin: async (event) => {
    const result = await attempt("leave", () =>
      apiJson<WishEvent>(event, `/manage/events/${event.params.id}/join`, { method: "POST" }),
    );
    return result.failure ?? { leave: { rejoined: true } };
  },

  /** Final: from then on the owner sees who gave what for this event. */
  reveal: async (event) => {
    const form = await event.request.formData();
    if (form.get("confirm") !== "oui") return fail(400, { reveal: { error: "confirm" } });
    const result = await attempt("reveal", () =>
      apiJson<WishEvent>(event, `/manage/events/${event.params.id}/reveal`, { method: "POST" }),
    );
    return result.failure ?? { reveal: { lifted: true } };
  },
};
