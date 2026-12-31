import { fail } from "@sveltejs/kit";
import { MODE_CHOICES, THEME_CHOICES, type ModeChoice, type ThemeChoice } from "@wishalia/domain";
import { LOCALE_CHOICES, type LocaleChoice } from "@wishalia/i18n";

import { ApiError, apiJson } from "#lib/server/api.ts";
import { cancelInvitation, inviteRelative, resendInvitation } from "#lib/server/invitations.ts";
import { deletePasskey, listPasskeys, PASSKEY_NAME_MAX, renamePasskey } from "#lib/server/passkeys.ts";
import { LOCALE_COOKIE, MODE_COOKIE, THEME_COOKIE, writePreference } from "#lib/server/preferences.ts";
import type { AccountInvitation, ApiToken, ConnectedApp, Me } from "#lib/types.ts";

import type { Actions, PageServerLoad } from "./$types";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The REST API v1 is on only with its own host (hosts.api): without it, no token to manage. */
const apiOrigin = () => process.env.API_ORIGIN ?? null;

export const load: PageServerLoad = async (event) => {
  const origin = apiOrigin();
  const { me } = await event.parent();
  const [passkeys, tokens, invitations, assistants] = await Promise.all([
    listPasskeys(event),
    origin ? apiJson<ApiToken[]>(event, "/manage/api-tokens") : [],
    // Only an owner of the server invites (docs/authentication.md)
    me.features?.invitations ? apiJson<AccountInvitation[]>(event, "/manage/invitations") : null,
    me.features?.mcp
      ? apiJson<{ address: string; apps: ConnectedApp[] }>(event, "/manage/connected-apps")
      : null,
  ]);
  return { apiOrigin: origin, passkeys, tokens, invitations, assistants };
};

export const actions: Actions = {
  invite: (event) => inviteRelative(event),
  resendInvitation: (event) => resendInvitation(event),
  cancelInvitation: (event) => cancelInvitation(event),

  /** Name, theme, mode and language: with the account, and on this device at once. */
  display: async (event) => {
    const form = await event.request.formData();
    const displayName = String(form.get("displayName") ?? "").trim();
    const theme = String(form.get("theme") ?? "") as ThemeChoice;
    const mode = String(form.get("mode") ?? "") as ModeChoice;
    // A form without the field (an older page) keeps the language as it is
    const locale = form.has("locale") ? (String(form.get("locale")) as LocaleChoice) : null;
    if (!displayName || displayName.length > 80) return fail(400, { display: { error: "invalid_name" } });
    if (
      !THEME_CHOICES.includes(theme) ||
      !MODE_CHOICES.includes(mode) ||
      (locale !== null && !LOCALE_CHOICES.includes(locale))
    ) {
      return fail(400, { display: { error: "invalid_request" } });
    }
    const me = await apiJson<Me>(event, "/manage/me", {
      method: "PATCH",
      body: { displayName, theme, mode, ...(locale ? { locale } : {}) },
    });
    const secure = event.url.protocol === "https:";
    writePreference(event.cookies, THEME_COOKIE, me.theme, secure);
    writePreference(event.cookies, MODE_COOKIE, me.mode, secure);
    if (locale === "auto") event.cookies.delete(LOCALE_COOKIE, { path: "/" });
    else if (locale) writePreference(event.cookies, LOCALE_COOKIE, locale, secure);
    return { display: { saved: true } };
  },

  /** A personal access token for a script: shown once, only its hash is kept. */
  createToken: async (event) => {
    const form = await event.request.formData();
    const name = String(form.get("name") ?? "").trim();
    const expiresInDays = Number(form.get("expiresInDays") ?? 90);
    const readOnly = form.get("readOnly") === "on";
    const values = { name, expiresInDays, readOnly };
    if (!name || name.length > 60) return fail(400, { token: { error: "invalid_name", ...values } });
    if (!Number.isInteger(expiresInDays) || expiresInDays < 1 || expiresInDays > 365) {
      return fail(400, { token: { error: "invalid_days", ...values } });
    }
    try {
      const created = await apiJson<ApiToken & { token: string }>(event, "/manage/api-tokens", {
        method: "POST",
        body: values,
      });
      return { token: { created: { name: created.name, token: created.token } } };
    } catch (failure) {
      if (failure instanceof ApiError)
        return fail(failure.status, { token: { error: failure.code, ...values } });
      throw failure;
    }
  },

  revokeToken: async (event) => {
    const id = String((await event.request.formData()).get("id") ?? "");
    if (!UUID.test(id)) return fail(400, { revoke: { error: "invalid_request" } });
    try {
      const token = await apiJson<ApiToken>(event, `/manage/api-tokens/${id}/revoke`, { method: "POST" });
      return { revoke: { name: token.name } };
    } catch (failure) {
      if (failure instanceof ApiError) return fail(failure.status, { revoke: { error: failure.code } });
      throw failure;
    }
  },

  /** An assistant loses its access at once (docs/mcp.md). */
  disconnectApp: async (event) => {
    const form = await event.request.formData();
    const id = String(form.get("id") ?? "");
    const name = String(form.get("name") ?? "").slice(0, 80);
    if (!UUID.test(id)) return fail(400, { app: { error: "invalid_request" } });
    try {
      await apiJson(event, `/manage/connected-apps/${id}`, { method: "DELETE" });
      return { app: { disconnected: name } };
    } catch (failure) {
      if (failure instanceof ApiError) return fail(failure.status, { app: { error: failure.code } });
      throw failure;
    }
  },

  /** A clearer name, such as « Téléphone de Marie »: the device only knows its own. */
  renamePasskey: async (event) => {
    const form = await event.request.formData();
    const id = String(form.get("id") ?? "");
    const name = String(form.get("name") ?? "").trim();
    if (!UUID.test(id)) return fail(400, { passkey: { error: "invalid_request" } });
    if (!name || name.length > PASSKEY_NAME_MAX) return fail(400, { passkey: { error: "invalid_name", id } });
    try {
      await renamePasskey(event, id, name);
      return { passkey: { renamed: name } };
    } catch (failure) {
      if (failure instanceof ApiError) return fail(failure.status, { passkey: { error: failure.code, id } });
      throw failure;
    }
  },

  /** For good: that device can no longer sign in, and the magic link remains. */
  deletePasskey: async (event) => {
    const form = await event.request.formData();
    const id = String(form.get("id") ?? "");
    const name = String(form.get("name") ?? "").slice(0, PASSKEY_NAME_MAX);
    if (!UUID.test(id)) return fail(400, { passkey: { error: "invalid_request" } });
    try {
      await deletePasskey(event, id);
      return { passkey: { deleted: name } };
    } catch (failure) {
      if (failure instanceof ApiError) return fail(failure.status, { passkey: { error: failure.code, id } });
      throw failure;
    }
  },
};
