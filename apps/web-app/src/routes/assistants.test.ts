import { afterEach, describe, expect, it, vi } from "vitest";

import { fakeApi, fakeEvent, json, outcome } from "../test/event.ts";
import { actions as settings, load as settingsPage } from "./(app)/reglages/+page.server.ts";
import { GET as metadata } from "./[x+2e]well-known/oauth-authorization-server/auth/+server.ts";
import { actions, load } from "./autoriser/+page.server.ts";
import { GET as signIn } from "./autoriser/connexion/+server.ts";

// Assistants connect to the MCP server by OAuth (docs/mcp.md)
const ID = "5b1f3f2e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const QUERY = "client_id=abc&scope=wishes%3Aread+wishes%3Awrite&exp=1&sig=x%2By%3D";
const asked = {
  name: "Claude",
  site: "claude.ai",
  reads: true,
  writes: true,
  scopes: ["wishes:read", "wishes:write", "offline_access"],
};

afterEach(() => vi.unstubAllGlobals());

const run = (handler: unknown, event: unknown) =>
  outcome(() => (handler as (event: unknown) => unknown)(event));

describe("the consent page", () => {
  const signedIn = {
    "GET /manage/me": () => json({ email: "lea@example.test" }),
    "POST /manage/connected-apps/request": () => json(asked),
  };

  it("says who asks, for what, to the person signed in", async () => {
    const api = fakeApi(signedIn);
    const { event } = fakeEvent({ url: `https://app.test/autoriser?${QUERY}` });
    expect((await run(load, event)).value).toEqual({
      request: { name: "Claude", site: "claude.ai", writes: true, query: QUERY },
      me: "lea@example.test",
    });
    // The signature covers the address as it came
    expect(api.calls[1]?.body).toEqual({ query: QUERY });
    expect(event.headers["cache-control"]).toBe("private, no-store");
  });

  it("asks to sign in first, and shows nothing of a request that isn't valid", async () => {
    fakeApi({ "GET /manage/me": () => json({ error: "unauthenticated" }, 401) });
    const at = (url: string) => fakeEvent({ url }).event;
    expect((await run(load, at(`https://app.test/autoriser?${QUERY}`))).thrown).toMatchObject({
      status: 303,
      location: `/autoriser/connexion?${QUERY}`,
    });
    expect((await run(load, at("https://app.test/autoriser"))).value).toEqual({ request: null, me: null });

    fakeApi({
      ...signedIn,
      "POST /manage/connected-apps/request": () => json({ error: "invalid_oauth_request" }, 400),
    });
    expect((await run(load, at("https://app.test/autoriser?sig=no"))).value).toEqual({
      request: null,
      me: null,
    });
  });

  const answering = (form: Record<string, string>) =>
    fakeEvent({ url: `https://app.test/autoriser?/answer&${QUERY}`, form }).event;

  it("sends the answer, and gives the application's address to go back to", async () => {
    const back = "https://claude.ai/api/mcp/auth_callback?code=abc";
    const api = fakeApi({
      ...signedIn,
      "POST /auth/oauth2/consent": () => json({ redirect: true, url: back }),
    });
    expect((await run(actions.answer, answering({ accept: "true" }))).value).toEqual({
      accepted: true,
      back,
    });
    expect(api.calls.at(-1)?.body).toEqual({ accept: true, oauth_query: QUERY });

    await run(actions.answer, answering({ accept: "true", readOnly: "on" }));
    expect(api.calls.at(-1)?.body).toEqual({
      accept: true,
      oauth_query: QUERY,
      scope: "wishes:read offline_access",
    });

    expect((await run(actions.answer, answering({ accept: "false", readOnly: "on" }))).value).toEqual({
      accepted: false,
      back,
    });
    expect(api.calls.at(-1)?.body).toEqual({ accept: false, oauth_query: QUERY });
  });

  it("never opens an address that would run in the page, but opens an application's own", async () => {
    const answeredWith = (url: unknown, status = 200) => {
      fakeApi({ ...signedIn, "POST /auth/oauth2/consent": () => json({ url }, status) });
      return run(actions.answer, answering({ accept: "true" }));
    };
    for (const url of ["javascript:alert(1)", "data:text/html,x", "not an address", undefined])
      expect((await answeredWith(url)).value).toMatchObject({ status: 400, data: { error: "failed" } });
    expect((await answeredWith("https://claude.ai/", 500)).value).toMatchObject({ status: 400 });
    expect((await answeredWith("cursor://callback?code=a")).value).toMatchObject({ accepted: true });

    fakeApi({ "GET /manage/me": signedIn["GET /manage/me"] });
    expect((await run(actions.answer, answering({ accept: "true" }))).value).toMatchObject({
      data: { error: "invalid_oauth_request" },
    });
  });
});

describe("signing in on the way", () => {
  const goes = async (query: string) => {
    const { thrown } = await run(
      signIn,
      fakeEvent({ url: `https://app.test/autoriser/connexion?${query}` }).event,
    );
    return new URL(thrown?.location ?? "", "https://app.test").searchParams.get("retour");
  };

  it("starts the request again once signed in, without its signature nor « sign in again »", async () => {
    expect(await goes("client_id=abc&state=1*&exp=1&ba_iat=2&ba_pl=3&sig=x&max_age=0&prompt=login")).toBe(
      "/auth/oauth2/authorize?client_id=abc&state=1%2A",
    );
    expect(await goes("client_id=abc&prompt=login+consent")).toBe(
      "/auth/oauth2/authorize?client_id=abc&prompt=consent",
    );
  });
});

it("tells an assistant how to connect", async () => {
  const api = fakeApi({
    "GET /auth/.well-known/oauth-authorization-server": () => json({ issuer: "https://app.test/auth" }),
  });
  const { event } = fakeEvent({ url: "https://app.test/.well-known/oauth-authorization-server/auth" });
  const { value } = await run(metadata, event);
  expect(await (value as Response).json()).toEqual({ issuer: "https://app.test/auth" });
  expect(api.calls).toHaveLength(1);
});

describe("the assistants of the settings", () => {
  const assistants = { address: "https://api.test/mcp", apps: [] };

  it("shows them where the server has an MCP address", async () => {
    fakeApi({
      "GET /manage/connected-apps": () => json(assistants),
      "GET /auth/passkey/list-user-passkeys": () => json([]),
    });
    const { event } = fakeEvent();
    const me = { features: { images: false, mcp: true } };
    expect((await run(settingsPage, { ...event, parent: async () => ({ me }) })).value).toMatchObject({
      assistants,
    });
  });

  it("disconnects one", async () => {
    fakeApi({ [`DELETE /manage/connected-apps/${ID}`]: () => new Response(null, { status: 204 }) });
    const sent = (id: string) => fakeEvent({ form: { id, name: "Claude" } }).event;
    expect((await run(settings.disconnectApp, sent(ID))).value).toEqual({ app: { disconnected: "Claude" } });
    expect((await run(settings.disconnectApp, sent("../me"))).value).toMatchObject({ status: 400 });
    expect((await run(settings.disconnectApp, sent(ID.replace("5b", "6b")))).value).toMatchObject({
      status: 404,
      data: { app: { error: "not_found" } },
    });
  });
});
