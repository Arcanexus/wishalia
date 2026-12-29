import { fail, redirect, type RequestEvent } from "@sveltejs/kit";

import type { CreatedShareLink, ShareLink } from "#lib/types.ts";

import { ApiError, apiFetch, apiJson, forwardSetCookies } from "./api.ts";
import { qrPath } from "./qr.ts";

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

/**
 * A link just made or renewed, as the page shows it, once: only its hash is kept. With a QR code
 * to scan from a phone, or to print for a grandparent.
 */
export function shownOnce(
  link: CreatedShareLink,
  readable: { address: string; url: string } | null = null,
  addressError: { error: string; typed: string; suggestions: string[] } | null = null,
) {
  return {
    id: link.id,
    audience: link.audience,
    url: link.url,
    readable,
    addressError,
    qr: qrPath(readable?.url ?? link.url),
  };
}

/**
 * A new long address for a link whose own was lost: it cannot be shown again. The link stays the
 * same otherwise, with its readable address and the gifts made through it. Marks this device as
 * the owner's too, like making a link (spec §3).
 */
export async function renewShareLink(event: FormEvent) {
  const id = String((await event.request.formData()).get("id") ?? "");
  if (!UUID.test(id)) return fail(400, { renew: { error: "invalid_request" } });
  const response = await apiFetch(event, `/manage/share-links/${id}/renew`, { method: "POST" });
  if (response.status === 401) redirect(303, "/connexion?retour=%2Fpartage");
  const payload = (await response.json().catch(() => null)) as (CreatedShareLink & { error?: string }) | null;
  if (!response.ok || !payload) {
    return fail(response.status, { renew: { error: payload?.error ?? "unknown" } });
  }
  forwardSetCookies(event.cookies, response);
  const { address, addressUrl } = payload;
  return {
    created: shownOnce(payload, address && addressUrl ? { address, url: addressUrl } : null),
  };
}
