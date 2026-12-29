import { fail, type RequestEvent } from "@sveltejs/kit";

import type { AccountInvitation } from "#lib/types.ts";

import { ApiError, apiJson } from "./api.ts";

type FormEvent = Pick<RequestEvent, "request" | "getClientAddress" | "url" | "cookies" | "locals">;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Loose on purpose: the API checks the address, this only catches a slip of the finger
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Invites a relative to have an account (docs/authentication.md): the email goes to them alone. */
export async function inviteRelative(event: FormEvent) {
  const form = await event.request.formData();
  const name = String(form.get("name") ?? "").trim();
  const email = String(form.get("email") ?? "").trim();
  const refuse = (status: number, error: string) => fail(status, { invite: { error, name, email } });
  if (!name || name.length > 80) return refuse(400, "invalid_name");
  if (email.length > 254 || !EMAIL.test(email)) return refuse(400, "invalid_email");
  try {
    const sent = await apiJson<AccountInvitation>(event, "/manage/invitations", {
      method: "POST",
      body: { email, name },
    });
    return { invite: { sent: { name: sent.name, email: sent.email } } };
  } catch (failure) {
    if (!(failure instanceof ApiError)) throw failure;
    return refuse(failure.status, failure.code === "invalid_request" ? "invalid_email" : failure.code);
  }
}

/** The email again, with a new link: the former one stops. */
export async function resendInvitation(event: FormEvent) {
  const id = String((await event.request.formData()).get("id") ?? "");
  if (!UUID.test(id)) return fail(400, { invite: { error: "not_found" } });
  try {
    const sent = await apiJson<AccountInvitation>(event, `/manage/invitations/${id}/resend`, {
      method: "POST",
    });
    return { invite: { sent: { name: sent.name, email: sent.email } } };
  } catch (failure) {
    if (failure instanceof ApiError) return fail(failure.status, { invite: { error: failure.code } });
    throw failure;
  }
}

/** Its link stops, and the address is forgotten. */
export async function cancelInvitation(event: FormEvent) {
  const form = await event.request.formData();
  const id = String(form.get("id") ?? "");
  const name = String(form.get("name") ?? "").slice(0, 80);
  if (!UUID.test(id)) return fail(400, { invite: { error: "not_found" } });
  try {
    await apiJson(event, `/manage/invitations/${id}`, { method: "DELETE" });
    return { invite: { cancelled: name } };
  } catch (failure) {
    if (failure instanceof ApiError) return fail(failure.status, { invite: { error: failure.code } });
    throw failure;
  }
}
