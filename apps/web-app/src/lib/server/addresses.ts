import { fail, redirect, type RequestEvent } from "@sveltejs/kit";
import { addressProblem, normalizeAddress } from "@wishalia/domain";

import { apiFetch } from "./api.ts";

/**
 * The actions of a readable address (docs/addresses.md), for a share link (`/manage/share-links/
 * <id>/address`) and for a public list's open link (`/manage/lists/<id>/address`). What failed comes
 * back under `address`, with the link it is about, so that the page shows it next to that one.
 */

type FormEvent = Pick<RequestEvent, "request" | "getClientAddress" | "url" | "cookies" | "locals">;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AddressFailure {
  id: string;
  error: string;
  typed: string;
  suggestions: string[];
}

/** A share link, or the open link of a public list or event. */
export type AddressKind = "share-links" | "lists" | "events";

/** The API's path for the address of a share link, or of a list's or event's open link. */
const pathOf = (kind: AddressKind, id: string) => `/manage/${kind}/${id}/address`;

export type SentAddress =
  { ok: true; saved: string } | { ok: false; status: number; failure: AddressFailure };

/** Sends the address the owner typed; checked here first, then by the API (it may be taken). */
export async function sendAddress(
  event: FormEvent,
  kind: AddressKind,
  id: string,
  typed: string,
): Promise<SentAddress> {
  const text = typed.trim().slice(0, 200);
  const failed = (status: number, error: string, suggestions: string[] = []): SentAddress => ({
    ok: false,
    status,
    failure: { id, error, typed: text, suggestions },
  });
  if (!UUID.test(id)) return failed(400, "not_found");
  const problem = addressProblem(normalizeAddress(text));
  if (problem) return failed(400, problem);
  const response = await apiFetch(event, pathOf(kind, id), { method: "PUT", body: { address: text } });
  if (response.status === 401) redirect(303, `/connexion?retour=${encodeURIComponent(event.url.pathname)}`);
  const payload = (await response.json().catch(() => null)) as {
    error?: string;
    reason?: string;
    suggestions?: string[];
    address?: string | null;
    openAddress?: string | null;
  } | null;
  if (!response.ok) {
    const code =
      payload?.error === "address_invalid" ? (payload.reason ?? "invalid") : (payload?.error ?? "unknown");
    const free = (payload?.suggestions ?? []).filter((one) => addressProblem(one) === null);
    return failed(response.status, code, free);
  }
  const saved = (kind === "share-links" ? payload?.address : payload?.openAddress) ?? normalizeAddress(text);
  return { ok: true, saved };
}

/** The address of a link, or of a list's open link, as the form sends it. */
export async function saveAddress(event: FormEvent, kind: AddressKind, fixedId?: string) {
  const form = await event.request.formData();
  const id = fixedId ?? String(form.get("id") ?? "");
  const sent = await sendAddress(event, kind, id, String(form.get("address") ?? ""));
  if (!sent.ok) return fail(sent.status, { address: sent.failure });
  return { address: { id, saved: sent.saved } };
}

/** Removes it: the link keeps working by its long address. */
export async function removeAddress(event: FormEvent, kind: AddressKind, fixedId?: string) {
  const form = await event.request.formData();
  return dropAddress(event, kind, fixedId ?? String(form.get("id") ?? ""));
}

async function dropAddress(event: FormEvent, kind: AddressKind, id: string) {
  if (!UUID.test(id)) return fail(400, { address: { id, error: "not_found", typed: "", suggestions: [] } });
  const response = await apiFetch(event, pathOf(kind, id), { method: "DELETE" });
  if (response.status === 401) redirect(303, `/connexion?retour=${encodeURIComponent(event.url.pathname)}`);
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { error?: string } | null;
    return fail(response.status, {
      address: { id, error: payload?.error ?? "unknown", typed: "", suggestions: [] },
    });
  }
  return { address: { id, removed: true } };
}

/**
 * On a list's page (its settings, docs/management-app.md, « List settings »): the form names a share link of the list by its
 * id, or nothing for the list's own open link.
 */
async function onListPage(event: FormEvent, listId: string) {
  const form = await event.request.formData();
  const id = String(form.get("id") ?? "");
  const kind: AddressKind = id ? "share-links" : "lists";
  return { form, kind, id: id || listId };
}

/** Saves the address of a share link of the list, or of its open link. */
export async function saveListPageAddress(event: FormEvent, listId: string) {
  const { form, kind, id } = await onListPage(event, listId);
  const sent = await sendAddress(event, kind, id, String(form.get("address") ?? ""));
  if (!sent.ok) return fail(sent.status, { address: sent.failure });
  return { address: { id, saved: sent.saved } };
}

/** Removes the address of a share link of the list, or of its open link. */
export async function removeListPageAddress(event: FormEvent, listId: string) {
  const { kind, id } = await onListPage(event, listId);
  return dropAddress(event, kind, id);
}
