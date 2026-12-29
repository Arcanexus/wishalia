import type { InjectOptions } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestApp, OWNER_EMAIL, signIn, type TestApp } from "../test/app.js";

// Alex organises a public neighbours' party and a private family Christmas; Léa and Tom come and go
const LEA_EMAIL = "lea@example.test";
const TOM_EMAIL = "tom@example.test";
const MAMIE_EMAIL = "mamie@example.test";
let clock = new Date("2026-12-01T10:00:00Z");
let t: TestApp;
let alex: string;
let lea: string;
let tom: string;
let mamie: string;

beforeAll(async () => {
  t = await createTestApp(
    { OWNER_EMAILS: `${OWNER_EMAIL},${LEA_EMAIL},${TOM_EMAIL},${MAMIE_EMAIL}` },
    () => clock,
  );
  alex = await signIn(t, OWNER_EMAIL);
  lea = await signIn(t, LEA_EMAIL);
  tom = await signIn(t, TOM_EMAIL);
  mamie = await signIn(t, MAMIE_EMAIL);
}, 30_000);

afterAll(async () => {
  await t.close();
});

interface Answer {
  status: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- JSON answers, read field by field
  body: any;
}

async function send(options: InjectOptions): Promise<Answer> {
  const response = await t.app.inject(options);
  return { status: response.statusCode, body: response.body ? response.json() : null };
}

const manage = (
  cookie: string,
  method: NonNullable<InjectOptions["method"]>,
  url: string,
  payload?: object,
) => send({ method, url: `/manage${url}`, headers: { cookie }, ...(payload ? { payload } : {}) });

const pub = (
  headers: Record<string, string>,
  method: NonNullable<InjectOptions["method"]>,
  url: string,
  payload?: object,
) => send({ method, url: `/public${url}`, headers, ...(payload ? { payload } : {}) });

const tokenOf = (url: string) => url.slice(url.lastIndexOf("/") + 1);

async function event(cookie: string, input: object) {
  const created = await manage(cookie, "POST", "/events", input);
  expect(created.status).toBe(201);
  return created.body.id as string;
}

async function listWith(cookie: string, name: string, wish: string) {
  const list = (await manage(cookie, "POST", "/lists", { name })).body.id as string;
  const item = (await manage(cookie, "POST", "/items", { input: wish, listId: list })).body.id as string;
  return { list, item };
}

const mine = async (cookie: string, eventId: string) =>
  (await manage(cookie, "GET", "/events")).body.find((one: { id: string }) => one.id === eventId);

