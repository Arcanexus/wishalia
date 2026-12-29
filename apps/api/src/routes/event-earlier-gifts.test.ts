import { schema } from "@wishalia/db";
import { eq } from "drizzle-orm";
import type { InjectOptions } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestApp, OWNER_EMAIL, signIn, type TestApp } from "../test/app.js";

// Gifts made outside the list's event: before the list was for it, or once its secret was lifted
let clock = new Date("2026-11-20T10:00:00Z");
let t: TestApp;
let alex: string;

beforeAll(async () => {
  t = await createTestApp({ OWNER_EMAILS: OWNER_EMAIL }, () => clock);
  alex = await signIn(t, OWNER_EMAIL);
}, 30_000);

afterAll(async () => {
  await t.close();
});

async function send(options: InjectOptions) {
  const response = await t.app.inject(options);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- JSON answers, read field by field
  return { status: response.statusCode, body: (response.body ? response.json() : null) as any };
}

const manage = (method: NonNullable<InjectOptions["method"]>, url: string, payload?: object) =>
  send({ method, url: `/manage${url}`, headers: { cookie: alex }, ...(payload ? { payload } : {}) });

async function sharedList(name: string) {
  const listId = (await manage("POST", "/lists", { name })).body.id as string;
  const link = await manage("POST", "/share-links", { scope: "list", listId, audience: "Famille" });
  expect(link.status).toBe(201);
  const token = new URL(link.body.url as string).pathname.split("/").pop() ?? "";
  return { listId, token };
}

const item = async (listId: string, input: string) =>
  (await manage("POST", "/items", { input, listId })).body.id as string;

async function give(token: string, itemId: string, guestName: string) {
  const given = await send({
    method: "POST",
    url: `/public/items/${itemId}/contributions`,
    headers: { "x-share-token": token },
    payload: { guestName },
  });
  expect(given.status).toBe(201);
  return given.body as { contribution: { id: string; eventId: string | null }; withdrawKey: string };
}

/** Does something while the list is for no event, as if its event had not frozen it. */
async function outOfEvent<T>(listId: string, act: () => Promise<T>): Promise<T> {
  const mine = eq(schema.wishLists.id, listId);
  const [list] = await t.db.select().from(schema.wishLists).where(mine);
  await t.db.update(schema.wishLists).set({ eventId: null }).where(mine);
  const result = await act();
  await t.db
    .update(schema.wishLists)
    .set({ eventId: list?.eventId ?? null })
    .where(mine);
  return result;
}

/** Who the owner sees gave this item. */
async function givers(itemId: string): Promise<unknown[]> {
  const { body } = await manage("POST", "/items/histories", { itemIds: [itemId] });
  return (body[itemId] as { type: string; payload: { name?: string } }[])
    .filter((entry) => entry.type === "reserved")
    .map((entry) => entry.payload.name);
}

/** What the owner's own look at their link says of each item: its funding, or null. */
async function ownView(token: string): Promise<Record<string, unknown>> {
  const { body } = await send({
    method: "GET",
    url: "/public/view",
    headers: { cookie: alex, "x-share-token": token },
  });
  expect(body.viewer).toBe("owner");
  return Object.fromEntries(
    (body.items as { id: string; funding: unknown }[]).map((one) => [one.id, one.funding]),
  );
}

describe("a gift made before the list was for its event", () => {
  let listId: string;
  let token: string;
  let camera: string;
  let clockItem: string;
  let early: Awaited<ReturnType<typeof give>>;

  it("stays secret until the event's secret is lifted", async () => {
    ({ listId, token } = await sharedList("Noël d'Alex"));
    camera = await item(listId, "Appareil photo");
    clockItem = await item(listId, "Pendulette");
    early = await give(token, camera, "Mamie");
    expect(early.contribution.eventId).toBeNull();

    clock = new Date("2026-12-01T10:00:00Z");
    const event = { name: "Noël", kind: "christmas", date: "2026-12-25", revealDelayDays: 0, listId };
    expect((await manage("POST", "/events", event)).status).toBe(201);
    clock = new Date("2026-12-25T12:00:00Z");
    expect(await givers(camera)).toEqual([]);
    expect(await ownView(token)).toEqual({ [camera]: null, [clockItem]: null });
  });

  it("shows with the others once it is, and can no longer be withdrawn", async () => {
    clock = new Date("2026-12-26T12:00:00Z");
    expect(await givers(camera)).toEqual(["Mamie"]);
    expect((await ownView(token))[camera]).toMatchObject({ state: "complete" });
    const late = await send({
      method: "DELETE",
      url: `/public/contributions/${early.contribution.id}`,
      headers: { "x-share-token": token, "x-withdraw-key": early.withdrawKey },
    });
    expect(late).toEqual({ status: 409, body: { error: "list_closed" } });
  });

  it("keeps a gift made after the secret was lifted, and tells nothing of which wish has one", async () => {
    // Refused since a list freezes with its event (docs/frozen-lists.md); older ones may hold one
    const refused = await send({
      method: "POST",
      url: `/public/items/${clockItem}/contributions`,
      headers: { "x-share-token": token },
      payload: { guestName: "Léa" },
    });
    expect(refused).toEqual({ status: 409, body: { error: "event_closed" } });
    const next = await outOfEvent(listId, () => give(token, clockItem, "Léa"));
    expect(next.contribution.eventId).toBeNull();
    clock = new Date("2026-12-27T12:00:00Z");
    expect(await givers(clockItem)).toEqual([]);
    expect(await givers(camera)).toEqual(["Mamie"]);
    // One wish hidden among others shown would give it away: the owner's look hides them all
    expect(await ownView(token)).toEqual({ [camera]: null, [clockItem]: null });
  });
});

describe("a list put into an event already over", () => {
  it("keeps its gifts secret: the choice of an event never lifts them", async () => {
    const { listId, token } = await sharedList("Anniversaire");
    const book = await item(listId, "Livre");
    await give(token, book, "Paul");
    clock = new Date("2026-12-28T12:00:00Z");
    const events = (await manage("GET", "/events")).body as { id: string }[];
    const attached = await manage("PATCH", `/lists/${listId}`, { eventId: events[0]?.id });
    expect(attached).toEqual({ status: 409, body: { error: "event_over" } });
    // As an older release let it be
    await t.db
      .update(schema.wishLists)
      .set({ eventId: events[0]?.id ?? null, eventSince: clock })
      .where(eq(schema.wishLists.id, listId));
    clock = new Date("2026-12-29T12:00:00Z");
    expect(await givers(book)).toEqual([]);
  });
});
