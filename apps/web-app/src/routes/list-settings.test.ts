import { afterEach, describe, expect, it, vi } from "vitest";

import { fakeApi, fakeEvent, json, outcome } from "../test/event.ts";
import { actions } from "./(app)/listes/[id]/+page.server.ts";

/**
 * A list's settings (docs/management-app.md, « List settings »): its name and its sharing at the top, the addresses of its
 * open link and of its share links set there, and a share link cut from its danger zone.
 */

const LIST = "4f1f3f2e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const LINK = "6a1f3f2e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";

afterEach(() => vi.unstubAllGlobals());

const run = (handler: unknown, event: unknown) =>
  outcome(() => (handler as (event: unknown) => unknown)(event));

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
      (await run(actions.removeAddress, fakeEvent({ params: { id: LIST }, form: {} }).event)).value,
    ).toEqual({ address: { id: LIST, removed: true } });
    expect(
      (await run(actions.removeAddress, fakeEvent({ params: { id: LIST }, form: { id: LINK } }).event)).value,
    ).toEqual({ address: { id: LINK, removed: true } });
    expect(api.calls.map((call) => call.method)).toEqual(["DELETE", "DELETE"]);
    // A made-up id never reaches the API
    expect(
      (await run(actions.removeAddress, fakeEvent({ params: { id: LIST }, form: { id: "../x" } }).event))
        .value,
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
