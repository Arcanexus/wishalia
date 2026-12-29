import { schema } from "@wishalia/db";
import { eq } from "drizzle-orm";
import type { InjectOptions } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createTestApp, lastLink, OWNER_EMAIL, signIn, type TestApp } from "../test/app.js";

/** A relative gets an account by the invitation of an owner (docs/authentication.md). */
const START = new Date("2026-12-01T10:00:00Z");
const DAY = 24 * 3600 * 1000;
const ORIGIN = "https://app.wishalia.test";
let clock = START;
let t: TestApp;
let owner: string;
let relative: string;

beforeAll(async () => {
  t = await createTestApp({}, () => clock);
  owner = await signIn(t, OWNER_EMAIL);
  await t.db.update(schema.users).set({ displayName: "Alex" });
  await t.db.insert(schema.users).values({ email: "lea@example.test", displayName: "Léa" });
  relative = await signIn(t, "lea@example.test");
}, 30_000);

afterAll(async () => {
  await t.close();
});

// A minute goes by between two tests: the limits count by the minute
beforeEach(() => {
  clock = new Date(clock.getTime() + 2 * 60_000);
});

async function send(options: InjectOptions) {
  const response = await t.app.inject(options);
  return {
    status: response.statusCode,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- JSON answers, read field by field
    body: (response.body ? response.json() : null) as any,
    cookies: [response.headers["set-cookie"] ?? []].flat(),
  };
}
const manage = (method: "GET" | "POST" | "DELETE", url: string, payload?: object, cookie = owner) =>
  send({ method, url: `/manage${url}`, headers: { cookie }, ...(payload ? { payload } : {}) });
const invite = (email: string, name = "Mamie") => manage("POST", "/invitations", { email, name });
const token = () => lastLink(t.mails).pathname.replace("/invitation/", "");
const open = (value: string) => send({ method: "POST", url: "/auth/invitation", payload: { token: value } });
const accept = (value: string, name = "Mamie", origin = ORIGIN) =>
  send({
    method: "POST",
    url: "/auth/invitation/accept",
    headers: { origin },
    payload: { token: value, name },
  });

