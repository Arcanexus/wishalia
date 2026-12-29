import { schema } from "@wishalia/db";
import { memoryStorage } from "@wishalia/storage";
import { and, eq, isNull } from "drizzle-orm";
import type { InjectOptions } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestApp, OWNER_EMAIL, signIn, type TestApp } from "../test/app.js";

const OTHER_EMAIL = "other@example.test";
const hex = "ab".repeat(32);
const storage = memoryStorage();
const clock = new Date("2026-12-01T10:00:00Z");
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

const guest = (
  token: string,
  method: NonNullable<InjectOptions["method"]>,
  url: string,
  options: { payload?: object; headers?: Record<string, string> } = {},
) =>
  send({
    method,
    url: `/public${url}`,
    headers: { "x-share-token": token, ...options.headers },
    ...(options.payload ? { payload: options.payload } : {}),
  });

async function newList(name: string, cookie = owner) {
  const list = await manage(cookie, "POST", "/lists", { name });
  expect(list.status).toBe(201);
  return list.body.id as string;
}

async function newItem(input: string, listId: string) {
  const created = await manage(owner, "POST", "/items", { input, listId });
  expect(created.status).toBe(201);
  return created.body.id as string;
}

async function linkTo(listId: string, audience = "Mamie") {
  const link = await manage(owner, "POST", "/share-links", { scope: "list", listId, audience });
  expect(link.status).toBe(201);
  return link.body.token as string;
}

const typesOf = async (itemId: string) =>
  (await manage(owner, "GET", `/items/${itemId}/history`)).body.map((entry: { type: string }) => entry.type);

const viewItem = async (token: string, itemId: string) =>
  ((await guest(token, "GET", "/view")).body.items as { id: string; funding: unknown }[]).find(
    (item) => item.id === itemId,
  );

