import { schema } from "@wishalia/db";
import { memoryStorage } from "@wishalia/storage";
import { and, eq } from "drizzle-orm";
import type { InjectOptions } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createTestApp, OWNER_EMAIL, signIn, type TestApp } from "../test/app.js";

/**
 * Lists whose event is over (docs/frozen-lists.md): nothing in them changes any more, and their
 * wishes go on in other lists with what was given, each gift counted once and its secret kept.
 */
const OTHER_EMAIL = "other@example.test";
const hex = "ab".repeat(32);
const storage = memoryStorage();
const BEFORE = new Date("2026-12-01T10:00:00Z");
const AFTER = new Date("2026-12-26T10:00:00Z");
let clock = BEFORE;
let t: TestApp;
let owner: string;
let other: string;

beforeAll(async () => {
  t = await createTestApp({ OWNER_EMAILS: `${OWNER_EMAIL},${OTHER_EMAIL}` }, () => clock, {
    storage,
    imgproxy: { key: hex, salt: hex, source: "s3://wishalia/" },
  });
  owner = await signIn(t, OWNER_EMAIL);
  other = await signIn(t, OTHER_EMAIL);
}, 30_000);

afterAll(async () => {
  await t.close();
});

beforeEach(() => {
  clock = BEFORE;
});

type Method = NonNullable<InjectOptions["method"]>;

async function send(options: InjectOptions) {
  const response = await t.app.inject(options);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- JSON answers, read field by field
  return { status: response.statusCode, body: (response.body ? response.json() : null) as any };
}

const manage = (method: Method, url: string, payload?: object, cookie = owner) =>
  send({ method, url: `/manage${url}`, headers: { cookie }, ...(payload ? { payload } : {}) });

const pub = (token: string, method: Method, url: string, payload?: object, headers = {}) =>
  send({
    method,
    url: `/public${url}`,
    headers: { "x-share-token": token, ...headers },
    ...(payload ? { payload } : {}),
  });

async function made(answer: Promise<{ status: number; body: { id: string } }>): Promise<string> {
  const { status, body } = await answer;
  expect(status).toBe(201);
  return body.id;
}

const item = (listId: string, input: string) => made(manage("POST", "/items", { input, listId }));
const newList = (name: string) => made(manage("POST", "/lists", { name }));
const linkTo = async (listId: string) =>
  (await manage("POST", "/share-links", { scope: "list", listId, audience: "Mamie" })).body.token as string;

/** A list for a Christmas on the 25th, with a link made for it. */
async function christmas(revealDelayDays = 0) {
  const { body } = await manage("POST", "/lists", {
    name: "Noël",
    event: { name: "Noël", kind: "christmas", date: "2026-12-25", revealDelayDays },
  });
  const listId = body.id as string;
  return { listId, eventId: body.event.id as string, token: await linkTo(listId) };
}

async function give(token: string, itemId: string, gift: object = { units: 1 }) {
  const given = await pub(token, "POST", `/items/${itemId}/contributions`, { guestName: "Mamie", ...gift });
  expect(given.status).toBe(201);
  return { id: given.body.contribution.id as string, key: given.body.withdrawKey as string };
}

const transfer = (itemIds: string[], target: object, how = "move", cookie = owner) =>
  manage("POST", "/items/transfer", { itemIds, how, ...target }, cookie);

interface Shown {
  id: string;
  title: string;
  status: string;
  origin: unknown;
  continuedIn: unknown;
}
const itemsOf = async (listId: string) =>
  (await manage("GET", `/lists/${listId}/items`)).body as (Shown & { parentId: string | null })[];
const viewed = async (token: string, itemId: string) =>
  (await pub(token, "GET", "/view")).body.items.find((one: { id: string }) => one.id === itemId);
interface Entry {
  type: string;
  payload: Record<string, unknown>;
  from?: object;
}
const history = async (itemId: string) => (await manage("GET", `/items/${itemId}/history`)).body as Entry[];
const typesOf = async (itemId: string) => (await history(itemId)).map((entry) => entry.type);

