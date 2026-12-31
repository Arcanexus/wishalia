import { createHash, randomBytes } from "node:crypto";

import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { schema } from "@wishalia/db";
import { eq } from "drizzle-orm";
import type { InjectOptions } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestApp, OWNER_EMAIL, signIn, type TestApp } from "../../test/app.js";

const OTHER_EMAIL = "other-owner@example.test";
const API_HOST = "api.wishalia.test";
const API = `https://${API_HOST}`;
const APP = "https://app.wishalia.test";
const CALLBACK = "https://assistant.example/callback";

let t: TestApp;
let owner: string;
let other: string;
/** The API as an assistant reaches it: a real HTTP server. */
let base: string;

beforeAll(async () => {
  t = await createTestApp({
    OWNER_EMAILS: `${OWNER_EMAIL},${OTHER_EMAIL}`,
    API_ORIGIN: API,
    API_RATE_LIMIT: "1000",
  });
  owner = await signIn(t, OWNER_EMAIL);
  other = await signIn(t, OTHER_EMAIL);
  base = await t.app.listen({ port: 0, host: "127.0.0.1" });
}, 30_000);

afterAll(async () => {
  await t.close();
});

async function send(options: InjectOptions) {
  const response = await t.app.inject(options);
  const json = response.headers["content-type"]?.toString().includes("application/json");
  return {
    status: response.statusCode,
    headers: response.headers,
    body: json && response.body ? response.json() : null,
  };
}
const manage = (cookie: string, method: "GET" | "POST" | "PATCH" | "DELETE", url: string, payload?: object) =>
  send({ method, url: `/manage${url}`, headers: { cookie }, ...(payload ? { payload } : {}) });
const onApi = (method: "GET" | "POST", url: string, payload?: object | string, headers: object = {}) =>
  send({ method, url, headers: { host: API_HOST, ...headers }, ...(payload ? { payload } : {}) });

async function personalToken(cookie: string, readOnly = false): Promise<string> {
  return (await manage(cookie, "POST", "/api-tokens", { name: "Assistant", readOnly })).body.token;
}

