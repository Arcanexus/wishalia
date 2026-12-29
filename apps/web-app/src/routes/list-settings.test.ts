import { afterEach, describe, expect, it, vi } from "vitest";

import { fakeApi, fakeEvent, json, outcome } from "../test/event.ts";
import { load as listPage } from "./(app)/listes/[id]/+page.server.ts";
import { actions, load } from "./(app)/listes/[id]/reglages/+page.server.ts";

/**
 * A list's settings (docs/management-app.md, « List settings »): its name and its sharing at the top, the addresses of its
 * open link and of its share links set there, and a share link cut from its danger zone.
 */

const LIST = "4f1f3f2e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const LINK = "6a1f3f2e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";

afterEach(() => vi.unstubAllGlobals());

const run = (handler: unknown, event: unknown) =>
  outcome(() => (handler as (event: unknown) => unknown)(event));

describe("the page of a list's settings", () => {
  const links = [
    { id: "l1", scope: "list", listId: LIST, audience: "Mamie", active: true },
    // Never another list's, nor a revoked one
    { id: "l2", scope: "list", listId: LIST, audience: "Paul", active: false },
    { id: "l3", scope: "list", listId: "other", audience: "Léa", active: true },
    { id: "l4", scope: "event", listId: null, eventId: "e1", audience: "Tous", active: true },
  ];
  const event = { id: "e1", name: "Noël", kind: "christmas", date: "2026-12-25" };
  const settingsApi = () =>
    fakeApi({
      "GET /manage/lists": () => json([{ id: LIST, name: "Noël", theme: "christmas" }]),
      "GET /manage/events": () =>
        json([
          { ...event, role: "organizer", over: false, left: false },
          { ...event, id: "past", over: true, left: false },
          { ...event, id: "gone", over: false, left: true },
        ]),
      "GET /manage/share-links": () => json(links),
    });

  it("gives the list, the events it may be for and its active links, in its theme", async () => {
    settingsApi();
    const { event: page } = fakeEvent({ params: { id: LIST } });
    expect((await run(load, page)).value).toEqual({
      list: { id: LIST, name: "Noël", theme: "christmas" },
      eventChoices: [event],
      shareLinks: [links[0]],
    });
    expect(page.locals.listTheme).toBe("christmas");
  });

  it("answers a missing list like someone else's", async () => {
    settingsApi();
    expect((await run(load, fakeEvent({ params: { id: LINK } }).event)).thrown).toMatchObject({
      status: 404,
    });
  });

  it("is where a link kept to the former settings leads", async () => {
    const { event: page } = fakeEvent({
      url: `https://app.test/listes/${LIST}?reglages`,
      params: { id: LIST },
    });
    expect((await run(listPage, page)).thrown).toMatchObject({
      status: 303,
      location: `/listes/${LIST}/reglages`,
    });
  });
});

describe("the addresses set from a list's settings", () => {
  it("goes to the list's open link without an id, to the share link named otherwise", async () => {
    const api = fakeApi({
      [`PUT /manage/lists/${LIST}/address`]: () => json({ id: LIST, openAddress: "noel-de-lea" }),
      [`PUT /manage/share-links/${LINK}/address`]: () => json({ id: LINK, address: "pour-mamie" }),
    });
    const own = fakeEvent({ params: { id: LIST }, form: { address: "Noël de Léa" } }).event;
    expect((await run(actions.address, own)).value).toEqual({ address: { id: LIST, saved: "noel-de-lea" } });
    const link = fakeEvent({ params: { id: LIST }, form: { id: LINK, address: "Pour Mamie" } }).event;
    expect((await run(actions.address, link)).value).toEqual({ address: { id: LINK, saved: "pour-mamie" } });
    expect(api.calls.map((call) => call.path)).toEqual([
      `/manage/lists/${LIST}/address`,
      `/manage/share-links/${LINK}/address`,
    ]);
  });

  it("says which link a refusal is about", async () => {
    fakeApi({});
    const short = fakeEvent({ params: { id: LIST }, form: { id: LINK, address: "Léa" } }).event;
    expect((await run(actions.address, short)).value).toMatchObject({
      status: 400,
      data: { address: { id: LINK, error: "too_short", typed: "Léa" } },
    });
  });

  it("removes the address of the open link or of a share link", async () => {
    const api = fakeApi({
      [`DELETE /manage/lists/${LIST}/address`]: () => json({ id: LIST, openAddress: null }),
      [`DELETE /manage/share-links/${LINK}/address`]: () => json({ id: LINK, address: null }),
    });
    expect(
      (
        await run(
          actions.removeAddress,
          fakeEvent({ params: { id: LIST }, form: { address: "noel-de-lea" } }).event,
        )
      ).value,
    ).toEqual({ address: { id: LIST, removed: true } });
    expect(
      (
        await run(
          actions.removeAddress,
          fakeEvent({ params: { id: LIST }, form: { id: LINK, address: "pour-mamie" } }).event,
        )
      ).value,
    ).toEqual({ address: { id: LINK, removed: true } });
    expect(api.calls.map((call) => call.method + call.query)).toEqual([
      "DELETE?address=noel-de-lea",
      "DELETE?address=pour-mamie",
    ]);
    // A made-up id never reaches the API
    expect(
      (
        await run(
          actions.removeAddress,
          fakeEvent({ params: { id: LIST }, form: { id: "../x", address: "noel-de-lea" } }).event,
        )
      ).value,
    ).toMatchObject({ status: 400, data: { address: { error: "not_found" } } });
    expect(api.calls).toHaveLength(2);
  });
});

describe("the danger zone of a list's settings", () => {
  it("cuts a share link for good, and passes a refusal on", async () => {
    fakeApi({
      [`POST /manage/share-links/${LINK}/revoke`]: () => json({ id: LINK, audience: "Mamie", active: false }),
    });
    const event = fakeEvent({ params: { id: LIST }, form: { id: LINK } }).event;
    expect((await run(actions.revoke, event)).value).toEqual({ revoke: { audience: "Mamie" } });

    fakeApi({ [`POST /manage/share-links/${LINK}/revoke`]: () => json({ error: "not_found" }, 404) });
    const gone = fakeEvent({ params: { id: LIST }, form: { id: LINK } }).event;
    expect((await run(actions.revoke, gone)).value).toMatchObject({
      status: 404,
      data: { revoke: { error: "not_found" } },
    });
    const bad = fakeEvent({ params: { id: LIST }, form: { id: "nope" } }).event;
    expect((await run(actions.revoke, bad)).value).toMatchObject({
      status: 400,
      data: { revoke: { error: "invalid_request" } },
    });
  });
});