describe("inviting a relative", () => {
  it("sends one email that says who invites, and never shows its link to the inviter", async () => {
    const sent = await invite(" Mamie@Example.test ");
    expect(sent.status).toBe(201);
    expect(sent.body).toEqual({
      id: expect.any(String),
      email: "mamie@example.test",
      name: "Mamie",
      createdAt: clock.toISOString(),
      expiresAt: new Date(clock.getTime() + 14 * DAY).toISOString(),
      expired: false,
    });
    const mail = t.mails.at(-1);
    expect(mail).toMatchObject({ to: "mamie@example.test", subject: "Alex vous invite sur Wishalia" });
    expect(mail?.text).toContain("Bonjour Mamie,");
    expect(lastLink(t.mails).origin).toBe(ORIGIN);
    // Only its hash is kept
    const rows = await t.db.select().from(schema.accountInvitations);
    expect(JSON.stringify(rows)).not.toContain(token());
    expect((await manage("GET", "/invitations")).body).toEqual([sent.body]);
  });

  it("makes the account and signs them in with one button, once", async () => {
    await invite("papy@example.test", "Papy");
    const link = token();
    // Opening it, as a mail scanner does, changes nothing
    expect((await open(link)).body).toEqual({ email: "papy@example.test", name: "Papy", inviter: "Alex" });
    expect((await open(link)).status).toBe(200);
    const mails = t.mails.length;
    const accepted = await accept(link, "Papy Jean");
    expect(accepted.status).toBe(204);
    const cookie = accepted.cookies.find((one) => one.includes("session_token="))?.split(";")[0] ?? "";
    expect((await manage("GET", "/me", undefined, cookie)).body).toMatchObject({
      email: "papy@example.test",
      displayName: "Papy Jean",
      features: { invitations: false },
    });
    // No second email, and nothing left of the invitation
    expect(t.mails).toHaveLength(mails);
    expect((await open(link)).status).toBe(404);
    expect((await accept(link)).status).toBe(404);
    expect(
      (await manage("GET", "/invitations")).body.some(
        (one: { email: string }) => one.email === "papy@example.test",
      ),
    ).toBe(false);
  });

  it("also lets them in by an ordinary sign-in link, under the name they were given", async () => {
    await invite("tata@example.test", "Tata Jo");
    const cookie = await signIn(t, "tata@example.test");
    expect((await manage("GET", "/me", undefined, cookie)).body.displayName).toBe("Tata Jo");
    expect((await invite("tata@example.test")).body).toEqual({ error: "has_account" });
  });

  it("is sent again with a new link, or cancelled", async () => {
    const { id } = (await invite("oncle@example.test", "Oncle")).body;
    const former = token();
    clock = new Date(clock.getTime() + 15 * DAY);
    expect((await open(former)).status).toBe(404);
    expect(
      (await manage("GET", "/invitations")).body.find((one: { id: string }) => one.id === id),
    ).toMatchObject({ expired: true });
    expect((await manage("POST", `/invitations/${id}/resend`)).body).toMatchObject({ id, expired: false });
    const next = token();
    expect((await open(former)).status).toBe(404);
    expect((await open(next)).status).toBe(200);
    expect((await manage("DELETE", `/invitations/${id}`)).status).toBe(204);
    expect((await open(next)).status).toBe(404);
    expect((await accept(next)).status).toBe(404);
    expect((await manage("DELETE", `/invitations/${id}`)).status).toBe(404);
    expect((await manage("POST", `/invitations/${id}/resend`)).status).toBe(404);
  });

  it("never signs in to an account made meanwhile", async () => {
    await invite("cousin@example.test");
    await t.db.insert(schema.users).values({ email: "cousin@example.test", displayName: "Cousin" });
    const answer = await accept(token());
    expect(answer.status).toBe(404);
    expect(answer.cookies).toEqual([]);
  });

  it("is the owners' only", async () => {
    expect((await manage("GET", "/me")).body.features.invitations).toBe(true);
    const id = crypto.randomUUID();
    for (const [method, url, payload] of [
      ["GET", "/invitations", undefined],
      ["POST", "/invitations", { email: "x@example.test", name: "X" }],
      ["POST", `/invitations/${id}/resend`, undefined],
      ["DELETE", `/invitations/${id}`, undefined],
    ] as const) {
      expect((await manage(method, url, payload, relative)).body).toEqual({ error: "owner_only" });
    }
  });

  it("is refused from another site, and with a made-up link or address", async () => {
    await invite("voisin@example.test");
    expect((await accept(token(), "Voisin", "https://evil.example")).status).toBe(403);
    expect((await open("nope")).status).toBe(400);
    expect((await open("A".repeat(43))).status).toBe(404);
    expect((await invite("not an address")).status).toBe(400);
    expect((await invite("a@example.test", " ")).status).toBe(400);
  });

  it("sends a few at a time, and forgets the addresses that never came", async () => {
    clock = new Date(clock.getTime() + 60 * DAY);
    const answers = [];
    for (let n = 0; n < 6; n += 1) answers.push((await invite(`ami${n}@example.test`)).status);
    expect(answers).toEqual([201, 201, 201, 201, 201, 429]);
    expect((await manage("GET", "/invitations")).body).toHaveLength(5);
    let last = 0;
    for (let n = 0; n <= 20; n += 1) last = (await open("A".repeat(43))).status;
    expect(last).toBe(429);
  });
});

describe("a sign-in link for an address without an account", () => {
  it("goes back to the sign-in page, which says the server is by invitation", async () => {
    await t.app.inject({
      method: "POST",
      url: "/auth/sign-in/magic-link",
      headers: { origin: ORIGIN },
      payload: { email: "inconnu@example.test", callbackURL: "/", errorCallbackURL: "/connexion?erreur" },
    });
    const link = lastLink(t.mails);
    const answer = await t.app.inject({ method: "GET", url: `${link.pathname}${link.search}` });
    expect(answer.statusCode).toBe(302);
    const target = new URL(answer.headers.location ?? "", ORIGIN);
    expect(target.pathname).toBe("/connexion");
    expect(target.searchParams.get("error")).toBe("INVITATION_ONLY");
    expect(
      await t.db.select().from(schema.users).where(eq(schema.users.email, "inconnu@example.test")),
    ).toEqual([]);
  });
});

describe("an invitation whose email could not leave", () => {
  it("says so, and is kept to be sent again", async () => {
    const failing = await createTestApp();
    try {
      const cookie = await signIn(failing, OWNER_EMAIL);
      failing.mails.push = () => {
        throw new Error("mailbox full");
      };
      const answer = await failing.app.inject({
        method: "POST",
        url: "/manage/invitations",
        headers: { cookie },
        payload: { email: "mamie@example.test", name: "Mamie" },
      });
      expect([answer.statusCode, answer.json()]).toEqual([502, { error: "email_failed" }]);
      const listed = await failing.app.inject({
        method: "GET",
        url: "/manage/invitations",
        headers: { cookie },
      });
      expect(listed.json()).toHaveLength(1);
    } finally {
      await failing.close();
    }
  });
});
