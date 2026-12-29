import { fail, redirect } from "@sveltejs/kit";

import { ApiError, apiJson } from "#lib/server/api.ts";
import type { Invitation, List, WishEvent } from "#lib/types.ts";

import type { Actions, PageServerLoad } from "./$types";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The shape of a token (base64url, as the API makes them): anything else is not worth asking. */
const TOKEN = /^[A-Za-z0-9_-]{20,100}$/;

/**
 * An invitation link to an event (docs/events.md), opened by someone signed in: what it is for,
 * then joining it, with one of their lists if they want. Signed out, the API's 401 sends them to
 * sign in first and back here.
 */
export const load: PageServerLoad = async (event) => {
  const { token } = event.params;
  // The token stays out of every cache, and out of the address another site would be told
  event.setHeaders({ "cache-control": "private, no-store", "referrer-policy": "no-referrer" });
  if (!TOKEN.test(token)) return { invitation: null, lists: [] };
  try {
    const [invitation, lists] = await Promise.all([
      apiJson<Invitation>(event, "/manage/events/invitation", { method: "POST", body: { token } }),
      apiJson<List[]>(event, "/manage/lists"),
    ]);
    event.locals.christmas = invitation.kind === "christmas";
    return {
      invitation,
      // A frozen list stays with its event (docs/frozen-lists.md)
      lists: lists
        .filter((list) => !list.frozen)
        .map((list) => ({ id: list.id, name: list.name, event: list.event?.name ?? null })),
    };
  } catch (failure) {
    if (failure instanceof ApiError && (failure.status === 404 || failure.status === 400)) {
      return { invitation: null, lists: [] };
    }
    throw failure;
  }
};

export const actions: Actions = {
  join: async (event) => {
    const { token } = event.params;
    if (!TOKEN.test(token)) return fail(404, { join: { error: "invitation_not_found" } });
    const listId = String((await event.request.formData()).get("listId") ?? "");
    let joined: WishEvent;
    try {
      joined = await apiJson<WishEvent>(event, "/manage/events/join", { method: "POST", body: { token } });
      if (UUID.test(listId)) {
        await apiJson(event, `/manage/lists/${listId}`, { method: "PATCH", body: { eventId: joined.id } });
      }
    } catch (failure) {
      if (failure instanceof ApiError) return fail(failure.status, { join: { error: failure.code } });
      throw failure;
    }
    redirect(303, `/evenements/${joined.id}`);
  },
};
