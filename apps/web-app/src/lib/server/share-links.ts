import { fail, type RequestEvent } from "@sveltejs/kit";

import type { ShareLink } from "#lib/types.ts";

import { ApiError, apiJson } from "./api.ts";

type FormEvent = Pick<RequestEvent, "request" | "getClientAddress" | "url" | "cookies" | "locals">;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Revokes a share link, for good: the guest's link then answers like an unknown one. From the
 * « Partage » page, and from the danger zone of a list's settings.
 */
export async function revokeShareLink(event: FormEvent) {
  const id = String((await event.request.formData()).get("id") ?? "");
  if (!UUID.test(id)) return fail(400, { revoke: { error: "invalid_request" } });
  try {
    const link = await apiJson<ShareLink>(event, `/manage/share-links/${id}/revoke`, { method: "POST" });
    return { revoke: { audience: link.audience } };
  } catch (failure) {
    if (failure instanceof ApiError) return fail(failure.status, { revoke: { error: failure.code } });
    throw failure;
  }
}
