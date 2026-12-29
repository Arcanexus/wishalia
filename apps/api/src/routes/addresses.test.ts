import type { InjectOptions } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ADDRESS_CHANGES_PER_MINUTE } from "../addresses.js";
import { createTestApp, OWNER_EMAIL, signIn, type TestApp } from "../test/app.js";
import { ADDRESS_MISSES_PER_MINUTE } from "./public/index.js";

const FAMILY_EMAIL = "cousin@example.test";
let clock = new Date("2026-12-01T10:00:00Z");
const later = (days: number) => (clock = new Date(clock.getTime() + days * 24 * 3600 * 1000));
let t: TestApp;
let owner: string;
let cousin: string;

beforeAll(async () => {
  t = await createTestApp({ OWNER_EMAILS: `${OWNER_EMAIL},${FAMILY_EMAIL}` }, () => clock);
  owner = await signIn(t, OWNER_EMAIL);
  cousin = await signIn(t, FAMILY_EMAIL);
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

/** The guests' view through a readable address, from one client address. */
const visit = (address: string, ip = "203.0.113.7") =>
  send({ method: "GET", url: "/public/view", headers: { "x-share-address": address }, remoteAddress: ip });

async function link(cookie: string, listId: string, audience: string) {
  const created = await manage(cookie, "POST", "/share-links", { scope: "list", listId, audience });
  expect(created.status).toBe(201);
  return created.body as { id: string; token: string };
}

let listId: string;
let cousinList: string;

beforeAll(async () => {
  listId = (await manage(owner, "POST", "/lists", { name: "Noël" })).body.id;
  cousinList = (await manage(cousin, "POST", "/lists", { name: "Noël" })).body.id;
  await manage(owner, "POST", "/items", { input: "Lampe", listId });
});

describe("a share link whose long address was lost", () => {
  const renew = (cookie: string, id: string) => manage(cookie, "POST", `/share-links/${id}/renew`);
  const view = async (token: string) =>
    (await t.app.inject({ method: "GET", url: "/public/view", headers: { "x-share-token": token } }))
      .statusCode;

  it("gets a new one, on the same link: the former stops, the readable address stays", async () => {
    const lost = await link(owner, listId, "Tonton");
    await manage(owner, "PUT", `/share-links/${lost.id}/address`, { address: "pour-tonton" });
    const renewed = await renew(owner, lost.id);
    expect(renewed.status).toBe(200);
    expect(renewed.body).toMatchObject({
      id: lost.id,
      audience: "Tonton",
      active: true,
      address: "pour-tonton",
    });
    expect(renewed.body.url).toMatch(new RegExp(`/s/${renewed.body.token}$`));
    expect(renewed.body.token).not.toBe(lost.token);
    expect(await view(lost.token)).toBe(404);
    expect(await view(renewed.body.token)).toBe(200);
    expect(JSON.stringify((await manage(owner, "GET", "/share-links")).body)).not.toContain(
      renewed.body.token,
    );
  });

  it("is its owner's only, and never comes back once revoked", async () => {
    const lost = await link(owner, listId, "Voisins");
    expect((await renew(cousin, lost.id)).status).toBe(404);
    expect(await view(lost.token)).toBe(200);
    await manage(owner, "POST", `/share-links/${lost.id}/revoke`);
    expect((await renew(owner, lost.id)).status).toBe(404);
  });
});

describe("a share link's readable address", () => {
  it("is normalised, listed with the link, and opens what the link opens", async () => {
    const mamie = await link(owner, listId, "Mamie");
    const set = await manage(owner, "PUT", `/share-links/${mamie.id}/address`, { address: " Noël de Léa " });
    expect(set.status).toBe(200);
    expect(set.body).toMatchObject({
      address: "noel-de-lea",
      addressUrl: "https://wishalia.test/noel-de-lea",
    });
    const listed = (await manage(owner, "GET", "/share-links")).body.find(
      (row: { id: string }) => row.id === mamie.id,
    );
    expect(listed.address).toBe("noel-de-lea");
    const view = await visit("noel-de-lea");
    expect(view.status).toBe(200);
    expect(view.body.audience).toBe("Mamie");
    // Asking again for the same changes nothing
    expect(
      (await manage(owner, "PUT", `/share-links/${mamie.id}/address`, { address: "noel-de-lea" })).status,
    ).toBe(200);
  });

  it("refuses what cannot be an address, and says why", async () => {
    const other = await link(owner, listId, "Les cousins");
    for (const [typed, reason] of [
      ["Léa", "too_short"],
      ["a".repeat(50), "too_long"],
      ["Préférences", "reserved"],
    ] as const) {
      const refused = await manage(owner, "PUT", `/share-links/${other.id}/address`, { address: typed });
      expect(refused.status).toBe(400);
      expect(refused.body).toMatchObject({ error: "address_invalid", reason });
    }
    expect((await manage(owner, "PUT", `/share-links/${other.id}/address`, {})).status).toBe(400);
  });

  it("is one person's: somebody else gets free ones to choose from", async () => {
    const theirs = await link(cousin, cousinList, "Tata");
    const taken = await manage(cousin, "PUT", `/share-links/${theirs.id}/address`, {
      address: "noel-de-lea",
    });
    expect(taken.status).toBe(409);
    expect(taken.body).toMatchObject({ error: "address_taken", address: "noel-de-lea" });
    expect(taken.body.suggestions).toEqual(["noel-de-lea-2", "noel-de-lea-3", "noel-de-lea-4"]);
    // Nobody changes another person's link
    expect((await manage(cousin, "DELETE", `/share-links/${theirs.id}/address`)).status).toBe(200);
    const [mamie] = (await manage(owner, "GET", "/share-links")).body.filter(
      (row: { address: string | null }) => row.address,
    );
    expect(
      (await manage(cousin, "PUT", `/share-links/${mamie.id}/address`, { address: "volee" })).status,
    ).toBe(404);
  });

  it("changes: the former address leads to the new one for a while, then frees itself", async () => {
    const mamie = (await manage(owner, "GET", "/share-links")).body.find(
      (row: { address: string | null }) => row.address === "noel-de-lea",
    );
    const moved = await manage(owner, "PUT", `/share-links/${mamie.id}/address`, { address: "noel-mamie" });
    expect(moved.body.address).toBe("noel-mamie");
    expect(await visit("noel-de-lea")).toEqual({
      status: 404,
      body: { error: "link_moved", address: "noel-mamie" },
    });
    // Held for the owner: nobody else takes it
    const theirs = await link(cousin, cousinList, "Tonton");
    expect(
      (await manage(cousin, "PUT", `/share-links/${theirs.id}/address`, { address: "noel-de-lea" })).status,
    ).toBe(409);
    later(31);
    expect((await visit("noel-de-lea")).body).toEqual({ error: "link_not_found" });
    const freed = await manage(cousin, "PUT", `/share-links/${theirs.id}/address`, {
      address: "noel-de-lea",
    });
    expect(freed.status).toBe(200);
    expect((await visit("noel-de-lea")).body.audience).toBe("Tonton");
  });

  it("moves an address between the owner's own links, and goes away with a revoked link", async () => {
    const a = await link(owner, listId, "Parrain");
    const b = await link(owner, listId, "Marraine");
    await manage(owner, "PUT", `/share-links/${a.id}/address`, { address: "pour-parrain" });
    const moved = await manage(owner, "PUT", `/share-links/${b.id}/address`, { address: "pour-parrain" });
    expect(moved.status).toBe(200);
    expect((await visit("pour-parrain")).body.audience).toBe("Marraine");
    const listed = (await manage(owner, "GET", "/share-links")).body;
    expect(listed.find((row: { id: string }) => row.id === a.id).address).toBeNull();

    const revoked = await manage(owner, "POST", `/share-links/${b.id}/revoke`);
    expect(revoked.body.address).toBeNull();
    expect((await visit("pour-parrain")).status).toBe(404);
    // A revoked link takes no address any more
    expect(
      (await manage(owner, "PUT", `/share-links/${b.id}/address`, { address: "autre-nom" })).status,
    ).toBe(404);
    // But the owner can give it to another of their links at once
    expect(
      (await manage(owner, "PUT", `/share-links/${a.id}/address`, { address: "pour-parrain" })).status,
    ).toBe(200);
    expect((await manage(owner, "DELETE", `/share-links/${a.id}/address`)).body.address).toBeNull();
    expect((await visit("pour-parrain")).status).toBe(404);
  });

  it("slows down whoever tries addresses that open nothing", async () => {
    const ip = "198.51.100.9";
    for (let n = 0; n < ADDRESS_MISSES_PER_MINUTE; n += 1) {
      expect((await visit(`prenom-${n}`, ip)).status).toBe(404);
    }
    // Past the limit, even an address that exists answers 429 to them
    expect((await visit("noel-mamie", ip)).status).toBe(429);
    expect((await visit("noel-mamie")).status).toBe(200);
    // A malformed one too, and nothing is looked up
    expect((await visit("NOEL", "192.0.2.1")).status).toBe(404);
  });

  it("limits how many addresses an owner tries in a minute", async () => {
    const tries = await link(owner, listId, "Essais");
    let last = 200;
    for (let n = 0; n <= ADDRESS_CHANGES_PER_MINUTE; n += 1) {
      last = (await manage(owner, "PUT", `/share-links/${tries.id}/address`, { address: `essai-${n}` }))
        .status;
    }
    expect(last).toBe(429);
    later(1);
  });
});

describe("a public list's readable address", () => {
  let publicList: string;

  beforeAll(async () => {
    publicList = (await manage(owner, "POST", "/lists", { name: "Livres" })).body.id;
  });

  it("only while the list is public", async () => {
    const refused = await manage(owner, "PUT", `/lists/${publicList}/address`, { address: "livres-alex" });
    expect(refused).toEqual({ status: 409, body: { error: "list_not_public" } });
    expect(
      (await manage(cousin, "PUT", `/lists/${publicList}/address`, { address: "livres-x" })).status,
    ).toBe(404);
  });

  it("opens the open link, shows on the list and in the home page's search", async () => {
    await manage(owner, "PATCH", `/lists/${publicList}`, { visibility: "public" });
    const set = await manage(owner, "PUT", `/lists/${publicList}/address`, { address: "Livres d'Alex" });
    expect(set.status).toBe(200);
    expect(set.body).toMatchObject({
      openAddress: "livres-d-alex",
      openAddressUrl: "https://wishalia.test/livres-d-alex",
    });
    expect(set.body.openUrl).toMatch(/\/s\/[A-Za-z0-9_-]{43}$/);
    expect((await visit("livres-d-alex")).body.list.name).toBe("Livres");
    const home = await send({ method: "GET", url: "/public/home?q=livres" });
    expect(home.body.lists.map((list: { path: string }) => list.path)).toContain("/livres-d-alex");
  });

  it("stops while the list is private, and comes back with it", async () => {
    await manage(owner, "PATCH", `/lists/${publicList}`, { visibility: "private" });
    expect((await visit("livres-d-alex")).status).toBe(404);
    // Still the owner's: nobody takes it meanwhile
    const theirs = await link(cousin, cousinList, "Mamie");
    expect(
      (await manage(cousin, "PUT", `/share-links/${theirs.id}/address`, { address: "livres-d-alex" })).status,
    ).toBe(409);
    const again = await manage(owner, "PATCH", `/lists/${publicList}`, { visibility: "public" });
    expect(again.body.openAddress).toBe("livres-d-alex");
    expect((await visit("livres-d-alex")).status).toBe(200);
  });

  it("can be removed, and goes with the deleted list", async () => {
    const removed = await manage(owner, "DELETE", `/lists/${publicList}/address`);
    expect(removed.body.openAddress).toBeNull();
    await manage(owner, "PUT", `/lists/${publicList}/address`, { address: "livres-d-alex" });
    expect((await manage(owner, "DELETE", `/lists/${publicList}`)).status).toBe(204);
    expect((await visit("livres-d-alex")).status).toBe(404);
    expect((await manage(owner, "DELETE", `/lists/${publicList}/address`)).status).toBe(404);
  });
});

describe("several readable addresses", () => {
  let list: string;
  let mamie: { id: string };
  const put = (id: string, address: string, replaces?: string | null) =>
    manage(owner, "PUT", `/share-links/${id}/address`, {
      address,
      ...(replaces === undefined ? {} : { replaces }),
    });
  const all = (body: { addresses: { address: string }[] }) => body.addresses.map((one) => one.address).sort();

  beforeAll(async () => {
    later(1);
    list = (await manage(owner, "POST", "/lists", { name: "Anniversaire" })).body.id;
    mamie = await link(owner, list, "Mamie");
  });

  it("adds them to the long address, all opening the same link", async () => {
    await put(mamie.id, "anniv-un", null);
    clock = new Date(clock.getTime() + 1000);
    const two = await put(mamie.id, "anniv-deux", null);
    expect(two.body.addresses).toEqual([
      { address: "anniv-un", url: "https://wishalia.test/anniv-un" },
      { address: "anniv-deux", url: "https://wishalia.test/anniv-deux" },
    ]);
    // The first is the one shown elsewhere
    expect(two.body.address).toBe("anniv-un");
    for (const one of ["anniv-un", "anniv-deux"]) expect((await visit(one)).body.audience).toBe("Mamie");
  });

  it("changes the one asked, in its place; the former leads to the new one, even twice changed", async () => {
    await put(mamie.id, "anniv-bis", "anniv-un");
    const changed = await put(mamie.id, "anniv-ter", "anniv-bis");
    expect(changed.body.address).toBe("anniv-ter");
    expect(all(changed.body)).toEqual(["anniv-deux", "anniv-ter"]);
    for (const former of ["anniv-un", "anniv-bis"]) {
      expect((await visit(former)).body).toEqual({ error: "link_moved", address: "anniv-ter" });
    }
    // Taken back, it opens the link again, and the others follow
    await put(mamie.id, "anniv-un", "anniv-ter");
    expect((await visit("anniv-un")).status).toBe(200);
    expect((await visit("anniv-ter")).body.address).toBe("anniv-un");
    expect((await put(mamie.id, "anniv-x", "pas-a-elle")).status).toBe(404);
  });

  it("removes the one asked, which leads nowhere, and only that one", async () => {
    const one = `/share-links/${mamie.id}/address?address=`;
    const removed = await manage(owner, "DELETE", `${one}anniv-un`);
    expect(all(removed.body)).toEqual(["anniv-deux"]);
    expect((await visit("anniv-un")).body).toEqual({ error: "link_not_found" });
    expect((await visit("anniv-ter")).body).toEqual({ error: "link_not_found" });
    expect((await visit("anniv-deux")).status).toBe(200);
    expect((await manage(owner, "DELETE", `${one}anniv-un`)).status).toBe(404);
  });

  it("stops at five for the list, all its links together", async () => {
    const cousins = await link(owner, list, "Les cousins");
    await manage(owner, "PATCH", `/lists/${list}`, { visibility: "public" });
    const open = (address: string) =>
      manage(owner, "PUT", `/lists/${list}/address`, { address, replaces: null });
    expect((await open("anniv-public")).status).toBe(200);
    expect((await open("anniv-pour-tous")).body.openAddresses).toHaveLength(2);
    expect((await put(cousins.id, "anniv-cousins", null)).status).toBe(200);
    // The last room, asked twice at once: one gets it
    const last = await Promise.all([put(mamie.id, "anniv-cinq", null), put(cousins.id, "anniv-six", null)]);
    expect(last.map((one) => one.status).sort()).toEqual([200, 409]);
    expect(await put(cousins.id, "anniv-sept", null)).toEqual({
      status: 409,
      body: { error: "too_many_addresses", max: 5 },
    });
    expect((await open("anniv-huit")).status).toBe(409);
    // Changing one, or moving one to another link of the list, still works
    expect((await put(mamie.id, "anniv-change", "anniv-deux")).status).toBe(200);
    expect((await put(cousins.id, "anniv-change", null)).status).toBe(200);
    // Another list has its own five
    const other = await link(owner, listId, "Voisine");
    expect((await put(other.id, "pour-la-voisine", null)).status).toBe(200);
  });

  it("shows a public list once in the home page's search, by its first address", async () => {
    const found = (await send({ method: "GET", url: "/public/home?q=anniversaire" })).body.lists;
    expect(found).toHaveLength(1);
    expect(["/anniv-public", "/anniv-pour-tous"]).toContain(found[0].path);
  });

  it("gives up those past five when the list turns public again", async () => {
    await manage(owner, "PATCH", `/lists/${list}`, { visibility: "private" });
    const tonton = await link(owner, list, "Tonton");
    expect((await put(tonton.id, "anniv-tonton", null)).status).toBe(200);
    const again = await manage(owner, "PATCH", `/lists/${list}`, { visibility: "public" });
    expect(again.body.openAddresses).toHaveLength(1);
    const links = (await manage(owner, "GET", "/share-links")).body.filter(
      (row: { listId: string }) => row.listId === list,
    );
    const total = links.reduce((sum: number, row: { addresses: unknown[] }) => sum + row.addresses.length, 1);
    expect(total).toBe(5);
  });
});

describe("the owner's details", () => {
  it("give the guests' host, for the address field", async () => {
    expect((await manage(owner, "GET", "/me")).body.publicOrigin).toBe("https://wishalia.test");
  });
});
