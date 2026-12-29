import { fail, redirect } from "@sveltejs/kit";

import { apiFetch, forwardSetCookies } from "#lib/server/api.ts";
import type { Me } from "#lib/types.ts";

import type { Actions, PageServerLoad } from "./$types";

/** The shape of a token (base64url, as the API makes them): anything else is not worth asking. */
const TOKEN = /^[A-Za-z0-9_-]{20,100}$/;

/**
 * An invitation to have an account (docs/authentication.md), opened from its email: who invites,
 * and one button. Opening the page changes nothing, since mail scanners open links too.
 */
export const load: PageServerLoad = async (event) => {
  const { token } = event.params;
  // The token stays out of every cache, and out of the address another site would be told
  event.setHeaders({ "cache-control": "private, no-store", "referrer-policy": "no-referrer" });
  if (!TOKEN.test(token)) return { invitation: null, signedInAs: null };
  const [answer, session] = await Promise.all([
    apiFetch(event, "/auth/invitation", { method: "POST", body: { token } }),
    apiFetch(event, "/manage/me"),
  ]);
  return {
    invitation: answer.ok
      ? ((await answer.json()) as { email: string; name: string; inviter: string })
      : null,
    // On a shared device, or the inviter's own: accepting would take the place of their session
    signedInAs: session.ok ? ((await session.json()) as Me).displayName : null,
  };
};

export const actions: Actions = {
  /** Makes the account and signs in: no second email. */
  accept: async (event) => {
    const { token } = event.params;
    const name = String((await event.request.formData()).get("name") ?? "").trim();
    if (!name || name.length > 80) return fail(400, { error: "invalid_name", name });
    if (!TOKEN.test(token)) return fail(404, { error: "invitation_not_found", name });
    // Never over someone's session: they sign out first
    if ((await apiFetch(event, "/manage/me")).ok) return fail(409, { error: "signed_in", name });
    const response = await apiFetch(event, "/auth/invitation/accept", {
      method: "POST",
      body: { token, name },
    });
    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      return fail(response.status, { error: payload?.error ?? "unknown", name });
    }
    forwardSetCookies(event.cookies, response);
    redirect(303, "/");
  },
};
