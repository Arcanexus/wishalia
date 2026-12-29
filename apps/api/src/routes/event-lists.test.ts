import { schema } from "@wishalia/db";
import { eq } from "drizzle-orm";
import type { InjectOptions } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestApp, OWNER_EMAIL, signIn, type TestApp } from "../test/app.js";

// Alex organises the family's Christmas; Léa joins it with her own list; Mamie only gives
const LEA_EMAIL = "lea@example.test";
const MAMIE_EMAIL = "mamie@example.test";
let clock = new Date("2026-12-01T10:00:00Z");
let t: TestApp;
let alex: string;
let lea: string;
let mamie: string;

beforeAll(async () => {
  t = await createTestApp({ OWNER_EMAILS: `${OWNER_EMAIL},${LEA_EMAIL},${MAMIE_EMAIL}` }, () => clock);
  alex = await signIn(t, OWNER_EMAIL);
  lea = await signIn(t, LEA_EMAIL);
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
  token: string,
  method: NonNullable<InjectOptions["method"]>,
  url: string,
  cookie?: string,
  payload?: object,
) =>
  send({
    method,
    url: `/public${url}`,
    headers: { "x-share-token": token, ...(cookie ? { cookie } : {}) },
    ...(payload ? { payload } : {}),
  });

async function list(cookie: string, name: string) {
  const created = await manage(cookie, "POST", "/lists", { name });
  expect(created.status).toBe(201);
  return created.body.id as string;
}

async function item(cookie: string, listId: string, input: string) {
  const created = await manage(cookie, "POST", "/items", { input, listId });
  expect(created.status).toBe(201);
  return created.body.id as string;
}

async function history(cookie: string, itemId: string) {
  return (await manage(cookie, "GET", `/items/${itemId}/history`)).body as {
    type: string;
    payload: Record<string, unknown>;
  }[];
}

let alexList: string;
let alexOther: string;
let leaList: string;
let christmas: string;
let bike: string;
let lamp: string;
let kite: string;
let invitation: string;

describe("an event made from a list", () => {
  it("puts the list into it at once, its day being the list's end date", async () => {
    alexList = await list(alex, "Noël d'Alex");
    bike = await item(alex, alexList, "Vélo 120 €");
    const created = await manage(alex, "POST", "/events", {
      name: "Noël en famille",
      kind: "christmas",
      date: "2026-12-25",
      revealDelayDays: 3,
      listId: alexList,
    });
    expect(created.status).toBe(201);
    christmas = created.body.id;
    expect(created.body).toMatchObject({
      role: "organizer",
      dateFrozen: false,
      people: [{ displayName: expect.any(String), organizer: true, me: true }],
      lists: [{ id: alexList, name: "Noël d'Alex" }],
    });

    const lists = (await manage(alex, "GET", "/lists")).body as { id: string; endDate: string | null }[];
    expect(lists.find((one) => one.id === alexList)).toMatchObject({
      endDate: "2026-12-25",
      event: { id: christmas, name: "Noël en famille", kind: "christmas", date: "2026-12-25" },
    });
    // Its items are in it, and their history says so (the owner's own entries)
    expect((await history(alex, bike)).map((entry) => entry.type)).toContain("added_to_event");
  });

  it("refuses a list of someone else", async () => {
    const other = await list(lea, "Pas à Alex");
    const refused = await manage(alex, "POST", "/events", { name: "X", date: "2026-12-25", listId: other });
    expect(refused.status).toBe(404);
  });

  it("lists the list's items among the event's, as in it through the list", async () => {
    const items = (await manage(alex, "GET", `/events/${christmas}/items`)).body as {
      id: string;
      throughList: boolean;
    }[];
    expect(items).toEqual([expect.objectContaining({ id: bike, throughList: true })]);
    // Choosing it again changes nothing; taking it out alone is refused: the list leaves instead
    expect((await manage(alex, "PUT", `/events/${christmas}/items/${bike}`)).status).toBe(204);
    expect((await manage(alex, "DELETE", `/events/${christmas}/items/${bike}`)).body).toEqual({
      error: "in_through_list",
    });
  });

  it("lets a list of another of the owner's events be chosen item by item", async () => {
    alexOther = await list(alex, "Maison");
    lamp = await item(alex, alexOther, "Lampe 40 €");
    expect((await manage(alex, "PUT", `/events/${christmas}/items/${lamp}`)).status).toBe(204);
    const items = (await manage(alex, "GET", `/events/${christmas}/items`)).body as {
      id: string;
      throughList: boolean;
    }[];
    expect(items.map((one) => [one.id, one.throughList])).toEqual([
      [bike, true],
      [lamp, false],
    ]);
  });
});

describe("attaching a list to an event", () => {
  it("moves it from one event to another, or out of any", async () => {
    const birthday = (
      await manage(alex, "POST", "/events", { name: "Anniversaire", kind: "birthday", date: "2027-03-02" })
    ).body.id as string;
    const moved = await manage(alex, "PATCH", `/lists/${alexOther}`, { eventId: birthday });
    expect(moved.body).toMatchObject({ endDate: "2027-03-02", event: { id: birthday } });
    const types = (await history(alex, lamp)).map((entry) => entry.type);
    expect(types.filter((type) => type === "added_to_event")).toHaveLength(2);

    const out = await manage(alex, "PATCH", `/lists/${alexOther}`, { eventId: null });
    expect(out.body).toMatchObject({ endDate: null, event: null });
    expect((await history(alex, lamp)).at(-1)).toMatchObject({
      type: "removed_from_event",
      payload: { eventId: birthday, listId: alexOther },
    });
  });

  it("refuses an event the owner is not one of the people of", async () => {
    const leaEvent = (await manage(lea, "POST", "/events", { name: "Chez Léa", date: "2026-12-31" })).body
      .id as string;
    expect((await manage(alex, "PATCH", `/lists/${alexOther}`, { eventId: leaEvent })).status).toBe(404);
  });
});

describe("an event shared by several people", () => {
  it("lets only the organiser invite, and the link changes each time", async () => {
    expect((await manage(lea, "POST", `/events/${christmas}/invitation`)).status).toBe(404);
    const first = await manage(alex, "POST", `/events/${christmas}/invitation`);
    expect(first.status).toBe(201);
    const second = await manage(alex, "POST", `/events/${christmas}/invitation`);
    invitation = second.body.token;
    expect(invitation).not.toBe(first.body.token);
    // The former link stops working
    expect((await manage(lea, "POST", "/events/invitation", { token: first.body.token })).body).toEqual({
      error: "invitation_not_found",
    });
    expect((await manage(lea, "POST", "/events/invitation", { token: "short" })).status).toBe(400);
  });

  it("tells what an invitation is for, then joins it", async () => {
    const preview = await manage(lea, "POST", "/events/invitation", { token: invitation });
    expect(preview.body).toMatchObject({
      id: christmas,
      name: "Noël en famille",
      date: "2026-12-25",
      joined: false,
    });
    expect(preview.body.organizer.displayName).toEqual(expect.any(String));

    const joined = await manage(lea, "POST", "/events/join", { token: invitation });
    expect(joined.status).toBe(200);
    expect(joined.body).toMatchObject({ id: christmas, role: "member", lists: [] });
    expect(joined.body.people).toHaveLength(2);
    // Twice changes nothing
    expect((await manage(lea, "POST", "/events/join", { token: invitation })).body.people).toHaveLength(2);
    expect((await manage(lea, "POST", "/events/invitation", { token: invitation })).body.joined).toBe(true);
    expect((await manage(lea, "GET", "/events")).body.map((one: { id: string }) => one.id)).toContain(
      christmas,
    );
  });

  it("lets someone who joined bring their own list, and see only their own items", async () => {
    leaList = await list(lea, "Noël de Léa");
    kite = await item(lea, leaList, "Cerf-volant 25 €");
    const attached = await manage(lea, "PATCH", `/lists/${leaList}`, { eventId: christmas });
    expect(attached.body).toMatchObject({ endDate: "2026-12-25" });
    const items = (await manage(lea, "GET", `/events/${christmas}/items`)).body as { id: string }[];
    expect(items.map((one) => one.id)).toEqual([kite]);
    // Never another person's item, through the event or by its id
    expect((await manage(lea, "PUT", `/events/${christmas}/items/${bike}`)).status).toBe(404);
    const mine = (await manage(alex, "GET", "/events")).body.find(
      (one: { id: string }) => one.id === christmas,
    );
    expect(mine.lists).toEqual([{ id: alexList, name: "Noël d'Alex" }]);
  });

  it("lets only the organiser change the event", async () => {
    expect((await manage(lea, "PATCH", `/events/${christmas}`, { name: "Le Noël de Léa" })).body).toEqual({
      error: "organizer_only",
    });
    expect((await manage(lea, "DELETE", `/events/${christmas}/invitation`)).status).toBe(403);
    expect((await manage(mamie, "PATCH", `/events/${christmas}`, { name: "X" })).status).toBe(404);
  });
});

let link: string;

describe("the event's link", () => {
  it("can be made by any of its people, and shows everyone's lists", async () => {
    const created = await manage(lea, "POST", "/share-links", {
      scope: "event",
      eventId: christmas,
      audience: "Mamie",
    });
    expect(created.status).toBe(201);
    link = created.body.token;
    expect(
      (await manage(mamie, "POST", "/share-links", { scope: "event", eventId: christmas, audience: "X" }))
        .status,
    ).toBe(404);

    const view = await pub(link, "GET", "/view", mamie);
    expect(view.status).toBe(200);
    expect(view.body.viewer).toBe("guest");
    expect(view.body.items.map((one: { id: string }) => one.id).sort()).toEqual([bike, kite, lamp].sort());
    expect(view.body.lists).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: alexList, name: "Noël d'Alex", mine: false }),
        expect.objectContaining({ id: leaList, name: "Noël de Léa", mine: false }),
      ]),
    );
    expect(view.body.event).toMatchObject({ id: christmas, open: true });
  });

  it("counts a gift for the event, and keeps it secret from that item's owner only", async () => {
    const given = await pub(link, "POST", `/items/${kite}/contributions`, mamie, { units: 1 });
    expect(given.status).toBe(201);
    expect(given.body.contribution.eventId).toBe(christmas);

    // Alex sees Léa's gift through the family's link, never his own items' gifts
    const seenByAlex = await pub(link, "GET", "/view", alex);
    expect(seenByAlex.body.viewer).toBe("guest");
    const byId = new Map(seenByAlex.body.items.map((one: { id: string }) => [one.id, one]));
    expect(byId.get(kite)).toMatchObject({
      own: false,
      funding: expect.objectContaining({ reservedUnits: 1 }),
    });
    expect(byId.get(bike)).toMatchObject({ own: true, funding: null });
    expect(seenByAlex.body.lists.find((one: { id: string }) => one.id === alexList).mine).toBe(true);

    // Léa sees nothing of it
    const seenByLea = await pub(link, "GET", "/view", lea);
    const kiteForLea = seenByLea.body.items.find((one: { id: string }) => one.id === kite);
    expect(kiteForLea).toMatchObject({ own: true, funding: null });
    // And may not give to her own item, while she may give to Alex's
    expect((await pub(link, "POST", `/items/${kite}/contributions`, lea, { units: 1 })).body).toEqual({
      error: "owner_cannot_contribute",
    });
    expect((await pub(link, "POST", `/items/${bike}/contributions`, lea, { units: 1 })).status).toBe(201);
  });

  it("is the owner's page only when every list shown is theirs", async () => {
    const own = await manage(alex, "POST", "/share-links", {
      scope: "event",
      eventId: christmas,
      audience: "Moi",
    });
    // Through his own link, Alex still sees Léa's list: he is a guest of hers
    expect((await pub(own.body.token, "GET", "/view", alex)).body.viewer).toBe("guest");
  });
});