describe("transferring a wish to another list", () => {
  it("goes on with what was given, first in its new list, and stays frozen where it was", async () => {
    const christmas = await newList("Noël");
    const birthday = await newList("Anniversaire");
    await newItem("Livre", birthday);
    const bike = await newItem("Vélo", christmas);
    expect(
      (await manage(owner, "PATCH", `/items/${bike}`, { kind: "pool", targetCents: 40_000 })).status,
    ).toBe(200);
    const mamie = await linkTo(christmas);
    const given = await guest(mamie, "POST", `/items/${bike}/contributions`, {
      payload: { guestName: "Mamie", amountCents: 15_000 },
    });
    expect(given.status).toBe(201);

    const moved = await manage(owner, "PATCH", `/items/${bike}`, { listId: birthday });
    expect(moved.status).toBe(200);
    expect(moved.body).toMatchObject({ listId: birthday, status: "open" });
    // Nothing about the gift in the answer (anti-spoil)
    expect(JSON.stringify(moved.body)).not.toContain("15000");
    const next = moved.body.id as string;
    expect(next).not.toBe(bike);
    const items = (await manage(owner, "GET", `/lists/${birthday}/items`)).body as { id: string }[];
    expect(items[0]?.id).toBe(next);
    expect(await typesOf(bike)).toContain("transferred");
    const [old] = (await manage(owner, "GET", `/lists/${christmas}/items`)).body;
    expect(old).toMatchObject({ id: bike, continuedIn: { itemId: next, listName: "Anniversaire" } });

    // The one kept for the record no longer changes, the one that goes on does
    const book = await newItem("Livre de recettes", christmas);
    const event = (await manage(owner, "POST", "/events", { name: "Fête", date: "2027-03-01" })).body;
    for (const [method, url, payload] of [
      ["PATCH", `/items/${bike}`, { targetCents: 1 }],
      ["PATCH", `/items/${bike}`, { status: "received" }],
      ["POST", `/items/${bike}/refresh`, undefined],
      ["POST", `/lists/${christmas}/series`, { itemIds: [bike, book] }],
      ["PUT", `/events/${event.id}/items/${bike}`, undefined],
    ] as const) {
      expect((await manage(owner, method, url, payload)).body).toEqual({ error: "goes_on_elsewhere" });
    }
    const dearer = await manage(owner, "PATCH", `/items/${next}`, { targetCents: 45_000 });
    expect(dearer.body.targetCents).toBe(45_000);
    // Not counted among the wishes of the list any more
    const lists = (await manage(owner, "GET", "/lists")).body as { id: string; itemCount: number }[];
    expect(lists.find((list) => list.id === christmas)?.itemCount).toBe(1);
    // Archived and restored, as anything kept for the record
    for (const status of ["archived", "open"]) {
      expect((await manage(owner, "PATCH", `/items/${bike}`, { status })).body.status).toBe(status);
    }

    // The guests of the new list see the pool where it stands, without the name of who gave
    const cousins = await linkTo(birthday, "Cousins");
    expect(await viewItem(cousins, next)).toMatchObject({
      funding: { totalCents: 15_000, remainingCents: 30_000, contributors: [{ name: null, mine: false }] },
    });
    // Mamie is told on her link that it went on, and may still take her gift back from there
    expect(await viewItem(mamie, bike)).toBeUndefined();
    const late = await guest(mamie, "POST", `/items/${bike}/contributions`, {
      payload: { guestName: "Mamie", amountCents: 1000 },
    });
    expect(late).toEqual({ status: 409, body: { error: "item_closed" } });
    const gift = { id: given.body.contribution.id as string, key: given.body.withdrawKey as string };
    const gone = await guest(mamie, "POST", "/gifts/gone", { payload: { gifts: [gift] } });
    expect(gone.body).toEqual([expect.objectContaining({ id: gift.id, itemId: bike, state: "moved" })]);
    // The cousins' link knows nothing of a gift made on another list
    expect((await guest(cousins, "POST", "/gifts/gone", { payload: { gifts: [gift] } })).body).toEqual([]);
    const withdrawn = await guest(mamie, "DELETE", `/contributions/${gift.id}`, {
      headers: { "x-withdraw-key": gift.key },
    });
    expect(withdrawn.status).toBe(204);
    expect(await viewItem(cousins, next)).toMatchObject({ funding: { totalCents: 0 } });
    expect((await guest(mamie, "POST", "/gifts/gone", { payload: { gifts: [gift] } })).body).toEqual([]);
  });

  it("keeps a gift's secret with the list it was made on", async () => {
    const before = await newList("Avant");
    const lifted = await newList("Déjà ouverte");
    for (const id of [before, lifted]) {
      expect((await manage(owner, "PATCH", `/lists/${id}`, { revealMode: "manual" })).status).toBe(200);
    }
    expect((await manage(owner, "POST", `/lists/${lifted}/reveal`)).status).toBe(200);
    const lamp = await newItem("Lampe", before);
    const token = await linkTo(before);
    expect(
      (await guest(token, "POST", `/items/${lamp}/contributions`, { payload: { guestName: "Paul" } })).status,
    ).toBe(201);

    // Moved to a list whose secret is lifted: the gift stays secret all the same
    const sent = await manage(owner, "PATCH", `/items/${lamp}`, { listId: lifted });
    expect(sent.status).toBe(200);
    const next = sent.body.id as string;
    expect(await typesOf(next)).not.toContain("reserved");
    const asOwner = await send({
      method: "GET",
      url: "/public/view",
      headers: { "x-share-token": await linkTo(lifted), cookie: owner },
    });
    expect(asOwner.body.items.find((item: { id: string }) => item.id === next)).toMatchObject({
      funding: null,
    });

    // Lifted on the list it was made on, it shows
    expect((await manage(owner, "POST", `/lists/${before}/reveal`)).status).toBe(200);
    expect(await typesOf(next)).toContain("reserved");
  });

  it("goes on in the events it was chosen for", async () => {
    const from = await newList("Envies");
    const to = await newList("Autres envies");
    const pen = await newItem("Stylo", from);
    const event = (await manage(owner, "POST", "/events", { name: "Fête", date: "2027-02-01" })).body;
    expect((await manage(owner, "PUT", `/events/${event.id}/items/${pen}`)).status).toBe(204);
    const next = (await manage(owner, "PATCH", `/items/${pen}`, { listId: to })).body.id as string;
    const held = (await manage(owner, "GET", `/events/${event.id}/items`)).body as { id: string }[];
    expect(held.map((item) => item.id)).toEqual([next]);
  });

  it("stays transferred when a copy in the middle of the chain is deleted", async () => {
    const lists = [await newList("Un"), await newList("Deux"), await newList("Trois")];
    const first = await newItem("Lampe", lists[0] ?? "");
    const second = (await manage(owner, "PATCH", `/items/${first}`, { listId: lists[1] })).body.id as string;
    const third = (await manage(owner, "PATCH", `/items/${second}`, { listId: lists[2] })).body.id as string;
    const counts = async () => {
      const all = (await manage(owner, "GET", "/lists")).body as { id: string; itemCount: number }[];
      return lists.map((id) => all.find((list) => list.id === id)?.itemCount);
    };
    expect(await counts()).toEqual([0, 0, 1]);

    expect((await manage(owner, "DELETE", `/items/${second}`)).status).toBeLessThan(300);
    expect(await counts()).toEqual([0, 0, 1]);
    // Once the last one is gone too, the first is a wish again
    expect((await manage(owner, "DELETE", `/items/${third}`)).status).toBeLessThan(300);
    expect(await counts()).toEqual([1, 0, 0]);
  });

  it("refuses an archived wish, before anything changes", async () => {
    const from = await newList("Ici");
    const to = await newList("Là");
    const pen = await newItem("Stylo", from);
    const both = await manage(owner, "PATCH", `/items/${pen}`, { listId: to, status: "archived" });
    expect(both.body).toEqual({ error: "not_open", itemId: pen });
    await manage(owner, "PATCH", `/items/${pen}`, { status: "archived" });
    const sent = await manage(owner, "POST", "/items/transfer", { itemIds: [pen], how: "move", listId: to });
    expect(sent).toMatchObject({ status: 409, body: { error: "not_open", itemId: pen } });
  });

  it("takes a series' volumes along", async () => {
    const from = await newList("Mangas");
    const to = await newList("Mangas 2027");
    const volumes = [await newItem("One Piece T1", from), await newItem("One Piece T2", from)];
    const series = await manage(owner, "POST", `/lists/${from}/series`, { itemIds: volumes });
    expect(series.status).toBe(201);
    const sent = await manage(owner, "PATCH", `/items/${series.body.id}`, { listId: to });
    expect(sent.status).toBe(200);
    const items = (await manage(owner, "GET", `/lists/${to}/items`)).body as {
      id: string;
      parentId: string;
    }[];
    expect(items.filter((item) => item.parentId === sent.body.id)).toHaveLength(2);
  });
});

