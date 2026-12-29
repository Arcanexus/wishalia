import { afterEach, describe, expect, it, vi } from "vitest";

import { fakeApi, fakeEvent, json, outcome } from "../test/event.ts";
import { actions as settings, load as settingsPage } from "./(app)/reglages/+page.server.ts";
import { actions, load } from "./invitation/[token]/+page.server.ts";

// A relative gets an account by an owner's invitation (docs/authentication.md)
const ID = "5b1f3f2e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const TOKEN = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-ab";
const mamie = { id: ID, email: "mamie@example.test", name: "Mamie", expired: false };
const signedOut = () => json({ error: "unauthenticated" }, 401);

afterEach(() => vi.unstubAllGlobals());

const run = (handler: unknown, event: unknown) =>
  outcome(() => (handler as (event: unknown) => unknown)(event));

describe("inviting from the settings", () => {
  const at = (form: Record<string, string>) => fakeEvent({ form }).event;

  it("shows an owner the invitations that wait", async () => {
    fakeApi({
      "GET /manage/invitations": () => json([mamie]),
      "GET /auth/passkey/list-user-passkeys": () => json([]),
    });
    const { event } = fakeEvent();
    const owner = { ...event, parent: async () => ({ me: { features: { invitations: true } } }) };
    expect((await run(settingsPage, owner)).value).toMatchObject({ invitations: [mamie] });
  });

  it("sends the invitation, sends it again, and cancels it", async () => {
    const api = fakeApi({
      "POST /manage/invitations": () => json(mamie, 201),
      [`POST /manage/invitations/${ID}/resend`]: () => json(mamie),
      [`DELETE /manage/invitations/${ID}`]: () => new Response(null, { status: 204 }),
    });
    const sent = { invite: { sent: { name: "Mamie", email: "mamie@example.test" } } };
    expect((await run(settings.invite, at({ name: " Mamie ", email: "mamie@example.test " }))).value).toEqual(
      sent,
    );
    expect(api.calls[0]?.body).toEqual({ name: "Mamie", email: "mamie@example.test" });
    expect((await run(settings.resendInvitation, at({ id: ID }))).value).toEqual(sent);
    expect((await run(settings.cancelInvitation, at({ id: ID, name: "Mamie" }))).value).toEqual({
      invite: { cancelled: "Mamie" },
    });
  });

  it("keeps what was typed when it is refused", async () => {
    const api = fakeApi({ "POST /manage/invitations": () => json({ error: "has_account" }, 409) });
    const typed = { name: "Mamie", email: "mamie@example.test" };
    expect((await run(settings.invite, at(typed))).value).toMatchObject({
      status: 409,
      data: { invite: { error: "has_account", ...typed } },
    });
    expect((await run(settings.invite, at({ ...typed, name: "" }))).value).toMatchObject({
      data: { invite: { error: "invalid_name" } },
    });
    expect((await run(settings.invite, at({ ...typed, email: "mamie" }))).value).toMatchObject({
      data: { invite: { error: "invalid_email" } },
    });
    expect(api.calls).toHaveLength(1);
    fakeApi({ "POST /manage/invitations": () => json({ error: "invalid_request" }, 400) });
    expect((await run(settings.invite, at(typed))).value).toMatchObject({
      data: { invite: { error: "invalid_email" } },
    });
    for (const action of [settings.resendInvitation, settings.cancelInvitation]) {
      expect((await run(action, at({ id: "nope" }))).value).toMatchObject({ status: 400 });
      expect((await run(action, at({ id: ID }))).value).toMatchObject({
        status: 404,
        data: { invite: { error: "not_found" } },
      });
    }
  });
});

describe("an invitation's page", () => {
  const at = (token = TOKEN, form?: Record<string, string>) =>
    fakeEvent({ url: `https://app.test/invitation/${token}`, params: { token }, ...(form ? { form } : {}) });
  const invitation = { email: "mamie@example.test", name: "Mamie", inviter: "Alex" };

  it("says who invites, accepts nothing by itself, and keeps the token private", async () => {
    const api = fakeApi({
      "POST /auth/invitation": () => json(invitation),
      "GET /manage/me": signedOut,
    });
    const { event } = at();
    expect((await run(load, event)).value).toEqual({ invitation, signedInAs: null });
    expect(api.calls.map((call) => call.path)).not.toContain("/auth/invitation/accept");
    expect(event.headers["referrer-policy"]).toBe("no-referrer");
  });

  it("never takes the place of someone's session", async () => {
    const api = fakeApi({
      "POST /auth/invitation": () => json(invitation),
      "GET /manage/me": () => json({ displayName: "Alex" }),
    });
    expect((await run(load, at().event)).value).toEqual({ invitation, signedInAs: "Alex" });
    expect((await run(actions.accept, at(TOKEN, { name: "Mamie" }).event)).value).toMatchObject({
      status: 409,
      data: { error: "signed_in" },
    });
    expect(api.calls.map((call) => call.path)).not.toContain("/auth/invitation/accept");
  });

  it("makes the account and signs in", async () => {
    const api = fakeApi({
      "GET /manage/me": signedOut,
      "POST /auth/invitation/accept": () =>
        new Response(null, {
          status: 204,
          headers: { "set-cookie": "__Secure-wishalia.session_token=s; Path=/; HttpOnly; Secure" },
        }),
    });
    const { event, setCookies } = at(TOKEN, { name: " Mamie Jo " });
    expect((await run(actions.accept, event)).thrown).toMatchObject({ status: 303, location: "/" });
    expect(api.calls.at(-1)?.body).toEqual({ token: TOKEN, name: "Mamie Jo" });
    expect(setCookies[0]?.name).toBe("__Secure-wishalia.session_token");
  });

  it("says an ended or malformed one no longer works", async () => {
    fakeApi({ "GET /manage/me": signedOut });
    expect((await run(load, at().event)).value).toEqual({ invitation: null, signedInAs: null });
    expect((await run(load, at("short").event)).value).toEqual({ invitation: null, signedInAs: null });
    expect((await run(actions.accept, at("short", { name: "M" }).event)).value).toMatchObject({
      status: 404,
    });
    expect((await run(actions.accept, at(TOKEN, { name: " " }).event)).value).toMatchObject({
      data: { error: "invalid_name" },
    });
    expect((await run(actions.accept, at(TOKEN, { name: "M" }).event)).value).toMatchObject({
      status: 404,
      data: { error: "not_found" },
    });
  });
});