describe("a list link of a list for an event", () => {
  it("says the event and counts a gift for it by default", async () => {
    const created = await manage(alex, "POST", "/share-links", {
      scope: "list",
      listId: alexList,
      audience: "Mamie",
    });
    const view = await pub(created.body.token, "GET", "/view", mamie);
    expect(view.body.list.eventId).toBe(christmas);
    expect(view.body.events).toEqual([expect.objectContaining({ id: christmas, open: true })]);
    expect(view.body.items[0].eventIds).toEqual([christmas]);

    const lampLink = await manage(alex, "POST", "/share-links", {
      scope: "list",
      listId: alexOther,
      audience: "Mamie",
    });
    // Lamp: its list is for no event, yet it was chosen for Christmas
    const lampView = await pub(lampLink.body.token, "GET", "/view", mamie);
    expect(lampView.body.list.eventId).toBeNull();
    expect(lampView.body.items[0].eventIds).toEqual([christmas]);
    const lampGift = await pub(lampLink.body.token, "POST", `/items/${lamp}/contributions`, mamie, {
      units: 1,
    });
    // Without a list event, a gift asks nothing and counts for none
    expect(lampGift.body.contribution.eventId).toBeNull();
  });
});

describe("the secret, person by person", () => {
  it("keeps the event as it is when a new date or delay would lift the secret at once", async () => {
    clock = new Date("2026-12-10T08:00:00Z");
    const change = (body: object) => manage(alex, "PATCH", `/events/${christmas}`, body);
    for (const body of [{ date: "2026-12-01" }, { date: "2026-12-09", revealDelayDays: 365 }]) {
      expect(await change(body)).toMatchObject({ status: 409, body: { error: "would_lift_secret" } });
    }
    const mine = (await manage(alex, "GET", "/events")).body.find(
      (one: { id: string }) => one.id === christmas,
    );
    expect(mine).toMatchObject({ date: "2026-12-25", secretLifted: false, dateFrozen: false });
    // Its settings saved again without a change, two days after the event, are no new date
    clock = new Date("2026-12-27T07:00:00Z");
    expect((await change({ date: mine.date, revealDelayDays: mine.revealDelayDays })).status).toBe(200);
    expect((await change({ revealDelayDays: 0 })).body).toEqual({ error: "would_lift_secret" });
  });

  it("lifts only for the person who lifts it, and freezes the date once lifted", async () => {
    clock = new Date("2026-12-27T08:00:00Z");
    expect((await manage(lea, "POST", `/events/${christmas}/reveal`)).body).toMatchObject({
      secretLifted: true,
    });
    // Léa now sees who gave her the kite; Alex still sees nothing of his own items
    expect((await history(lea, kite)).map((entry) => entry.type)).toContain("reserved");
    expect((await history(alex, bike)).map((entry) => entry.type)).not.toContain("reserved");
    const forAlex = (await manage(alex, "GET", "/events")).body.find(
      (one: { id: string }) => one.id === christmas,
    );
    expect(forAlex).toMatchObject({ secretLifted: false, canReveal: true, dateFrozen: true });
    expect((await manage(alex, "PATCH", `/events/${christmas}`, { date: "2026-12-26" })).body).toEqual({
      error: "secret_already_lifted",
    });

    // Gifts are closed for everyone's items since the event is over, whoever lifted their secret
    expect((await pub(link, "POST", `/items/${kite}/contributions`, mamie, { units: 1 })).body).toEqual({
      error: "event_closed",
    });
    expect((await pub(link, "POST", `/items/${bike}/contributions`, mamie, { units: 1 })).body).toEqual({
      error: "event_closed",
    });

    expect((await manage(alex, "POST", `/events/${christmas}/reveal`)).body).toMatchObject({
      secretLifted: true,
    });
    expect((await history(alex, bike)).map((entry) => entry.type)).toContain("reserved");
    expect((await pub(link, "GET", "/view", mamie)).body.event.open).toBe(false);

    const rows = await t.db
      .select()
      .from(schema.eventMembers)
      .where(eq(schema.eventMembers.eventId, christmas));
    expect(rows.every((row) => row.revealedAt !== null)).toBe(true);
  });

  it("takes no new gift on a list whose event is over, on its own link either", async () => {
    // A link made before: a frozen list gives no new one
    expect(
      (await manage(alex, "POST", "/share-links", { scope: "list", listId: alexList, audience: "Tata" }))
        .body,
    ).toEqual({ error: "list_frozen" });
    clock = new Date("2026-12-24T08:00:00Z");
    const created = await manage(alex, "POST", "/share-links", {
      scope: "list",
      listId: alexList,
      audience: "Tata",
    });
    const second = await item(alex, alexList, "Casque 30 €");
    clock = new Date("2026-12-27T08:00:00Z");
    const gift = await pub(created.body.token, "POST", `/items/${second}/contributions`, mamie, { units: 1 });
    expect(gift).toMatchObject({ status: 409, body: { error: "event_closed" } });
    const view = await pub(created.body.token, "GET", "/view", mamie);
    expect(view.body.items.every((one: { closed: boolean }) => one.closed)).toBe(true);
  });
});