describe("copying a wish", () => {
  it("copies what describes it, its images and its volumes, never what was given", async () => {
    const from = await newList("BD");
    const to = await newList("BD 2027");
    const t1 = await newItem("Astérix T1 https://shop.example/asterix-1", from);
    const t2 = await newItem("Astérix T2", from);
    const series = (await manage(owner, "POST", `/lists/${from}/series`, { itemIds: [t1, t2] })).body;
    expect((await manage(owner, "PATCH", `/items/${t2}`, { status: "received" })).status).toBe(200);
    // An image on the first volume, as the worker would have kept it
    await storage.put(`wishes/${t1}/cover`, new Uint8Array([1, 2, 3]), "image/webp");
    const [image] = await t.db
      .insert(schema.wishImages)
      .values({ wishId: t1, source: "page", key: `wishes/${t1}/cover`, contentType: "image/webp", bytes: 3 })
      .returning();
    await t.db
      .update(schema.wishes)
      .set({ imageId: image?.id, enrichment: "done" })
      .where(eq(schema.wishes.id, t1));
    const token = await linkTo(from);
    expect(
      (await guest(token, "POST", `/items/${t1}/contributions`, { payload: { guestName: "Léa" } })).status,
    ).toBe(201);

    const copied = await manage(owner, "POST", `/items/${series.id}/copy`, { listId: to });
    expect(copied.status).toBe(201);
    expect(copied.body).toMatchObject({ kind: "series", title: series.title, listId: to, status: "open" });
    const copyId = copied.body.id as string;
    expect(copyId).not.toBe(series.id);

    const items = (await manage(owner, "GET", `/lists/${to}/items`)).body as {
      id: string;
      parentId: string | null;
      title: string;
      status: string;
      url: string | null;
      image: unknown;
      enrichment: string | null;
    }[];
    expect(items[0]?.id).toBe(copyId);
    const copies = items.filter((item) => item.parentId === copyId);
    expect(copies.map((item) => [item.title, item.status])).toEqual([
      ["Astérix T1", "open"],
      ["Astérix T2", "received"],
    ]);
    expect(copies[0]).toMatchObject({ url: "https://shop.example/asterix-1", enrichment: "done" });
    expect(copies[0]?.image).not.toBeNull();
    // Its own file: deleting the original never takes the copy's
    const [copyImage] = await t.db
      .select()
      .from(schema.wishImages)
      .where(eq(schema.wishImages.wishId, copies[0]?.id ?? ""));
    expect(copyImage?.key).toMatch(new RegExp(`^wishes/${copies[0]?.id}/`));
    expect(storage.objects.get(copyImage?.key ?? "")?.body).toEqual(new Uint8Array([1, 2, 3]));

    // Nothing given to the copy: its guests can give it again
    const contributions = await t.db
      .select()
      .from(schema.contributions)
      .where(
        and(eq(schema.contributions.wishId, copies[0]?.id ?? ""), isNull(schema.contributions.withdrawnAt)),
      );
    expect(contributions).toEqual([]);
    const cousins = await linkTo(to, "Cousins");
    expect(await viewItem(cousins, copies[0]?.id ?? "")).toMatchObject({ funding: { state: "free" } });

    expect(await typesOf(series.id)).toContain("copied");
    const history = (await manage(owner, "GET", `/items/${copyId}/history`)).body;
    expect(history[0]).toMatchObject({ type: "created", payload: { copyOf: series.id } });
  });

  it("copies on the same list, a wish still being read is read again", async () => {
    const list = await newList("Maison");
    const lamp = await newItem("https://shop.example/lampe", list);
    await t.db.update(schema.wishes).set({ enrichment: "running" }).where(eq(schema.wishes.id, lamp));
    const copied = await manage(owner, "POST", `/items/${lamp}/copy`, { listId: list });
    expect(copied.status).toBe(201);
    const [row] = await t.db.select().from(schema.wishes).where(eq(schema.wishes.id, copied.body.id));
    expect(row).toMatchObject({ listId: list, enrichment: "pending", enrichmentAttempts: 0 });
  });

  it("leaves out an image whose file cannot be copied", async () => {
    const list = await newList("Jardin");
    const hose = await newItem("Tuyau", list);
    const [image] = await t.db
      .insert(schema.wishImages)
      .values({
        wishId: hose,
        source: "upload",
        key: `wishes/${hose}/lost`,
        contentType: "image/png",
        bytes: 1,
      })
      .returning();
    await t.db.update(schema.wishes).set({ imageId: image?.id }).where(eq(schema.wishes.id, hose));
    const copied = await manage(owner, "POST", `/items/${hose}/copy`, { listId: list });
    expect(copied.status).toBe(201);
    expect(copied.body.image).toBeNull();
  });

  it("refuses another owner's wish or list, a deleted wish, and a wrong body", async () => {
    const mine = await newList("Moi");
    const theirs = await newList("Pas à moi", other);
    const pen = await newItem("Stylo", mine);
    expect((await manage(owner, "POST", `/items/${pen}/copy`, { listId: theirs })).status).toBe(404);
    expect((await manage(other, "POST", `/items/${pen}/copy`, { listId: theirs })).status).toBe(404);
    expect((await manage(owner, "POST", `/items/${pen}/copy`, { listId: "nope" })).status).toBe(400);
    expect((await manage(owner, "DELETE", `/items/${pen}`)).status).toBe(204);
    expect((await manage(owner, "POST", `/items/${pen}/copy`, { listId: mine })).status).toBe(404);
  });
});