describe("a public event", () => {
  let party: string;
  let openUrl: string;

  it("is private until its organiser makes it public, with an open link", async () => {
    party = await event(alex, { name: "Fête des voisins", kind: "other", date: "2026-12-20" });
    expect(await mine(alex, party)).toMatchObject({ visibility: "private", openUrl: null, left: false });
    // Only the organiser
    const joined = await event(alex, { name: "Autre", date: "2026-12-21" });
    expect((await manage(lea, "PATCH", `/events/${joined}`, { visibility: "public" })).status).toBe(404);

    const made = await manage(alex, "PATCH", `/events/${party}`, { visibility: "public" });
    expect(made.body).toMatchObject({ visibility: "public", openAddress: null });
    openUrl = made.body.openUrl;
    expect(openUrl).toMatch(/^https:\/\/wishalia\.test\/s\/[A-Za-z0-9_-]{43}$/);
    // Public twice keeps the same link
    expect((await manage(alex, "PATCH", `/events/${party}`, { visibility: "public" })).body.openUrl).toBe(
      openUrl,
    );
  });

  it("takes a readable address, like a public list", async () => {
    const named = await manage(alex, "PUT", `/events/${party}/address`, { address: "Fête des voisins" });
    expect(named.body).toMatchObject({
      openAddress: "fete-des-voisins",
      openAddressUrl: "https://wishalia.test/fete-des-voisins",
    });
    const view = await pub({ "x-share-address": "fete-des-voisins" }, "GET", "/view");
    expect(view.status).toBe(200);
    expect(view.body.event).toMatchObject({ id: party, joinable: true });
    // Removed: the long address only
    expect((await manage(alex, "DELETE", `/events/${party}/address`)).body.openAddress).toBeNull();
  });

  it("is found by the home page's search while it is to come", async () => {
    const found = (await pub({}, "GET", "/home?q=voisins")).body;
    expect(found.events).toEqual([
      {
        name: "Fête des voisins",
        kind: "other",
        date: "2026-12-20",
        organizerName: expect.any(String),
        path: `/s/${tokenOf(openUrl)}`,
      },
    ]);
    expect(JSON.stringify(found)).not.toMatch(/Autre/);
  });

  it("lets anyone signed in join it, and leave it, freely", async () => {
    expect((await manage(lea, "GET", `/events/${party}/join`)).body).toMatchObject({
      id: party,
      name: "Fête des voisins",
      visibility: "public",
      organizer: { displayName: expect.any(String) },
      joined: false,
    });
    const joined = await manage(lea, "POST", `/events/${party}/join`);
    expect(joined.body).toMatchObject({ role: "member", left: false });
    expect(joined.body.people).toHaveLength(2);
    // Twice changes nothing
    expect((await manage(lea, "POST", `/events/${party}/join`)).status).toBe(200);

    const { list } = await listWith(lea, "Pour la fête", "Plante");
    expect((await manage(lea, "PATCH", `/lists/${list}`, { eventId: party })).status).toBe(200);

    const left = await manage(lea, "POST", `/events/${party}/leave`);
    expect(left.body).toMatchObject({ left: true, autoRevealOn: null, lists: [] });
    expect(left.body.people).toHaveLength(1);
    // Her list left with her
    const lists = (await manage(lea, "GET", "/lists")).body as { id: string; event: unknown }[];
    expect(lists.find((one) => one.id === list)?.event).toBeNull();
    // She no longer acts in it, but still sees it
    expect((await manage(lea, "GET", `/events/${party}/items`)).status).toBe(404);
    expect(await mine(lea, party)).toMatchObject({ left: true });
    expect((await manage(alex, "GET", `/events/${party}`)).status).toBe(404);

    // And comes back
    expect((await manage(lea, "POST", `/events/${party}/join`)).body).toMatchObject({ left: false });
  });

  it("stops its open link when it turns private, and cannot be joined freely any more", async () => {
    expect((await manage(alex, "PATCH", `/events/${party}`, { visibility: "private" })).body).toMatchObject({
      visibility: "private",
      openUrl: null,
    });
    expect((await pub({ "x-share-token": tokenOf(openUrl) }, "GET", "/view")).status).toBe(404);
    expect((await manage(tom, "GET", `/events/${party}/join`)).status).toBe(404);
    expect((await manage(tom, "POST", `/events/${party}/join`)).status).toBe(404);
    expect((await manage(alex, "PUT", `/events/${party}/address`, { address: "fete" })).body).toEqual({
      error: "event_not_public",
    });
    expect((await pub({}, "GET", "/home")).body.events).toEqual([]);
  });

  it("is not for its organiser to leave", async () => {
    expect((await manage(alex, "POST", `/events/${party}/leave`)).body).toEqual({
      error: "organizer_cannot_leave",
    });
  });
});

