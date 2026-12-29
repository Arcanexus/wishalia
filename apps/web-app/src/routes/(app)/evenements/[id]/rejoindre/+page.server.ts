import { fail, redirect } from "@sveltejs/kit";

import { ApiError, apiJson } from "#lib/server/api.ts";
import type { Invitation, List, WishEvent } from "#lib/types.ts";

import type { Actions, PageServerLoad } from "./$types";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A public event (docs/events.md), opened from its open link or the home page's search: anyone
 * signed in may join it, with one of their lists, and come back after leaving. A private event
 * answers like a missing one: it takes its invitation link.
 */
export const load: PageServerLoad = async (event) => {
  const { id } = event.params;
  if (!UUID.test(id)) return { invitation: null, lists: [] };
  try {
    const [invitation, lists] = await Promise.all([
      apiJson<Invitation>(event, `/manage/events/${id}/join`),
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
    if (failure instanceof ApiError && failure.status === 404) return { invitation: null, lists: [] };
    throw failure;
  }
};

export const actions: Actions = {
  join: async (event) => {
    const { id } = event.params;
    if (!UUID.test(id)) return fail(404, { join: { error: "not_found" } });
    const listId = String((await event.request.formData()).get("listId") ?? "");
    let joined: WishEvent;
    try {
      joined = await apiJson<WishEvent>(event, `/manage/events/${id}/join`, { method: "POST" });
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
