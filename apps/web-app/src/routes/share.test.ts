import { afterEach, describe, expect, it, vi } from "vitest";

import { fakeApi, fakeEvent, json, outcome } from "../test/event.ts";
import { removeAddress, saveAddress } from "#lib/server/addresses.ts";

import { actions, load } from "./(app)/partage/+page.server.ts";

const LIST = "4f1f3f2e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const EVENT = "7a1f3f2e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const LINK = "6a1f3f2e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";

afterEach(() => vi.unstubAllGlobals());

const run = (handler: unknown, event: unknown) =>
  outcome(() => (handler as (event: unknown) => unknown)(event));

describe("the share page", () => {
  it("lists the links and what can be shared, with the list or event it comes from chosen", async () => {
    fakeApi({
      "GET /manage/share-links": () =>
        json([
          { id: LINK, scope: "list", listId: LIST, active: true, addresses: [{}, {}] },
          { id: "gone", scope: "list", listId: LIST, active: false, addresses: [] },
        ]),
      "GET /manage/lists": () =>
        json([
          { id: LIST, name: "Mes envies", openAddresses: [{}] },
          { id: "past", name: "Noël dernier", frozen: true, openAddresses: [] },
        ]),
      "GET /manage/events": () =>
        json([
          { id: EVENT, name: "Noël", over: false, role: "organizer", openAddresses: [{}] },
          { id: "old", name: "Pâques", over: true, role: "member", openAddresses: [{}] },
        ]),
    });
    const targets = [
      { value: `list:${LIST}`, label: "Liste « Mes envies »" },
      { value: `event:${EVENT}`, label: "Événement « Noël »" },
    ];
    expect(
      (await run(load, fakeEvent({ url: `https://app.test/partage?liste=${LIST}` }).event)).value,
    ).toEqual({
      links: [expect.objectContaining({ id: LINK }), expect.objectContaining({ id: "gone" })],
      // All the links of a list or event together: it has 5 addresses at most (docs/addresses.md)
      usedAddresses: { [`list:${LIST}`]: 3, "list:past": 0, [`event:${EVENT}`]: 1, "event:old": 0 },
      // A frozen list takes no new link, but the ones it has keep their name (docs/frozen-lists.md)
      targets,
      labels: {
        ...Object.fromEntries(targets.map(({ value, label }) => [value, label])),
        "list:past": "Liste « Noël dernier »",
        // Nor an event over
        "event:old": "Événement « Pâques »",
      },
      preset: `list:${LIST}`,
      // The easy-to-type address each one suggests: its name and the owner's first name
      suggestions: {
        [`list:${LIST}`]: "mes-envies-lea",
        "list:past": "noel-dernier-lea",
        [`event:${EVENT}`]: "noel-lea",
        "event:old": "paques-lea",
      },
      publicOrigin: "https://wishalia.test",
    });
    const fromEvent = await run(
      load,
      fakeEvent({ url: `https://app.test/partage?evenement=${EVENT}` }).event,
    );
    expect(fromEvent.value).toMatchObject({ preset: `event:${EVENT}` });
    expect((await run(load, fakeEvent({ url: "https://app.test/partage" }).event)).value).toMatchObject({
      preset: null,
    });
  });

  it("makes a link, gives its address once, and marks this device", async () => {
    const api = fakeApi({
      "POST /manage/share-links": (body) =>
        json({ id: LINK, ...(body as object), token: "t", url: "https://wishalia.test/s/t" }, 201, {
          "set-cookie": "__Secure-wishalia.owner_device=m; Path=/; HttpOnly; Secure",
        }),
    });
    const { event, setCookies } = fakeEvent({
      form: { target: `event:${EVENT}`, audience: " Mamie ", expires: "2027-01-31" },
    });
    expect((await run(actions.create, event)).value).toEqual({
      created: {
        id: LINK,
        audience: "Mamie",
        url: "https://wishalia.test/s/t",
        readable: null,
        addressError: null,
        // The QR code of the address, drawn on the server (#lib/server/qr.ts)
        qr: { size: 29, path: expect.stringMatching(/^M2 2h1v1h-1z/) },
      },
    });
    expect(api.calls[0]?.body).toEqual({
      scope: "event",
      eventId: EVENT,
      audience: "Mamie",
      expiresAt: "2027-01-31T23:59:59Z",
    });
    expect(setCookies[0]).toMatchObject({
      name: "__Secure-wishalia.owner_device",
      options: { secure: true },
    });

    await run(
      actions.create,
      fakeEvent({ form: { target: `list:${LIST}`, audience: "Les cousins", expires: "" } }).event,
    );
    expect(api.calls[1]?.body).toEqual({
      scope: "list",
      listId: LIST,
      audience: "Les cousins",
      expiresAt: null,
    });
  });

  it("explains what is wrong, without calling the API", async () => {
    const api = fakeApi({});
    for (const [form, error] of [
      [{ target: "list:nope", audience: "Mamie" }, "invalid_target"],
      [{ target: `share:${LIST}`, audience: "Mamie" }, "invalid_target"],
      [{ target: `list:${LIST}`, audience: " " }, "invalid_audience"],
      [{ target: `list:${LIST}`, audience: "Mamie", expires: "31/01/2027" }, "invalid_expires"],
    ] as const) {
      expect((await run(actions.create, fakeEvent({ form }).event)).value).toMatchObject({
        status: 400,
        data: { create: { error } },
      });
    }
    expect(api.calls).toHaveLength(0);
  });

  it("passes the API's refusals on: a past date, a list gone, a session gone", async () => {
    let answer = () => json({ error: "invalid_request" }, 400);
    fakeApi({ "POST /manage/share-links": () => answer() });
    const send = (expires: string) =>
      run(actions.create, fakeEvent({ form: { target: `list:${LIST}`, audience: "Mamie", expires } }).event);
    expect((await send("2020-01-01")).value).toMatchObject({
      status: 400,
      data: { create: { error: "invalid_expires" } },
    });
    answer = () => json({ error: "not_found" }, 404);
    expect((await send("")).value).toMatchObject({ status: 404, data: { create: { error: "not_found" } } });
    answer = () => new Response("oops", { status: 502 });
    expect((await send("")).value).toMatchObject({ status: 502, data: { create: { error: "unknown" } } });
    answer = () => json({ error: "unauthenticated" }, 401);
    expect((await send("")).thrown).toMatchObject({ status: 303, location: "/connexion?retour=%2Fpartage" });
  });

  it("gives a new link for a lost one, once, with its readable address, and marks this device", async () => {
    const renewed = {
      id: LINK,
      audience: "Mamie",
      address: "pour-mamie",
      addressUrl: "https://wishalia.test/pour-mamie",
      url: "https://wishalia.test/s/new",
    };
    fakeApi({
      [`POST /manage/share-links/${LINK}/renew`]: () =>
        json(renewed, 200, { "set-cookie": "__Secure-wishalia.owner_device=m; Path=/; HttpOnly; Secure" }),
    });
    const { event, setCookies } = fakeEvent({ form: { id: LINK } });
    expect((await run(actions.renew, event)).value).toMatchObject({
      created: {
        id: LINK,
        audience: "Mamie",
        url: "https://wishalia.test/s/new",
        readable: { address: "pour-mamie", url: "https://wishalia.test/pour-mamie" },
        qr: { path: expect.any(String) },
      },
    });
    expect(setCookies).toHaveLength(1);
  });

  it("says why a lost link gets no new one", async () => {
    const renew = async (id = LINK) => await run(actions.renew, fakeEvent({ form: { id } }).event);
    fakeApi({ [`POST /manage/share-links/${LINK}/renew`]: () => json({ error: "event_over" }, 409) });
    expect((await renew()).value).toMatchObject({ status: 409, data: { renew: { error: "event_over" } } });
    expect((await renew("nope")).value).toMatchObject({ status: 400 });
    fakeApi({ [`POST /manage/share-links/${LINK}/renew`]: () => json({ error: "unauthenticated" }, 401) });
    expect((await renew()).thrown).toMatchObject({ status: 303, location: "/connexion?retour=%2Fpartage" });
  });

  it("revokes a link for good", async () => {
    const api = fakeApi({
      [`POST /manage/share-links/${LINK}/revoke`]: () => json({ id: LINK, audience: "Mamie", active: false }),
    });
    expect((await run(actions.revoke, fakeEvent({ form: { id: LINK } }).event)).value).toEqual({
      revoke: { audience: "Mamie" },
    });
    expect((await run(actions.revoke, fakeEvent({ form: { id: "x" } }).event)).value).toMatchObject({
      status: 400,
    });
    expect(api.calls).toHaveLength(1);
    expect((await run(actions.revoke, fakeEvent({ form: { id: EVENT } }).event)).value).toMatchObject({
      status: 404,
      data: { revoke: { error: "not_found" } },
    });
  });
});

