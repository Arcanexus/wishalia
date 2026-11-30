import type { InjectOptions } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestApp, OWNER_EMAIL, signIn, type TestApp } from "../test/app.js";

const LEA_EMAIL = "lea@example.test";
const TOM_EMAIL = "tom@example.test";
const clock = new Date("2026-12-01T10:00:00Z");
let t: TestApp;
let me: string;
let lea: string;
let tom: string;

beforeAll(async () => {
  t = await createTestApp({ OWNER_EMAILS: `${OWNER_EMAIL},${LEA_EMAIL},${TOM_EMAIL}` }, () => clock);
  me = await signIn(t, OWNER_EMAIL);
  lea = await signIn(t, LEA_EMAIL);
  tom = await signIn(t, TOM_EMAIL);
  await manage(lea, "PATCH", "/me", { displayName: "Léa" });
}, 30_000);

afterAll(async () => {
  await t.close();
});

async function send(options: InjectOptions) {
  const response = await t.app.inject(options);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- JSON answers, read field by field
  return { status: response.statusCode, body: (response.body ? response.json() : null) as any };
}

const manage = (
  cookie: string,
  method: NonNullable<InjectOptions["method"]>,
  url: string,
  payload?: object,
) => send({ method, url: `/manage${url}`, headers: { cookie }, ...(payload ? { payload } : {}) });

const pub = (
  method: NonNullable<InjectOptions["method"]>,
  url: string,
  headers: Record<string, string>,
  payload?: object,
) => send({ method, url: `/public${url}`, headers, ...(payload ? { payload } : {}) });

async function listOf(cookie: string, name: string) {
  const list = await manage(cookie, "POST", "/lists", { name });
  expect(list.status).toBe(201);
  return list.body.id as string;
}

async function itemOf(cookie: string, listId: string, input: string, patch?: object) {
  const item = await manage(cookie, "POST", "/items", { input, listId });
  expect(item.status).toBe(201);
  if (patch) expect((await manage(cookie, "PATCH", `/items/${item.body.id}`, patch)).status).toBe(200);
  return item.body.id as string;
}

async function linkOf(cookie: string, listId: string, audience = "Famille") {
  const link = await manage(cookie, "POST", "/share-links", { scope: "list", listId, audience });
  expect(link.status).toBe(201);
  return { id: link.body.id as string, token: link.body.token as string };
}

/** Where « Mes participations » leads: the participation key of the URL. */
const keyOf = (url: string) => new URL(url).pathname.replace("/s/", "");