describe("a frozen list", () => {
  it("refuses every change to what it holds, and to itself", async () => {
    const { listId, eventId, token } = await christmas();
    const link = (await manage("GET", "/share-links")).body.find(
      (one: { listId: string }) => one.listId === listId,
    );
    const book = await item(listId, "Livre https://shop.example/livre");
    const lamp = await item(listId, "Lampe");
    const series = await made(
      manage("POST", `/lists/${listId}/series`, { itemIds: [lamp], title: "Lampes" }),
    );
    const elsewhere = await newList("Ailleurs");
    const pen = await item(elsewhere, "Stylo");
    const later = (await manage("POST", "/events", { name: "Fête", date: "2027-03-01" })).body.id as string;
    const before = (await manage("GET", "/lists")).body.find((one: { id: string }) => one.id === listId);
    expect(before.frozen).toBe(false);

    // On the day itself, it still changes
    clock = new Date("2026-12-25T20:00:00Z");
    expect((await manage("PATCH", `/items/${book}`, { notes: "Relié" })).status).toBe(200);

    clock = AFTER;
    const refused: [Method, string, object?][] = [
      ["POST", "/items", { input: "Vélo", listId }],
      ["POST", "/items", { input: "Tome 2", parentId: series }],
      ["PATCH", `/items/${book}`, { title: "Autre" }],
      ["PATCH", `/items/${book}`, { listId: elsewhere }],
      ["PATCH", `/items/${book}`, { status: "archived" }],
      ["PATCH", `/items/${book}`, { status: "received", notes: "Lu" }],
      ["PATCH", `/items/${book}`, { parentId: series }],
      ["PATCH", `/items/${pen}`, { listId }],
      ["DELETE", `/items/${book}`],
      ["PUT", `/lists/${listId}/order`, { itemIds: [book] }],
      ["PUT", `/items/${series}/order`, { itemIds: [lamp] }],
      ["POST", `/lists/${listId}/series`, { itemIds: [book] }],
      ["POST", `/items/${series}/volumes`, { itemIds: [book] }],
      ["POST", `/items/${series}/ungroup`],
      ["POST", `/items/${book}/refresh`],
      ["POST", `/lists/${listId}/refresh`],
      ["PATCH", `/items/${book}/image`, { imageId: null }],
      ["DELETE", `/items/${book}/image/upload`],
      ["POST", `/items/${book}/image/url`, { url: "https://shop.example/a.png" }],
      ["PUT", `/events/${later}/items/${book}`],
      ["POST", `/items/${pen}/copy`, { listId }],
      ["POST", "/items/transfer", { itemIds: [pen], how: "move", listId }],
      ["POST", "/imports", { source: "text", listId, items: [wish("Vélo")] }],
      ["PATCH", `/lists/${listId}`, { name: "Autre" }],
      ["PATCH", `/lists/${listId}`, { theme: "christmas" }],
      ["PATCH", `/lists/${listId}`, { icon: "book" }],
      ["PATCH", `/lists/${listId}`, { visibility: "public" }],
      ["PATCH", `/lists/${listId}`, { revealMode: "manual" }],
      ["PATCH", `/lists/${listId}`, { eventId: null }],
      ["PATCH", `/lists/${listId}`, { eventId: later }],
      ["PUT", `/lists/${listId}/address`, { address: "noel-de-test" }],
      ["DELETE", `/lists/${listId}/address`],
      ["DELETE", `/lists/${listId}/image`],
      ["POST", "/share-links", { scope: "list", listId, audience: "Tata" }],
      ["PUT", `/share-links/${link.id}/address`, { address: "noel-de-mamie" }],
      ["POST", "/events", { name: "Autre", date: "2027-01-01", listId }],
    ];
    for (const [method, url, payload] of refused) {
      expect({ method, url, payload, ...(await manage(method, url, payload)) }).toMatchObject({
        status: 409,
        body: { error: "list_frozen" },
      });
    }
    const png = Buffer.from("89504e470d0a1a0a", "hex");
    for (const url of [`/items/${book}/image`, `/lists/${listId}/image`]) {
      const sent = await send({
        method: "PUT",
        url: `/manage${url}`,
        headers: { cookie: owner, "content-type": "image/png" },
        payload: png,
      });
      expect(sent).toEqual({ status: 409, body: { error: "list_frozen" } });
    }
    // No other list comes to an event over, and its day no longer moves
    for (const [method, url, payload] of [
      ["PATCH", `/lists/${elsewhere}`, { eventId }],
      ["PUT", `/events/${eventId}/items/${pen}`, undefined],
      ["POST", "/lists", { name: "Autre", eventId }],
      ["POST", "/lists", { name: "Autre", event: { name: "Hier", date: "2026-12-25" } }],
      ["POST", "/events", { name: "Hier", date: "2026-12-25", listId: elsewhere }],
    ] as [Method, string, object?][]) {
      expect(await manage(method, url, payload)).toEqual({ status: 409, body: { error: "event_over" } });
    }
    expect(
      (await manage("GET", "/events")).body.find((one: { id: string }) => one.id === eventId),
    ).toMatchObject({
      over: true,
      dateFrozen: true,
    });
    expect(await pub(token, "POST", `/items/${book}/contributions`, { guestName: "Paul", units: 1 })).toEqual(
      {
        status: 409,
        body: { error: "event_closed" },
      },
    );
    expect((await itemsOf(listId)).map((one) => one.title).sort()).toEqual(["Lampe", "Lampes", "Livre"]);
  });

  it("comes with an event that takes nobody and no link any more, and keeps those it has", async () => {
    const eventId = (await manage("POST", "/events", { name: "Fête", date: "2026-12-25" })).body.id as string;
    await manage("PATCH", `/events/${eventId}`, { visibility: "public" });
    const secret = (await manage("POST", "/events", { name: "Noël", date: "2026-12-25" })).body.id as string;
    const { token } = (await manage("POST", `/events/${secret}/invitation`)).body;
    const shared = (
      await manage("POST", "/share-links", { scope: "event", eventId: secret, audience: "Mamie" })
    ).body;
    expect((await manage("POST", `/events/${secret}/join`, undefined, other)).status).toBe(404);
    expect((await manage("POST", "/events/invitation", { token }, other)).body.over).toBe(false);

    clock = AFTER;
    for (const [method, url, payload, cookie] of [
      ["POST", "/share-links", { scope: "event", eventId: secret, audience: "Tata" }],
      ["PUT", `/share-links/${shared.id}/address`, { address: "noel-de-mamie" }],
      ["POST", `/share-links/${shared.id}/renew`],
      ["POST", `/events/${secret}/invitation`],
      ["PATCH", `/events/${secret}`, { visibility: "public" }],
      ["PUT", `/events/${eventId}/address`, { address: "fete-des-voisins" }],
      ["POST", "/events/join", { token }, other],
      ["POST", `/events/${eventId}/join`, undefined, other],
    ] as [Method, string, object?, string?][]) {
      expect({ url, ...(await manage(method, url, payload, cookie)) }).toEqual({
        url,
        status: 409,
        body: { error: "event_over" },
      });
    }
    // Whoever opens the invitation learns why, and who is in it still opens the event
    expect((await manage("POST", "/events/invitation", { token }, other)).body).toMatchObject({
      over: true,
      joined: false,
    });
    expect((await manage("POST", "/events/join", { token })).status).toBe(200);
    // The link made before still opens it, and can still be cut
    expect((await pub(shared.token, "GET", "/view")).status).toBe(200);
    expect((await manage("POST", `/share-links/${shared.id}/revoke`)).body.active).toBe(false);
  });

  it("still says what was received, and is archived, restored and deleted", async () => {
    const { listId } = await christmas();
    const book = await item(listId, "Livre");
    clock = AFTER;
    expect((await manage("PATCH", `/items/${book}`, { status: "received" })).body.status).toBe("received");
    expect((await manage("PATCH", `/items/${book}`, { status: "open" })).body.status).toBe("open");
    expect((await manage("PATCH", `/lists/${listId}`, { archived: true })).body).toMatchObject({
      frozen: true,
    });
    expect((await manage("PATCH", `/lists/${listId}`, { archived: false })).body.archivedAt).toBeNull();
    expect((await manage("DELETE", `/lists/${listId}`)).status).toBe(204);
  });

  it("is never the list of a quick add without one", async () => {
    for (const { id } of (await manage("GET", "/lists")).body) await manage("DELETE", `/lists/${id}`);
    const { listId } = await christmas();
    clock = AFTER;
    const added = await manage("POST", "/items", { input: "Vélo" });
    expect(added.status).toBe(201);
    expect(added.body.listId).not.toBe(listId);
  });

  it("keeps the day of an event over even while a delay keeps the secret", async () => {
    const { eventId, listId } = await christmas(5);
    clock = AFTER;
    expect((await manage("PATCH", `/events/${eventId}`, { date: "2027-01-05" })).body).toEqual({
      error: "event_over",
    });
    expect((await manage("PATCH", `/events/${eventId}`, { name: "Noël 2026" })).status).toBe(200);
    expect((await manage("POST", "/items", { input: "Vélo", listId })).body.error).toBe("list_frozen");
  });
});