/** An assistant connected with a token, on the version of the protocol it speaks. */
async function assistant(token: string, mode: "legacy" | "auto" = "auto") {
  const client = new Client({ name: "test", version: "1.0.0" }, { versionNegotiation: { mode } });
  await client.connect(
    new StreamableHTTPClientTransport(new URL("/mcp", base), {
      requestInit: { headers: { authorization: `Bearer ${token}` } },
    }),
  );
  return {
    client,
    tools: async () => (await client.listTools()).tools,
    call: async (name: string, args: object = {}) => {
      const result = await client.callTool({ name, arguments: args as Record<string, unknown> });
      const [content] = result.content as { text: string }[];
      let body: unknown = content?.text;
      try {
        body = JSON.parse(content?.text ?? "null");
      } catch {
        // A message of the SDK: its own words
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return { refused: result.isError === true, body: body as any };
    },
  };
}

const form = { "content-type": "application/x-www-form-urlencoded" };
const query = (values: Record<string, string>) => new URLSearchParams(values).toString();

/** What Claude or ChatGPT do: register, send the person to consent, exchange the code. */
async function register(payload: object = {}) {
  return onApi("POST", "/oauth/register", {
    client_name: "Claude",
    redirect_uris: [CALLBACK],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
    ...payload,
  });
}
async function authorize(cookie: string | null, clientId: string, values: Record<string, string> = {}) {
  const verifier = randomBytes(32).toString("base64url");
  const response = await send({
    method: "GET",
    url: `/auth/oauth2/authorize?${query({
      response_type: "code",
      client_id: clientId,
      redirect_uri: CALLBACK,
      scope: "wishes:read wishes:write offline_access",
      state: "abc",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
      resource: `${API}/mcp`,
      ...values,
    })}`,
    // As the management app passes it on: by fetch
    headers: { ...(cookie ? { cookie } : {}), accept: "*/*", "sec-fetch-mode": "cors" },
  });
  return { verifier, status: response.status, location: new URL(String(response.headers.location), APP) };
}
const consent = (cookie: string, page: URL, body: object) =>
  send({
    method: "POST",
    url: "/auth/oauth2/consent",
    headers: { cookie, origin: APP },
    payload: { oauth_query: page.search.slice(1), ...body },
  });
const exchange = (values: Record<string, string>) => onApi("POST", "/oauth/token", query(values), form);

async function connect(cookie: string, scope?: string) {
  const clientId = (await register()).body.client_id as string;
  const { verifier, location } = await authorize(cookie, clientId);
  expect(location.pathname).toBe("/autoriser");
  const accepted = await consent(cookie, location, { accept: true, ...(scope ? { scope } : {}) });
  expect(accepted.status).toBe(200);
  const back = new URL(accepted.body.url);
  expect(back.origin + back.pathname).toBe(CALLBACK);
  expect(back.searchParams.get("state")).toBe("abc");
  expect(back.searchParams.get("iss")).toBe(`${APP}/auth`);
  const grant = {
    grant_type: "authorization_code",
    client_id: clientId,
    redirect_uri: CALLBACK,
    code: back.searchParams.get("code") ?? "",
    code_verifier: verifier,
    resource: `${API}/mcp`,
  };
  const tokens = await exchange(grant);
  expect(tokens.status).toBe(200);
  return { clientId, grant, tokens: tokens.body as { access_token: string; refresh_token: string } };
}

describe("/mcp with a personal access token", () => {
  it("offers its tools and works on the owner's lists", async () => {
    const claude = await assistant(await personalToken(owner));
    expect(claude.client.getInstructions()).toContain("never available here");
    expect((await claude.tools()).map((tool) => tool.name).sort()).toEqual([
      "add_wish",
      "archive_wish",
      "copy_wishes",
      "create_event",
      "create_list",
      "get_wish",
      "list_events",
      "list_lists",
      "list_wishes",
      "move_wishes",
      "update_wish",
    ]);

    const list = (await claude.call("create_list", { name: "Noël" })).body;
    expect(list).toEqual({
      id: list.id,
      name: "Noël",
      wishCount: 0,
      visibility: "private",
      event: null,
      frozen: false,
    });
    const added = await claude.call("add_wish", {
      input: "Une lampe https://example.com/lampe",
      listId: list.id,
      price: 24.9,
      notes: "Laiton",
    });
    expect(added.body).toMatchObject({
      listId: list.id,
      title: "Une lampe",
      price: 24.9,
      notes: "Laiton",
      status: "open",
      duplicateOf: [],
    });
    const id = added.body.id as string;
    expect((await claude.call("update_wish", { itemId: id, price: null })).body).toMatchObject({
      price: null,
      notes: "Laiton",
    });
    expect((await claude.call("archive_wish", { itemId: id, archived: true })).body.status).toBe("archived");
    expect((await claude.call("archive_wish", { itemId: id, archived: false })).body.status).toBe("open");
    expect((await claude.call("list_wishes", { listId: list.id })).body).toHaveLength(1);
    expect((await claude.call("get_wish", { itemId: id })).body.url).toBe("https://example.com/lampe");

    const birthday = (await claude.call("create_list", { name: "Anniversaire" })).body.id;
    expect((await claude.call("copy_wishes", { itemIds: [id], listId: birthday })).body.done).toBe(true);
    expect((await claude.call("list_wishes", { listId: birthday })).body).toHaveLength(1);
    expect((await claude.call("list_wishes", { listId: list.id })).body).toHaveLength(1);
    expect((await claude.call("move_wishes", { itemIds: [id], listId: birthday })).refused).toBe(false);
    expect((await claude.call("list_wishes", { listId: birthday })).body).toHaveLength(2);

    const day = new Date(Date.now() + 20 * 24 * 3600 * 1000).toISOString().slice(0, 10);
    const event = await claude.call("create_event", { name: "Réveillon", kind: "christmas", date: day });
    expect(event.body).toMatchObject({ name: "Réveillon", role: "organizer", lists: [] });
    expect(JSON.stringify(event.body)).not.toMatch(/openUrl|secret/i);
    expect((await claude.call("list_events")).body).toHaveLength(1);
    expect((await claude.call("list_lists")).body).toHaveLength(2);
    expect((await claude.call("list_lists", { archived: true })).body).toEqual([]);
  });

  it("speaks the protocol of 2026-07-28, and the one of 2025 to older assistants", async () => {
    const token = await personalToken(owner);
    const recent = await assistant(token);
    expect(recent.client.getNegotiatedProtocolVersion()).toBe("2026-07-28");
    const older = await assistant(token, "legacy");
    expect(older.client.getNegotiatedProtocolVersion()).toMatch(/^2025-/);
    expect(await older.tools()).toHaveLength(11);
    expect((await older.call("list_lists")).body.length).toBeGreaterThan(0);
  });

  it("tells a refusal in words, and never reaches someone else's lists", async () => {
    const claude = await assistant(await personalToken(owner));
    const theirs = (await manage(other, "POST", "/lists", { name: "Privée" })).body.id;
    expect(await claude.call("list_wishes", { listId: theirs })).toEqual({
      refused: true,
      body: { error: "Nothing of the user has this id." },
    });
    expect((await claude.call("list_wishes", { listId: "../me" })).refused).toBe(true);
    expect((await claude.call("add_wish", { input: "Un vélo", listId: theirs })).refused).toBe(true);
  });

  it("leaves a received wish, whose secret is lifted, to the app", async () => {
    const claude = await assistant(await personalToken(owner));
    const id = (await claude.call("add_wish", { input: "Un livre" })).body.id;
    await manage(owner, "PATCH", `/items/${id}`, { status: "received" });
    expect((await claude.call("archive_wish", { itemId: id, archived: false })).body.error).toContain("app");
    expect((await claude.call("update_wish", { itemId: id, status: "received" })).body).not.toHaveProperty(
      "secretLifted",
    );
  });

  it("only shows a read-only token what reads", async () => {
    const claude = await assistant(await personalToken(owner, true));
    const tools = await claude.tools();
    expect(tools).toHaveLength(4);
    expect(tools.every((tool) => tool.annotations?.readOnlyHint)).toBe(true);
    await expect(claude.call("add_wish", { input: "Non" })).rejects.toThrow();
  });

  it("answers 401 with where to sign in, whatever the cookie", async () => {
    const missing = await onApi(
      "POST",
      "/mcp",
      { jsonrpc: "2.0", id: 1, method: "tools/list" },
      { cookie: owner },
    );
    expect(missing.status).toBe(401);
    expect(missing.headers["www-authenticate"]).toBe(
      `Bearer realm="wishalia", resource_metadata="${API}/.well-known/oauth-protected-resource/mcp", scope="wishes:read wishes:write"`,
    );
    const wrong = await onApi("GET", "/mcp", undefined, { authorization: "Bearer wso_nope" });
    expect(wrong.headers["www-authenticate"]).toContain('error="invalid_token"');
  });
});

describe("connecting an assistant with OAuth", () => {
  it("is described where assistants look", async () => {
    const resource = await onApi("GET", "/.well-known/oauth-protected-resource/mcp");
    expect(resource.body).toMatchObject({
      resource: `${API}/mcp`,
      authorization_servers: [`${APP}/auth`],
    });
    const server = await send({ method: "GET", url: "/auth/.well-known/oauth-authorization-server" });
    expect(server.body).toMatchObject({
      issuer: `${APP}/auth`,
      authorization_endpoint: `${APP}/auth/oauth2/authorize`,
      token_endpoint: `${API}/oauth/token`,
      registration_endpoint: `${API}/oauth/register`,
      code_challenge_methods_supported: ["S256"],
    });
  });

  it("gives access once the person agrees, renews it, and stops it at once when they disconnect it", async () => {
    const { clientId, grant, tokens } = await connect(owner);
    expect(tokens.access_token).toMatch(/^wso_/);
    const claude = await assistant(tokens.access_token);
    expect(await claude.tools()).toHaveLength(11);
    expect((await claude.call("add_wish", { input: "Une guitare" })).body.title).toBe("Une guitare");

    // Only for /mcp
    const v1 = await onApi("GET", "/v1/me", undefined, { authorization: `Bearer ${tokens.access_token}` });
    expect(v1.status).toBe(401);

    const renew = { grant_type: "refresh_token", client_id: clientId, refresh_token: tokens.refresh_token };
    const renewed = await exchange(renew);
    expect(renewed.status).toBe(200);
    expect(renewed.body.refresh_token).not.toBe(tokens.refresh_token);
    const again = await assistant(renewed.body.access_token);

    // Nothing given is stored as it is
    const stored = JSON.stringify(await t.db.select().from(schema.oauthRefreshTokens));
    expect(stored).not.toContain(tokens.refresh_token.slice(4));

    const listed = await manage(owner, "GET", "/connected-apps");
    expect(listed.body).toMatchObject({
      address: `${API}/mcp`,
      apps: [{ name: "Claude", site: "assistant.example", readOnly: false }],
    });
    expect(listed.body.apps[0].lastUsedAt).toMatch(/^20/);
    const { id } = listed.body.apps[0];
    expect((await manage(other, "GET", "/connected-apps")).body.apps).toEqual([]);
    expect((await manage(other, "DELETE", `/connected-apps/${id}`)).status).toBe(404);
    expect((await manage(owner, "DELETE", `/connected-apps/${id}`)).status).toBe(204);
    await expect(again.call("list_lists")).rejects.toThrow();
    expect((await exchange({ ...renew, refresh_token: renewed.body.refresh_token })).status).toBe(400);
    // The code had served
    expect((await exchange(grant)).status).toBe(400);
  });

  it("only reads when the person says so, even if more was asked", async () => {
    const { tokens } = await connect(other, "wishes:read offline_access");
    expect(await (await assistant(tokens.access_token)).tools()).toHaveLength(4);
    expect((await manage(other, "GET", "/connected-apps")).body.apps[0].readOnly).toBe(true);
  });

  it("ends an access token after an hour", async () => {
    const { tokens } = await connect(owner);
    await t.db.update(schema.oauthAccessTokens).set({ expiresAt: new Date(Date.now() - 1000) });
    await expect(assistant(tokens.access_token)).rejects.toThrow();
  });

  it("refuses a token made for another resource", async () => {
    const { tokens } = await connect(owner);
    await t.db.update(schema.oauthAccessTokens).set({ resources: ["https://elsewhere.example/mcp"] });
    await expect(assistant(tokens.access_token)).rejects.toThrow();
  });

  it("asks to sign in first, and says who asks on the consent page", async () => {
    const clientId = (await register()).body.client_id as string;
    expect((await authorize(null, clientId)).location.pathname).toBe("/autoriser/connexion");
    const { location } = await authorize(owner, clientId);
    const ask = (search: string) =>
      manage(owner, "POST", "/connected-apps/request", { query: search.slice(1) });
    expect((await ask(location.search)).body).toMatchObject({
      name: "Claude",
      site: "assistant.example",
      reads: true,
      writes: true,
    });
    const tampered = location.search.replace("assistant.example", "evil.example");
    expect((await ask(tampered)).status).toBe(400);
    const refused = await consent(owner, location, { accept: false });
    expect(new URL(refused.body.url).searchParams.get("error")).toBe("access_denied");
    // Nobody agrees for someone else: the origin, then the signature
    expect((await consent(owner, new URL(`${APP}/autoriser${tampered}`), { accept: true })).status).toBe(400);
    const foreign = await send({
      method: "POST",
      url: "/auth/oauth2/consent",
      headers: { cookie: owner, origin: "https://evil.example" },
      payload: { oauth_query: location.search.slice(1), accept: true },
    });
    expect(foreign.status).toBe(403);
  });

  it("never sends a code to an address that was not registered, nor without PKCE", async () => {
    const clientId = (await register()).body.client_id as string;
    const elsewhere = await authorize(owner, clientId, { redirect_uri: "https://evil.example/" });
    expect(elsewhere.location.href).toBe(`${APP}/autoriser`);
    const plain = await authorize(owner, clientId, { code_challenge: "", code_challenge_method: "" });
    expect(plain.location.searchParams.get("error")).toBe("invalid_request");
    const unknown = await authorize(owner, "nobody");
    expect(unknown.location.href).toBe(`${APP}/autoriser`);
  });

  it("registers what an application may say of itself, and nothing the server would fetch", async () => {
    const made = await register({
      jwks_uri: "https://evil.example/keys",
      logo_uri: "https://evil.example/x",
    });
    expect(made.status).toBe(201);
    const [row] = await t.db
      .select()
      .from(schema.oauthClients)
      .where(eq(schema.oauthClients.clientId, made.body.client_id));
    expect(row).toMatchObject({ jwksUri: null, icon: null, name: "Claude" });
    expect((await register({ redirect_uris: ["javascript:alert(1)"] })).status).toBe(400);
    expect((await register({ redirect_uris: ["http://evil.example/"] })).status).toBe(400);
    expect((await register({ redirect_uris: [] })).body.error).toBe("invalid_redirect_uri");
    expect((await register({ token_endpoint_auth_method: "private_key_jwt" })).status).toBe(400);
    expect((await register({ redirect_uris: ["http://127.0.0.1:4000/cb"] })).status).toBe(201);
    expect((await exchange({ grant_type: "refresh_token", client_assertion: "x" })).status).toBe(401);
    expect((await onApi("POST", "/oauth/token", { grant_type: "refresh_token" })).status).toBe(400);
    let status = 0;
    for (let i = 0; i < 22 && status !== 429; i += 1) status = (await register()).status;
    expect(status).toBe(429);
  });

  it("closes the plugin's other routes, and the internal ones on the API's host", async () => {
    for (const url of ["/auth/oauth2/get-clients", "/auth/oauth2/userinfo", "/auth/admin/oauth2/resources"]) {
      expect((await send({ method: "GET", url, headers: { cookie: owner } })).status).toBe(404);
    }
    for (const url of ["/auth/oauth2/register", "/auth/oauth2/create-client", "/auth/oauth2/token"]) {
      const response = await send({
        method: "POST",
        url,
        headers: { cookie: owner, origin: APP },
        payload: {},
      });
      expect(response.status).toBe(404);
    }
    expect((await onApi("GET", "/auth/get-session")).status).toBe(404);
    expect((await onApi("GET", "/manage/me", undefined, { cookie: owner })).status).toBe(404);
    expect((await onApi("GET", "/mcpx")).status).toBe(404);
  });
});

describe("without the MCP server", () => {
  it("opens nothing", async () => {
    const off = await createTestApp({ API_ORIGIN: API, MCP_ENABLED: "false" });
    const cookie = await signIn(off, OWNER_EMAIL);
    const get = async (url: string, headers: Record<string, string>) =>
      (await off.app.inject({ method: "GET", url, headers })).statusCode;
    expect(await get("/mcp", { host: API_HOST })).toBe(404);
    expect(await get("/.well-known/oauth-protected-resource", { host: API_HOST })).toBe(404);
    expect(await get("/auth/oauth2/authorize?client_id=x", { cookie })).toBe(404);
    expect(await get("/manage/connected-apps", { cookie })).toBe(404);
    expect((await off.app.inject({ url: "/manage/me", headers: { cookie } })).json().features.mcp).toBe(
      false,
    );
    await off.close();
  }, 30_000);
});

describe("under /api of the management app's host", () => {
  const ROOT = `${APP}/api`;
  let under: TestApp;
  beforeAll(async () => {
    under = await createTestApp({ OWNER_EMAILS: OWNER_EMAIL, API_ORIGIN: ROOT });
  }, 30_000);
  afterAll(() => under.close());

  const outside = (method: "GET" | "POST", url: string, headers: object = {}, payload?: object | string) =>
    under.app.inject({
      method,
      url,
      headers: { host: new URL(APP).host, ...headers },
      ...(payload ? { payload } : {}),
    });

  it("says where everything is, from /mcp on", async () => {
    const refused = await outside("POST", "/api/mcp");
    expect(refused.statusCode).toBe(401);
    // At the root of the host, as RFC 9728 has it: an assistant may look there without being told
    const metadata = "/.well-known/oauth-protected-resource/api/mcp";
    expect(refused.headers["www-authenticate"]).toContain(`resource_metadata="${APP}${metadata}"`);
    expect((await outside("GET", metadata)).json()).toMatchObject({
      resource: `${ROOT}/mcp`,
      authorization_servers: [`${APP}/auth`],
    });
    const server = await under.app.inject({ url: "/auth/.well-known/oauth-authorization-server" });
    expect(server.json()).toMatchObject({
      issuer: `${APP}/auth`,
      token_endpoint: `${ROOT}/oauth/token`,
      registration_endpoint: `${ROOT}/oauth/register`,
    });
    expect((await outside("POST", "/api/oauth/token", form, "grant_type=x")).statusCode).toBe(400);
    expect((await outside("GET", "/api/v1/openapi.json")).json().servers).toEqual([{ url: `${ROOT}/v1` }]);
  });

  it("takes a token, never the session's cookie", async () => {
    const cookie = await signIn(under, OWNER_EMAIL);
    const made = await under.app.inject({
      method: "POST",
      url: "/manage/api-tokens",
      headers: { cookie },
      payload: { name: "Script" },
    });
    const authorization = `Bearer ${made.json().token}`;
    expect((await outside("GET", "/api/v1/lists?archived=true", { authorization })).statusCode).toBe(200);
    expect((await outside("GET", "/api/v1/lists", { cookie })).statusCode).toBe(401);
    expect((await outside("POST", "/api/mcp", { cookie })).statusCode).toBe(401);
  });

  it("opens nothing else", async () => {
    const cookie = await signIn(under, OWNER_EMAIL);
    for (const path of [
      "/manage/me",
      "/public/home",
      "/auth/get-session",
      "/healthz",
      "/v1/../manage/me",
      "",
    ]) {
      expect((await outside("GET", `/api${path}`, { cookie })).statusCode, path).toBe(404);
      // Whatever host the request says it is for
      const inside = await under.app.inject({ url: `/api${path}`, headers: { cookie } });
      expect(inside.statusCode, path).toBe(404);
    }
    expect((await outside("GET", "/manage/me", { cookie })).statusCode).toBe(404);
    expect((await under.app.inject({ url: "/manage/me", headers: { cookie } })).statusCode).toBe(200);
  });
});