describe("my participations", () => {
  let christmas: string;
  let bike: string;
  let book: string;
  let link: { id: string; token: string };

  beforeAll(async () => {
    christmas = await listOf(lea, "Noël de Léa");
    bike = await itemOf(lea, christmas, "Vélo", { kind: "pool", targetCents: 40_000 });
    book = await itemOf(lea, christmas, "Livre");
    link = await linkOf(lea, christmas);
  });

  it("is empty before any gift", async () => {
    const mine = await manage(me, "GET", "/participations");
    expect(mine).toEqual({ status: 200, body: [] });
  });

  it("lists the gifts made signed in on the lists of others, with a way back", async () => {
    const headers = { "x-share-token": link.token, cookie: me };
    expect((await pub("POST", `/items/${bike}/contributions`, headers, { amountCents: 2_500 })).status).toBe(
      201,
    );
    expect((await pub("POST", `/items/${book}/contributions`, headers, {})).status).toBe(201);
    // A guest without an account cannot be told apart: never theirs to list
    expect(
      (
        await pub(
          "POST",
          `/items/${bike}/contributions`,
          { "x-share-token": link.token },
          {
            guestName: "Mamie",
            amountCents: 1_000,
          },
        )
      ).status,
    ).toBe(201);

    const mine = await manage(me, "GET", "/participations");
    expect(mine.status).toBe(200);
    expect(mine.body).toHaveLength(1);
    const [group] = mine.body;
    expect(group).toMatchObject({
      key: link.id,
      kind: "list",
      name: "Noël de Léa",
      owners: ["Léa"],
      picture: { icon: null, image: null },
    });
    expect(group.url).toBe(`https://wishalia.test/s/p.${link.id}`);
    expect(group.gifts).toHaveLength(2);
    expect(group.gifts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ itemId: bike, title: "Vélo", amountCents: 2_500, units: null }),
        expect.objectContaining({ itemId: book, title: "Livre", amountCents: null, units: 1 }),
      ]),
    );
    // Only mine: nothing of Mamie's
    expect(JSON.stringify(mine.body)).not.toContain("1000");
  });

  it("never tells the owner anything of their own lists (anti-spoil)", async () => {
    expect((await manage(lea, "GET", "/participations")).body).toEqual([]);
  });

  it("opens the link again for whom gave through it, signed in only", async () => {
    const [group] = (await manage(me, "GET", "/participations")).body;
    const via = keyOf(group.url);
    const view = await pub("GET", "/view", { "x-share-via": via, cookie: me });
    expect(view.status).toBe(200);
    expect(view.body.items.map((item: { id: string }) => item.id)).toEqual(
      expect.arrayContaining([bike, book]),
    );
    // Without a session, or for someone who gave nothing there: the same 404 as an unknown link
    expect((await pub("GET", "/view", { "x-share-via": via })).status).toBe(404);
    expect((await pub("GET", "/view", { "x-share-via": via, cookie: tom })).status).toBe(404);
    // The owner gave nothing through it either
    expect((await pub("GET", "/view", { "x-share-via": via, cookie: lea })).status).toBe(404);
    expect((await pub("GET", "/view", { "x-share-via": "p.not-a-link", cookie: me })).status).toBe(404);
  });

  it("forgets a gift taken back", async () => {
    const tomList = await listOf(tom, "Anniversaire de Tom");
    const game = await itemOf(tom, tomList, "Jeu");
    const tomLink = await linkOf(tom, tomList);
    const given = await pub(
      "POST",
      `/items/${game}/contributions`,
      { "x-share-token": tomLink.token, cookie: me },
      {},
    );
    expect(given.status).toBe(201);
    expect((await manage(me, "GET", "/participations")).body).toHaveLength(2);

    const withdrawn = await pub("DELETE", `/contributions/${given.body.contribution.id}`, {
      "x-share-token": tomLink.token,
      cookie: me,
    });
    expect(withdrawn.status).toBe(204);
    const mine = (await manage(me, "GET", "/participations")).body as { key: string }[];
    expect(mine.map((group) => group.key)).toEqual([link.id]);
    // Nothing given through it any more: the way back closes
    expect((await pub("GET", "/view", { "x-share-via": `p.${tomLink.id}`, cookie: me })).status).toBe(404);
  });

  it("keeps the gifts of a revoked link, without the way back", async () => {
    expect((await manage(lea, "POST", `/share-links/${link.id}/revoke`)).status).toBe(200);
    const [group] = (await manage(me, "GET", "/participations")).body;
    expect(group).toMatchObject({ key: link.id, url: null });
    expect((await pub("GET", "/view", { "x-share-via": `p.${link.id}`, cookie: me })).status).toBe(404);
  });

  it("drops the lists the guests no longer see", async () => {
    expect((await manage(lea, "PATCH", `/lists/${christmas}`, { archived: true })).status).toBe(200);
    expect((await manage(me, "GET", "/participations")).body).toEqual([]);
  });
});

describe("participations through an event link", () => {
  it("are named after the event, with the lists of everyone in it", async () => {
    const event = await manage(lea, "POST", "/events", { name: "Noël en famille", date: "2026-12-25" });
    expect(event.status).toBe(201);
    const eventId = event.body.id as string;
    const list = await listOf(lea, "Liste de Léa");
    expect((await manage(lea, "PATCH", `/lists/${list}`, { eventId })).status).toBe(200);
    const scarf = await itemOf(lea, list, "Écharpe");
    const link = await manage(lea, "POST", "/share-links", { scope: "event", eventId, audience: "Famille" });
    expect(link.status).toBe(201);

    const given = await pub(
      "POST",
      `/items/${scarf}/contributions`,
      {
        "x-share-token": link.body.token,
        cookie: tom,
      },
      {},
    );
    expect(given.status).toBe(201);
    const [group] = (await manage(tom, "GET", "/participations")).body;
    expect(group).toMatchObject({
      kind: "event",
      name: "Noël en famille",
      owners: ["Léa"],
      picture: null,
      gifts: [expect.objectContaining({ title: "Écharpe", listName: "Liste de Léa" })],
    });
  });
});