const wish = (title: string) => ({ title, url: null, notes: null, priceCents: null, quantity: null });

describe("transferring out of a frozen list", () => {
  it("leaves the wish as it is and goes on elsewhere with what was given", async () => {
    const { listId, token } = await christmas();
    const bike = await item(listId, "Vélo");
    await manage("PATCH", `/items/${bike}`, { kind: "pool", targetCents: 40_000 });
    await give(token, bike, { amountCents: 15_000 });
    const birthday = await newList("Anniversaire");
    const cousins = await linkTo(birthday);
    clock = AFTER;

    const sent = await transfer([bike], { listId: birthday });
    expect(sent.status).toBe(201);
    expect(JSON.stringify(sent.body)).not.toContain("15000");
    const next = sent.body.items[0].id as string;
    expect(sent.body).toMatchObject({ listId: birthday, items: [{ title: "Vélo", listId: birthday }] });
    expect(next).not.toBe(bike);

    const [old] = await itemsOf(listId);
    expect(old).toMatchObject({
      id: bike,
      status: "open",
      continuedIn: { itemId: next, listId: birthday, listName: "Anniversaire" },
    });
    expect((await itemsOf(birthday))[0]).toMatchObject({
      origin: { itemId: bike, listId, listName: "Noël", how: "continues" },
      continuedIn: null,
    });
    // The new guests see where the pool stands, nobody named, and may only complete it
    expect(await viewed(cousins, next)).toMatchObject({
      closed: false,
      funding: {
        totalCents: 15_000,
        remainingCents: 25_000,
        contributors: [{ name: null, mine: false }],
        mine: [],
      },
    });
    expect(await viewed(token, bike)).toMatchObject({ closed: true, funding: { totalCents: 15_000 } });
    await give(cousins, next, { amountCents: 25_000 });
    expect(await viewed(cousins, next)).toMatchObject({ funding: { state: "complete" } });
    expect(await viewed(token, bike)).toMatchObject({ funding: { totalCents: 15_000 } });

    // One history for the wish, from its first day; the gift of the closed event can be read, the
    // one made on the new list stays secret
    const entries = await history(next);
    expect(entries.filter((entry) => entry.type === "contribution_added")).toEqual([
      expect.objectContaining({
        from: { itemId: bike, listId },
        payload: expect.objectContaining({ amountCents: 15_000 }),
      }),
    ]);
    expect(entries.map((entry) => entry.type)).toEqual(
      expect.arrayContaining(["created", "updated", "transferred"]),
    );
    expect(await typesOf(bike)).toContain("transferred");
  });

  it("counts a carried reservation: nobody gives it twice", async () => {
    const { listId, token } = await christmas();
    const book = await item(listId, "Livre");
    const gift = await give(token, book);
    clock = AFTER;
    const target = await newList("Suite");
    const link = await linkTo(target);
    const next = (await transfer([book], { listId: target })).body.items[0].id as string;
    const twice = await pub(link, "POST", `/items/${next}/contributions`, { guestName: "Paul", units: 1 });
    expect(twice.status).toBe(409);
    // Taken back neither on the new list, nor on the old one now that the secret is lifted
    for (const from of [link, token]) {
      const back = await pub(from, "DELETE", `/contributions/${gift.id}`, undefined, {
        "x-withdraw-key": gift.key,
      });
      expect(back.status).toBeGreaterThanOrEqual(404);
    }
  });

  it("keeps the secret of what was given while the delay runs, and answers the same", async () => {
    const { listId, token } = await christmas(3);
    const given = await item(listId, "Livre");
    const free = await item(listId, "Lampe");
    const gift = await give(token, given);
    clock = AFTER;
    const target = await newList("Suite");
    const link = await linkTo(target);
    const sent = await transfer([given, free], { listId: target });
    const [a, b] = sent.body.items as Record<string, unknown>[];
    const shape = (one: Record<string, unknown>) => ({ ...one, id: "", title: "", position: 0 });
    expect(shape(a ?? {})).toEqual(shape(b ?? {}));
    expect(await typesOf(String(a?.id))).not.toContain("reserved");
    const own = await send({
      method: "GET",
      url: "/public/view",
      headers: { "x-share-token": link, cookie: owner },
    });
    expect(own.body.items.map((one: { funding: unknown }) => one.funding)).toEqual([null, null]);
    expect(await viewed(link, String(a?.id))).toMatchObject({ funding: { state: "complete" } });

    // The guest changes their mind on the link they gave on: it is free on both lists
    const back = await pub(token, "DELETE", `/contributions/${gift.id}`, undefined, {
      "x-withdraw-key": gift.key,
    });
    expect(back.status).toBe(204);
    expect(await viewed(link, String(a?.id))).toMatchObject({ funding: { state: "free" } });
  });

  it("goes further as often as asked, one wish at a time, its gifts counted once", async () => {
    const { listId, token } = await christmas();
    const bike = await item(listId, "Vélo");
    await manage("PATCH", `/items/${bike}`, { kind: "pool", targetCents: 40_000 });
    await give(token, bike, { amountCents: 15_000 });
    clock = AFTER;
    const first = await newList("Un");
    const second = await newList("Deux");
    const one = (await transfer([bike], { listId: first })).body.items[0].id as string;
    // Again from the frozen list: it is the one that goes on that goes further, to the second list
    const two = (await transfer([bike], { listId: second })).body.items[0].id as string;
    expect(two).not.toBe(one);
    expect((await itemsOf(first))[0]?.continuedIn).toMatchObject({ itemId: two, listId: second });
    expect((await itemsOf(listId))[0]?.continuedIn).toMatchObject({ itemId: two, listId: second });
    // Asked for the list it is on already: nothing changes
    expect((await transfer([bike], { listId: second })).body.items[0].id).toBe(two);

    // The second list's event passes in its turn: a longer chain, and the gift still counts
    await manage("POST", "/events", { name: "Fête", date: "2027-01-10", listId: second });
    const third = await newList("Trois");
    const link = await linkTo(third);
    clock = new Date("2027-01-11T10:00:00Z");
    const last = (await transfer([bike], { listId: third })).body.items[0].id as string;
    expect(last).not.toBe(two);
    expect(await viewed(link, last)).toMatchObject({ funding: { totalCents: 15_000 } });
    expect((await itemsOf(listId))[0]?.continuedIn).toMatchObject({ itemId: last, listId: third });
    expect((await itemsOf(second))[0]?.continuedIn).toMatchObject({ itemId: last });
    // It is now received where it goes on, not in the archive
    expect((await manage("PATCH", `/items/${bike}`, { status: "received" })).body).toEqual({
      error: "goes_on_elsewhere",
    });
  });

  it("starts again from the archive once the new wish is deleted", async () => {
    const { listId, token } = await christmas();
    const book = await item(listId, "Livre");
    await give(token, book);
    clock = AFTER;
    const target = await newList("Suite");
    const next = (await transfer([book], { listId: target })).body.items[0].id as string;
    expect((await manage("DELETE", `/items/${next}`)).status).toBe(204);
    expect((await itemsOf(listId))[0]?.continuedIn).toBeNull();
    // The gift of the past event was not cancelled with it
    expect(await viewed(token, book)).toMatchObject({ funding: { state: "complete" } });
    expect((await transfer([book], { listId: target })).body.items[0].id).not.toBe(next);
  });

  it("keeps the gifts when the frozen list is deleted, until the wish that goes on is", async () => {
    const { listId, token } = await christmas(9);
    const book = await item(listId, "Livre");
    const gift = await give(token, book);
    clock = AFTER;
    const target = await newList("Suite");
    const link = await linkTo(target);
    const next = (await transfer([book], { listId: target })).body.items[0].id as string;
    expect((await manage("DELETE", `/lists/${listId}`)).status).toBe(204);
    expect(await viewed(link, next)).toMatchObject({ funding: { state: "complete" } });
    expect((await itemsOf(target))[0]?.origin).toBeNull();
    const row = () =>
      t.db
        .select()
        .from(schema.contributions)
        .where(and(eq(schema.contributions.id, gift.id), eq(schema.contributions.status, "active")));
    expect(await row()).toHaveLength(1);
    expect((await manage("DELETE", `/items/${next}`)).status).toBe(204);
    expect(await row()).toHaveLength(0);
  });

  it("tells a guest whose list was archived that the gift goes on, and lets them take it back", async () => {
    const event = await manage("POST", "/events", { name: "Noël", date: "2026-12-25", revealDelayDays: 9 });
    const listId = await made(manage("POST", "/lists", { name: "Noël", eventId: event.body.id }));
    const eventLink = (
      await manage("POST", "/share-links", { scope: "event", eventId: event.body.id, audience: "Tous" })
    ).body.token as string;
    const book = await item(listId, "Livre");
    const gift = await give(eventLink, book);
    clock = AFTER;
    const target = await newList("Suite");
    const link = await linkTo(target);
    const next = (await transfer([book], { listId: target })).body.items[0].id as string;
    expect(await viewed(link, next)).toMatchObject({
      funding: { state: "complete", contributors: [{ name: null, mine: false }] },
    });
    await manage("DELETE", `/lists/${listId}`);
    const gone = await pub(eventLink, "POST", "/gifts/gone", { gifts: [gift] });
    expect(gone.body).toEqual([expect.objectContaining({ id: gift.id, state: "moved" })]);
    const back = await pub(eventLink, "DELETE", `/contributions/${gift.id}`, undefined, {
      "x-withdraw-key": gift.key,
    });
    expect(back.status).toBe(204);
    expect(await viewed(link, next)).toMatchObject({ funding: { state: "free" } });
  });

  it("takes along the volumes of a series still to be received, or all of them", async () => {
    const { listId, token } = await christmas();
    const volumes: string[] = [];
    for (const n of [1, 2, 3, 4]) volumes.push(await item(listId, `Manga T${n}`));
    const series = await made(
      manage("POST", `/lists/${listId}/series`, { itemIds: volumes, title: "Manga" }),
    );
    await give(token, volumes[0] ?? "");
    clock = AFTER;
    await manage("PATCH", `/items/${volumes[1]}`, { status: "received" });
    const target = await newList("Suite");
    const sent = await transfer([series, volumes[2] ?? ""], { listId: target });
    expect(sent.body.items).toHaveLength(1);
    const after = await itemsOf(target);
    expect(after.filter((one) => one.parentId).map((one) => one.title)).toEqual([
      "Manga T1",
      "Manga T3",
      "Manga T4",
    ]);
    expect(
      (await itemsOf(listId))
        .filter((one) => one.continuedIn)
        .map((one) => one.title)
        .sort(),
    ).toEqual(["Manga", "Manga T1", "Manga T3", "Manga T4"]);

    // All of it received: it goes whole, wished again
    const full = await christmasBefore(async ({ listId: id }) => {
      const only = await item(id, "Tome 1");
      const whole = await made(manage("POST", `/lists/${id}/series`, { itemIds: [only], title: "BD" }));
      await manage("PATCH", `/items/${only}`, { status: "received" });
      return { whole, only };
    });
    const again = (await transfer([full.whole], { listId: target })).body.items[0].id as string;
    expect((await itemsOf(target)).find((one) => one.parentId === again)).toMatchObject({
      title: "Tome 1",
      status: "open",
    });
    // Each volume already sent on its own: there is nothing left to take
    const alone = await christmasBefore(async ({ listId: id }) => {
      const only = await item(id, "Tome 1");
      const whole = await made(manage("POST", `/lists/${id}/series`, { itemIds: [only], title: "BD" }));
      return { whole, only };
    });
    await transfer([alone.only], { listId: target });
    expect((await transfer([alone.whole], { listId: target })).body).toMatchObject({
      error: "nothing_to_transfer",
    });
  });

  it("takes a wish given in full or received, which may then change", async () => {
    const { listId, token } = await christmas();
    const book = await item(listId, "Livre");
    const lamp = await item(listId, "Lampe");
    await manage("PATCH", `/items/${book}`, { priceCents: 2000 });
    await give(token, book, { amountCents: 2000 });
    clock = AFTER;
    await manage("PATCH", `/items/${lamp}`, { status: "received" });
    const target = await newList("Suite");
    const link = await linkTo(target);
    const sent = await transfer([book, lamp], { listId: target });
    expect(sent.status).toBe(201);
    const [next, light] = sent.body.items as { id: string; status: string }[];
    expect(light?.status).toBe("open");
    expect(await viewed(link, next?.id ?? "")).toMatchObject({ funding: { state: "complete" } });
    // It costs more now: what is missing can be given
    expect((await manage("PATCH", `/items/${next?.id}`, { priceCents: 2600 })).status).toBe(200);
    expect(await viewed(link, next?.id ?? "")).toMatchObject({
      funding: { state: "in_progress", totalCents: 2000, remainingCents: 600 },
    });
    // The frozen list keeps both as they were
    const kept = await itemsOf(listId);
    expect(kept.find((one) => one.id === lamp)?.status).toBe("received");
    expect(kept.find((one) => one.id === book)).toMatchObject({ priceCents: 2000 });
  });

  it("refuses the wish of someone else, and copies as often as wanted", async () => {
    const { listId } = await christmas();
    const book = await item(listId, "Livre");
    const lamp = await item(listId, "Lampe");
    clock = AFTER;
    await manage("PATCH", `/items/${lamp}`, { status: "received" });
    const target = await newList("Suite");
    expect((await transfer([book], { listId: target }, "move", other)).status).toBe(404);
    expect(await itemsOf(target)).toEqual([]);
    // A copy starts anew, received or not, as often as wanted
    expect((await transfer([book, lamp], { listId: target }, "copy")).status).toBe(201);
    expect((await transfer([book, lamp], { listId: target }, "copy")).status).toBe(201);
    const copies = await itemsOf(target);
    expect(copies.map((one) => one.title)).toEqual(["Livre", "Lampe", "Livre", "Lampe"]);
    expect(copies[0]?.origin).toMatchObject({ itemId: book, how: "copy" });
    expect((await itemsOf(listId)).every((one) => one.continuedIn === null)).toBe(true);
  });
});