describe("easy-to-type addresses (docs/addresses.md)", () => {
  it("gives the new link the address asked for, and its QR code", async () => {
    const api = fakeApi({
      "POST /manage/share-links": () =>
        json({ id: LINK, audience: "Mamie", token: "t", url: "https://wishalia.test/s/t" }, 201),
      [`PUT /manage/share-links/${LINK}/address`]: () => json({ id: LINK, address: "noel-lea" }),
    });
    const { event } = fakeEvent({
      form: { target: `list:${LIST}`, audience: "Mamie", expires: "", address: "Noël Léa" },
    });
    const { value } = await run(actions.create, event);
    expect(value).toMatchObject({
      created: {
        url: "https://wishalia.test/s/t",
        readable: { address: "noel-lea", url: "https://wishalia.test/noel-lea" },
        addressError: null,
      },
    });
    expect(api.calls[1]?.body).toEqual({ address: "Noël Léa", replaces: null });
  });

  it("keeps the new link when its address is taken, and says why", async () => {
    fakeApi({
      "POST /manage/share-links": () =>
        json({ id: LINK, audience: "Mamie", token: "t", url: "https://wishalia.test/s/t" }, 201),
      [`PUT /manage/share-links/${LINK}/address`]: () =>
        json({ error: "address_taken", address: "noel-lea", suggestions: ["noel-lea-2", "NOPE"] }, 409),
    });
    const { event } = fakeEvent({
      form: { target: `list:${LIST}`, audience: "Mamie", expires: "", address: "noel-lea" },
    });
    expect((await run(actions.create, event)).value).toMatchObject({
      created: {
        readable: null,
        addressError: { error: "address_taken", typed: "noel-lea", suggestions: ["noel-lea-2"] },
      },
    });
  });

  it("changes a link's address, checked here before the API", async () => {
    const api = fakeApi({
      [`PUT /manage/share-links/${LINK}/address`]: () => json({ id: LINK, address: "pour-mamie" }),
    });
    expect(
      (await run(actions.address, fakeEvent({ form: { id: LINK, address: "Pour Mamie" } }).event)).value,
    ).toEqual({
      address: { id: LINK, saved: "pour-mamie" },
    });
    const short = await run(actions.address, fakeEvent({ form: { id: LINK, address: "Léa" } }).event);
    expect(short.value).toMatchObject({
      status: 400,
      data: { address: { id: LINK, error: "too_short", typed: "Léa", suggestions: [] } },
    });
    expect(
      (await run(actions.address, fakeEvent({ form: { id: "nope", address: "pour-mamie" } }).event)).value,
    ).toMatchObject({ status: 400, data: { address: { error: "not_found" } } });
    expect(api.calls).toHaveLength(1);
  });

  it("changes the address named, and tells which one failed", async () => {
    const api = fakeApi({
      [`PUT /manage/share-links/${LINK}/address`]: () => json({ error: "too_many_addresses", max: 5 }, 409),
    });
    const form = { id: LINK, address: "Pour Mamie", replaces: "mamie" };
    expect((await run(actions.address, fakeEvent({ form }).event)).value).toMatchObject({
      status: 409,
      data: { address: { id: LINK, error: "too_many_addresses", replaces: "mamie" } },
    });
    expect(api.calls[0]?.body).toEqual({ address: "Pour Mamie", replaces: "mamie" });
    // Without the address to remove, nothing is sent
    expect((await run(actions.removeAddress, fakeEvent({ form: { id: LINK } }).event)).value).toMatchObject({
      status: 400,
    });
    expect(api.calls).toHaveLength(1);
  });

  it("says why the API refused, and removes an address", async () => {
    fakeApi({
      [`PUT /manage/share-links/${LINK}/address`]: () =>
        json({ error: "address_invalid", reason: "reserved", address: "aide" }, 400),
      [`DELETE /manage/share-links/${LINK}/address`]: () => json({ id: LINK, address: null }),
    });
    expect(
      (await run(actions.address, fakeEvent({ form: { id: LINK, address: "salut-toi" } }).event)).value,
    ).toMatchObject({ status: 400, data: { address: { error: "reserved" } } });
    expect(
      (await run(actions.removeAddress, fakeEvent({ form: { id: LINK, address: "pour-mamie" } }).event))
        .value,
    ).toEqual({
      address: { id: LINK, removed: true },
    });
  });

  it("tells a refused removal, and sends a lost session to sign in", async () => {
    fakeApi({
      [`DELETE /manage/share-links/${LINK}/address`]: () => json({ error: "not_found" }, 404),
      [`PUT /manage/share-links/${LINK}/address`]: () => json({ error: "unauthenticated" }, 401),
    });
    expect(
      (await run(actions.removeAddress, fakeEvent({ form: { id: LINK, address: "pour-mamie" } }).event))
        .value,
    ).toMatchObject({
      status: 404,
      data: { address: { error: "not_found" } },
    });
    expect((await run(actions.removeAddress, fakeEvent({ form: { id: "x" } }).event)).value).toMatchObject({
      status: 400,
    });
    expect(
      (
        await run(
          actions.address,
          fakeEvent({ url: "https://app.test/partage", form: { id: LINK, address: "pour-mamie" } }).event,
        )
      ).thrown,
    ).toMatchObject({ status: 303, location: "/connexion?retour=%2Fpartage" });
  });

  it("gives a public list's open link its address", async () => {
    fakeApi({
      [`PUT /manage/lists/${LIST}/address`]: () => json({ id: LIST, openAddress: "livres-lea" }),
      [`DELETE /manage/lists/${LIST}/address`]: () => json({ id: LIST, openAddress: null }),
    });
    const { event } = fakeEvent({ form: { address: "Livres Léa" } });
    expect((await run(() => saveAddress(event as never, "lists", LIST), null)).value).toEqual({
      address: { id: LIST, saved: "livres-lea" },
    });
    const removal = fakeEvent({ form: { address: "livres-lea" } }).event;
    expect((await run(() => removeAddress(removal as never, "lists", LIST), null)).value).toEqual({
      address: { id: LIST, removed: true },
    });
  });
});
