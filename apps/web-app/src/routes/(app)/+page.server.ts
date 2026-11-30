import { fail, redirect } from "@sveltejs/kit";

import { ApiError, apiJson } from "#lib/server/api.ts";
import { quickAdd, setItemStatus } from "#lib/server/items.ts";
import { deleteList, restoreList } from "#lib/server/lists.ts";
import type { List, Participation } from "#lib/types.ts";

import type { Actions, PageServerLoad } from "./$types";

export const load: PageServerLoad = async (event) => {
  const [lists, archived, participations] = await Promise.all([
    apiJson<List[]>(event, "/manage/lists"),
    apiJson<List[]>(event, "/manage/lists?archived=true"),
    apiJson<Participation[]>(event, "/manage/participations"),
  ]);
  return { lists, archived, participations };
};

export const actions: Actions = {
  add: (event) => quickAdd(event),
  status: (event) => setItemStatus(event),
  restoreList: (event) => restoreList(event),
  deleteList: (event) => deleteList(event),

  createList: async (event) => {
    const form = await event.request.formData();
    const name = String(form.get("name") ?? "").trim();
    if (!name || name.length > 100) return fail(400, { createList: { error: "invalid_name", name } });
    let list: List;
    try {
      list = await apiJson<List>(event, "/manage/lists", { method: "POST", body: { name } });
    } catch (failure) {
      if (failure instanceof ApiError)
        return fail(failure.status, { createList: { error: failure.code, name } });
      throw failure;
    }
    redirect(303, `/listes/${list.id}`);
  },
};