/** Prepares a list before Christmas, then comes back to now. */
async function christmasBefore<T>(
  act: (one: Awaited<ReturnType<typeof christmas>>) => Promise<T>,
): Promise<T> {
  const now = clock;
  clock = BEFORE;
  const result = await act(await christmas());
  clock = now;
  return result;
}

describe("sending wishes to a new list", () => {
  it("makes it with a new event, an event to come, or none, in one go", async () => {
    const source = await newList("Active");
    const [a, b, c] = [await item(source, "Un"), await item(source, "Deux"), await item(source, "Trois")];
    const withEvent = await transfer([a, b], {
      newList: { name: "Fête", event: { name: "Fête de Léa", kind: "birthday", date: "2027-05-02" } },
    });
    expect(withEvent.status).toBe(201);
    const lists = (await manage("GET", "/lists")).body as { id: string }[];
    const made = lists.find((list) => list.id === withEvent.body.listId);
    expect(made).toMatchObject({ name: "Fête", endDate: "2027-05-02", event: { name: "Fête de Léa" } });
    expect((await itemsOf(withEvent.body.listId)).map((one) => one.title)).toEqual(["Un", "Deux"]);
    // They stay for the record on a list that still changes too
    expect((await itemsOf(source)).filter((one) => one.continuedIn === null).map((one) => one.id)).toEqual([
      c,
    ]);

    const events = (await manage("GET", "/events")).body as { id: string; name: string }[];
    const eventId = events.find((one) => one.name === "Fête de Léa")?.id;
    const joined = await transfer([c], { newList: { name: "Encore", eventId } });
    expect(joined.status).toBe(201);
    expect((await transfer([c], { newList: { name: "Sans" } })).status).toBe(201);
  });

  it("makes nothing at all when it cannot", async () => {
    const source = await newList("Active");
    const one = await item(source, "Un");
    const count = async () => ((await manage("GET", "/lists")).body as unknown[]).length;
    const before = await count();
    const past = { newList: { name: "Hier", event: { name: "Hier", date: "2026-11-01" } } };
    expect((await transfer([one], past)).body).toEqual({ error: "event_over" });
    expect((await transfer([one], past, "copy")).body).toEqual({ error: "event_over" });
    expect((await transfer([one], {})).status).toBe(400);
    expect((await transfer([one], { listId: source, newList: { name: "Deux" } })).status).toBe(400);
    const both = { name: "A", eventId: source, event: { name: "B", date: "2027-01-01" } };
    expect((await transfer([one], { newList: both })).status).toBe(400);
    expect(await count()).toBe(before);
    expect((await itemsOf(source)).map((row) => row.id)).toEqual([one]);
  });

  it("takes a volume out of its series, and a series with its volumes", async () => {
    const source = await newList("Active");
    const target = await newList("Autre");
    const [a, b, c] = [await item(source, "T1"), await item(source, "T2"), await item(source, "T3")];
    const series = await made(manage("POST", `/lists/${source}/series`, { itemIds: [a, b, c], title: "BD" }));
    await transfer([a], { listId: target });
    expect((await itemsOf(target))[0]).toMatchObject({ title: "T1", parentId: null });
    // The series goes with the volumes still there
    const sent = (await transfer([series], { listId: target })).body.items[0].id as string;
    expect((await itemsOf(target)).filter((one) => one.parentId === sent).map((one) => one.title)).toEqual([
      "T2",
      "T3",
    ]);
    expect((await itemsOf(source)).every((one) => one.continuedIn !== null)).toBe(true);
  });
});
