import { fail, redirect } from "@sveltejs/kit";

import { ApiError, apiJson } from "#lib/server/api.ts";
import { quickAdd, setItemStatus } from "#lib/server/items.ts";
import { deleteList, restoreList } from "#lib/server/lists.ts";
import { aboutEvent, eventsToCome, newListIn } from "#lib/server/new-list.ts";
import type { List, Participation, WishEvent } from "#lib/types.ts";

import type { Actions, PageServerLoad } from "./$types";

export const load: PageServerLoad = async (event) => {
  const [lists, archived, participations, events] = await Promise.all([
    apiJson<List[]>(event, "/manage/lists"),
    apiJson<List[]>(event, "/manage/lists?archived=true"),
    apiJson<Participation[]>(event, "/manage/participations"),
    apiJson<WishEvent[]>(event, "/manage/events"),
  ]);
  return { lists, archived, participations, events: eventsToCome(events) };
};

export const actions: Actions = {
  add: (event) => quickAdd(event),
  status: (event) => setItemStatus(event),
  restoreList: (event) => restoreList(event),
  deleteList: (event) => deleteList(event),

  createList: async (event) => {
    const { list: wanted, values, error, about } = newListIn(await event.request.formData());
    if (!wanted) return fail(400, { createList: { error, about, values } });
    let list: List;
    try {
      list = await apiJson<List>(event, "/manage/lists", { method: "POST", body: wanted });
    } catch (failure) {
      if (failure instanceof ApiError) {
        const about = wanted.event && aboutEvent(failure.code) ? "event" : "list";
        return fail(failure.status, { createList: { error: failure.code, about, values } });
      }
      throw failure;
    }
    redirect(303, `/listes/${list.id}`);
  },
};