describe("the secret, by hand or by itself", () => {
  let christmas: string;
  let link: string;
  let leaKite: string;
  let tomBike: string;
  let alexBook: string;

  it("sets up the family's Christmas, with a gift for each", async () => {
    clock = new Date("2026-12-01T10:00:00Z");
    christmas = await event(alex, {
      name: "Noël",
      kind: "christmas",
      date: "2026-12-25",
      revealDelayDays: 2,
    });
    const invite = (await manage(alex, "POST", `/events/${christmas}/invitation`)).body.token;
    const alexOwn = await listWith(alex, "Noël d'Alex", "Livre");
    alexBook = alexOwn.item;
    await manage(alex, "PATCH", `/lists/${alexOwn.list}`, { eventId: christmas });
    for (const [cookie, name, wish] of [
      [lea, "Noël de Léa", "Cerf-volant"],
      [tom, "Noël de Tom", "Vélo"],
    ] as const) {
      await manage(cookie, "POST", "/events/join", { token: invite });
      const own = await listWith(cookie, name, wish);
      await manage(cookie, "PATCH", `/lists/${own.list}`, { eventId: christmas });
      if (cookie === lea) leaKite = own.item;
      else tomBike = own.item;
    }
    link = (
      await manage(alex, "POST", "/share-links", { scope: "event", eventId: christmas, audience: "Mamie" })
    ).body.token;
    for (const item of [alexBook, leaKite, tomBike]) {
      expect(
        (
          await pub({ "x-share-token": link, cookie: mamie }, "POST", `/items/${item}/contributions`, {
            units: 1,
          })
        ).status,
      ).toBe(201);
    }
  });

  it("lets Tom leave the private event: his secret stays kept", async () => {
    clock = new Date("2026-12-24T10:00:00Z");
    expect((await manage(tom, "POST", `/events/${christmas}/leave`)).body).toMatchObject({
      left: true,
      secretLifted: false,
      canReveal: false,
      autoRevealOn: null,
    });
    // His item is no longer in the event; the gift made for it stays with the event
    const view = await pub({ "x-share-token": link, cookie: mamie }, "GET", "/view");
    expect(view.body.items.map((one: { id: string }) => one.id)).not.toContain(tomBike);
  });

  it("is no longer left once it is over: its lists stay as they are", async () => {
    clock = new Date("2026-12-26T10:00:00Z");
    expect((await manage(lea, "POST", `/events/${christmas}/leave`)).body).toEqual({ error: "event_over" });
  });

  it("lifts by itself at the midnight that ends the delay, for the people still in it", async () => {
    clock = new Date("2026-12-27T23:59:59Z");
    expect(await mine(alex, christmas)).toMatchObject({ secretLifted: false, autoRevealOn: "2026-12-27" });
    const sealed = (await manage(alex, "GET", `/items/${alexBook}/history`)).body;
    expect(sealed.map((one: { type: string }) => one.type)).not.toContain("reserved");

    clock = new Date("2026-12-28T00:00:00Z");
    expect(await mine(alex, christmas)).toMatchObject({ secretLifted: true, dateFrozen: true });
    expect(await mine(lea, christmas)).toMatchObject({ secretLifted: true });
    const lifted = (await manage(alex, "GET", `/items/${alexBook}/history`)).body;
    expect(lifted.map((one: { type: string }) => one.type)).toContain("reserved");
    // Gifts close with it
    expect(
      (
        await pub({ "x-share-token": link, cookie: mamie }, "POST", `/items/${leaKite}/contributions`, {
          units: 1,
        })
      ).body,
    ).toEqual({ error: "event_closed" });
  });

  it("never lifts it by itself for who left: by hand only", async () => {
    clock = new Date("2027-02-01T00:00:00Z");
    expect(await mine(tom, christmas)).toMatchObject({ left: true, secretLifted: false });
    const sealed = (await manage(tom, "GET", `/items/${tomBike}/history`)).body;
    expect(sealed.map((one: { type: string }) => one.type)).not.toContain("reserved");

    expect((await manage(tom, "POST", `/events/${christmas}/reveal`)).body).toMatchObject({
      left: true,
      secretLifted: true,
    });
    const lifted = (await manage(tom, "GET", `/items/${tomBike}/history`)).body;
    expect(lifted.map((one: { type: string }) => one.type)).toContain("reserved");
  });
});

describe("the time zone", () => {
  it("ends the event day at the configured midnight", async () => {
    const paris = await createTestApp({ TIME_ZONE: "Europe/Paris" }, () => new Date("2026-12-01T10:00:00Z"));
    try {
      const cookie = await signIn(paris, OWNER_EMAIL);
      const created = await paris.app.inject({
        method: "POST",
        url: "/manage/events",
        headers: { cookie },
        payload: { name: "Noël", date: "2026-12-25", revealDelayDays: 0 },
      });
      expect(created.json()).toMatchObject({
        revealAvailableAt: "2026-12-25T23:00:00.000Z",
        autoRevealOn: "2026-12-25",
      });
    } finally {
      await paris.close();
    }
  });
});
