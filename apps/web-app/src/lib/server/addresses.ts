import { fail, redirect, type RequestEvent } from "@sveltejs/kit";
import { addressProblem, normalizeAddress } from "@wishalia/domain";

import { apiFetch } from "./api.ts";

/**
 * The actions of the readable addresses (docs/addresses.md), for a share link (`/manage/share-links/
 * <id>/address`) and for a public list's open link (`/manage/lists/<id>/address`). What failed comes
 * back under `address`, with the link it is about, so that the page shows it next to that one.
 */

type FormEvent = Pick<RequestEvent, "request" | "getClientAddress" | "url" | "cookies" | "locals">;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AddressFailure {
  id: string;
  error: string;
  typed: string;
  /** The address it was to take the place of; null for one more. */
  replaces: string | null;
  suggestions: string[];
}

/** A share link, or the open link of a public list or event. */
export type AddressKind = "share-links" | "lists" | "events";

/** The API's path for the address of a share link, or of a list's or event's open link. */
const pathOf = (kind: AddressKind, id: string) => `/manage/${kind}/${id}/address`;

export type SentAddress =
  { ok: true; saved: string } | { ok: false; status: number; failure: AddressFailure };

/**
 * Sends the address the owner typed; checked here first, then by the API (it may be taken). It takes
 * the place of the one named, or is added.
 */
export async function sendAddress(
  event: FormEvent,
  kind: AddressKind,
  id: string,
  typed: string,
  replaces: string | null = null,
): Promise<SentAddress> {
  const text = typed.trim().slice(0, 200);
  const failed = (status: number, error: string, suggestions: string[] = []): SentAddress => ({
    ok: false,
    status,
    failure: { id, error, typed: text, replaces, suggestions },
  });
  if (!UUID.test(id)) return failed(400, "not_found");
  const problem = addressProblem(normalizeAddress(text));
  if (problem) return failed(400, problem);
  const response = await apiFetch(event, pathOf(kind, id), {
    method: "PUT",
    body: { address: text, replaces },
  });
  if (response.status === 401) redirect(303, `/connexion?retour=${encodeURIComponent(event.url.pathname)}`);
  const payload = (await response.json().catch(() => null)) as {
    error?: string;
    reason?: string;
    suggestions?: string[];
  } | null;
  if (!response.ok) {
    const code =
      payload?.error === "address_invalid" ? (payload.reason ?? "invalid") : (payload?.error ?? "unknown");
    const free = (payload?.suggestions ?? []).filter((one) => addressProblem(one) === null);
    return failed(response.status, code, free);
  }
  return { ok: true, saved: normalizeAddress(text) };
}

/** The address the form is about: the one to change or remove, none for one more. */
const named = (form: FormData, field: string) => String(form.get(field) ?? "").slice(0, 200) || null;

/** An address of a link, or of a list's open link, as the form sends it. */
export async function saveAddress(event: FormEvent, kind: AddressKind, fixedId?: string) {
  const form = await event.request.formData();
  const id = fixedId ?? String(form.get("id") ?? "");
  const sent = await sendAddress(event, kind, id, String(form.get("address") ?? ""), named(form, "replaces"));
  if (!sent.ok) return fail(sent.status, { address: sent.failure });
  return { address: { id, saved: sent.saved } };
}

/** Removes one: the link keeps working by its long address. */
export async function removeAddress(event: FormEvent, kind: AddressKind, fixedId?: string) {
  const form = await event.request.formData();
  return dropAddress(event, kind, fixedId ?? String(form.get("id") ?? ""), named(form, "address"));
}

async function dropAddress(event: FormEvent, kind: AddressKind, id: string, address: string | null) {
  const failed = (status: number, error: string) =>
    fail(status, { address: { id, error, typed: "", replaces: address, suggestions: [] } });
  if (!UUID.test(id) || !address) return failed(400, "not_found");
  const response = await apiFetch(event, `${pathOf(kind, id)}?address=${encodeURIComponent(address)}`, {
    method: "DELETE",
  });
  if (response.status === 401) redirect(303, `/connexion?retour=${encodeURIComponent(event.url.pathname)}`);
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { error?: string } | null;
    return failed(response.status, payload?.error ?? "unknown");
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

/** Saves an address of a share link of the list, or of its open link. */
export async function saveListPageAddress(event: FormEvent, listId: string) {
  const { form, kind, id } = await onListPage(event, listId);
  const sent = await sendAddress(event, kind, id, String(form.get("address") ?? ""), named(form, "replaces"));
  if (!sent.ok) return fail(sent.status, { address: sent.failure });
  return { address: { id, saved: sent.saved } };
}

/** Removes an address of a share link of the list, or of its open link. */
export async function removeListPageAddress(event: FormEvent, listId: string) {
  const { form, kind, id } = await onListPage(event, listId);
  return dropAddress(event, kind, id, named(form, "address"));
}
