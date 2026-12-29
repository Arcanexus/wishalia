import { afterEach, describe, expect, it, vi } from "vitest";

import { fakeApi, fakeEvent, json, outcome } from "../test/event.ts";
import {
  actions as publicJoinActions,
  load as publicJoinPage,
} from "./(app)/evenements/[id]/rejoindre/+page.server.ts";
import { actions as eventActions, load as eventPage } from "./(app)/evenements/[id]/+page.server.ts";
import {
  actions as joinActions,
  load as joinPage,
} from "./(app)/evenements/rejoindre/[token]/+page.server.ts";
import { actions as listActions } from "./(app)/listes/[id]/reglages/+page.server.ts";

// Events of lists, and events shared by several people (docs/events.md)
const EVENT = "7a1f3f2e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const LIST = "4f1f3f2e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const TOKEN = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-ab";

afterEach(() => vi.unstubAllGlobals());

const run = (handler: unknown, event: unknown) =>
  outcome(() => (handler as (event: unknown) => unknown)(event));
const noContent = () => new Response(null, { status: 204 });

describe("an event's lists and invitation", () => {
  const at = (form: Record<string, string> = {}) =>
    fakeEvent({ url: "https://app.test/evenements/x", params: { id: EVENT }, form }).event;

  it("attaches and detaches a list of the person", async () => {
    const api = fakeApi({ [`PATCH /manage/lists/${LIST}`]: () => json({ id: LIST }) });
    expect((await run(eventActions.attachList, at({ listId: LIST }))).value).toEqual({
      lists: { attached: LIST },
    });
    expect((await run(eventActions.detachList, at({ listId: LIST }))).value).toEqual({
      lists: { detached: LIST },
    });
    expect(api.calls.map((call) => call.body)).toEqual([{ eventId: EVENT }, { eventId: null }]);
    for (const action of [eventActions.attachList, eventActions.detachList]) {
      expect((await run(action, at({ listId: "../x" }))).value).toMatchObject({ status: 400 });
    }
  });

  it("passes a refusal on", async () => {
    fakeApi({ [`PATCH /manage/lists/${LIST}`]: () => json({ error: "not_found" }, 404) });
    expect((await run(eventActions.attachList, at({ listId: LIST }))).value).toMatchObject({
      status: 404,
      data: { lists: { error: "not_found" } },
    });
  });

  it("makes an invitation link on the app's own host, and stops it", async () => {
    const api = fakeApi({
      [`POST /manage/events/${EVENT}/invitation`]: () => json({ token: TOKEN }, 201),
      [`DELETE /manage/events/${EVENT}/invitation`]: noContent,
    });
    expect((await run(eventActions.invite, at())).value).toEqual({
      invite: { url: `https://app.test/evenements/rejoindre/${TOKEN}` },
    });
    expect((await run(eventActions.stopInvite, at())).value).toEqual({ invite: { stopped: true } });
    expect(api.calls.map((call) => call.method)).toEqual(["POST", "DELETE"]);
  });

  it("says when only the organiser may invite", async () => {
    fakeApi({ [`POST /manage/events/${EVENT}/invitation`]: () => json({ error: "organizer_only" }, 403) });
    expect((await run(eventActions.invite, at())).value).toMatchObject({
      status: 403,
      data: { invite: { error: "organizer_only" } },
    });
  });
});

describe("a list's event", () => {
  const at = (form: Record<string, string>) => fakeEvent({ params: { id: LIST }, form }).event;

  it("is chosen among the person's events, or taken out", async () => {
    const api = fakeApi({ [`PATCH /manage/lists/${LIST}`]: () => json({ id: LIST }) });
    expect((await run(listActions.listEvent, at({ eventId: EVENT }))).value).toEqual({
      listEvent: { saved: true },
    });
    expect((await run(listActions.listEvent, at({ eventId: "" }))).value).toEqual({
      listEvent: { saved: true },
    });
    expect(api.calls.map((call) => call.body)).toEqual([{ eventId: EVENT }, { eventId: null }]);
    expect((await run(listActions.listEvent, at({ eventId: "nope" }))).value).toMatchObject({ status: 400 });
    expect(
      (await run(listActions.listEvent, fakeEvent({ params: { id: "x" }, form: {} }).event)).value,
    ).toMatchObject({ status: 400 });
  });

  it("can be made from the list, which is then for it", async () => {
    const fields = { name: "Noël 2026", kind: "christmas", date: "2026-12-25", revealDelayDays: "3" };
    const api = fakeApi({ "POST /manage/events": () => json({ id: EVENT }, 201) });
    expect((await run(listActions.newEvent, at(fields))).value).toEqual({ listEvent: { saved: true } });
    expect(api.calls[0]?.body).toEqual({ ...fields, revealDelayDays: 3, listId: LIST });

    // What was typed comes back with the reason
    expect((await run(listActions.newEvent, at({ ...fields, name: "" }))).value).toMatchObject({
      status: 400,
      data: { newEvent: { error: "invalid_name", date: "2026-12-25" } },
    });
    fakeApi({ "POST /manage/events": () => json({ error: "not_found" }, 404) });
    expect((await run(listActions.newEvent, at(fields))).value).toMatchObject({
      status: 404,
      data: { newEvent: { error: "not_found", name: "Noël 2026" } },
    });
    expect(
      (await run(listActions.newEvent, fakeEvent({ params: { id: "x" }, form: fields }).event)).value,
    ).toMatchObject({ status: 400 });
  });
});

describe("joining an event", () => {
  const invitation = {
    id: EVENT,
    name: "Noël en famille",
    kind: "christmas",
    date: "2026-12-25",
    organizer: { displayName: "Alex" },
    joined: false,
  };
  const at = (token = TOKEN, form?: Record<string, string>) =>
    fakeEvent({ params: { token }, ...(form ? { form } : {}) }).event;

  it("says what the invitation is for, with the person's lists, and keeps the token private", async () => {
    const api = fakeApi({
      "POST /manage/events/invitation": () => json(invitation),
      "GET /manage/lists": () =>
        json([
          { id: LIST, name: "Mes envies", event: null },
          { id: "l2", name: "Maison", event: { name: "Anniversaire" } },
        ]),
    });
    const event = at();
    expect((await run(joinPage, event)).value).toEqual({
      invitation,
      lists: [
        { id: LIST, name: "Mes envies", event: null },
        { id: "l2", name: "Maison", event: "Anniversaire" },
      ],
    });
    expect(api.calls[0]?.body).toEqual({ token: TOKEN });
    expect(event.locals.christmas).toBe(true);
    expect(event.headers["referrer-policy"]).toBe("no-referrer");
  });

  it("says a replaced or malformed link no longer works", async () => {
    fakeApi({
      "POST /manage/events/invitation": () => json({ error: "invitation_not_found" }, 404),
      "GET /manage/lists": () => json([]),
    });
    expect((await run(joinPage, at())).value).toEqual({ invitation: null, lists: [] });
    expect((await run(joinPage, at("short"))).value).toEqual({ invitation: null, lists: [] });
  });

  it("joins, brings a list if asked, and opens the event", async () => {
    const api = fakeApi({
      "POST /manage/events/join": () => json({ id: EVENT }),
      [`PATCH /manage/lists/${LIST}`]: () => json({ id: LIST }),
    });
    expect((await run(joinActions.join, at(TOKEN, { listId: LIST }))).thrown).toMatchObject({
      status: 303,
      location: `/evenements/${EVENT}`,
    });
    expect(api.calls.map((call) => [call.method, call.body])).toEqual([
      ["POST", { token: TOKEN }],
      ["PATCH", { eventId: EVENT }],
    ]);
    // Without a list: only joining
    const alone = fakeApi({ "POST /manage/events/join": () => json({ id: EVENT }) });
    await run(joinActions.join, at(TOKEN, { listId: "" }));
    expect(alone.calls).toHaveLength(1);
  });

  it("passes a refusal on", async () => {
    fakeApi({ "POST /manage/events/join": () => json({ error: "invitation_not_found" }, 404) });
    expect((await run(joinActions.join, at(TOKEN, {}))).value).toMatchObject({
      status: 404,
      data: { join: { error: "invitation_not_found" } },
    });
    expect((await run(joinActions.join, at("short", {}))).value).toMatchObject({ status: 404 });
  });
});

describe("a public event, and leaving one", () => {
  const at = (form: Record<string, string> = {}) =>
    fakeEvent({ url: "https://app.test/evenements/x", params: { id: EVENT }, form }).event;

  it("turns public or private, for its organiser", async () => {
    const api = fakeApi({ [`PATCH /manage/events/${EVENT}`]: () => json({ id: EVENT }) });
    expect((await run(eventActions.visibility, at({ visibility: "public" }))).value).toEqual({
      visibility: { saved: "public" },
    });
    expect(api.calls[0]?.body).toEqual({ visibility: "public" });
    expect((await run(eventActions.visibility, at({ visibility: "everyone" }))).value).toMatchObject({
      status: 400,
    });
    fakeApi({ [`PATCH /manage/events/${EVENT}`]: () => json({ error: "organizer_only" }, 403) });
    expect((await run(eventActions.visibility, at({ visibility: "private" }))).value).toMatchObject({
      status: 403,
      data: { visibility: { error: "organizer_only" } },
    });
  });

  it("gives its open link an easy-to-type address, and removes it", async () => {
    const api = fakeApi({
      [`PUT /manage/events/${EVENT}/address`]: () => json({ id: EVENT, openAddress: "fete-des-voisins" }),
      [`DELETE /manage/events/${EVENT}/address`]: () => json({ id: EVENT, openAddress: null }),
    });
    expect((await run(eventActions.address, at({ address: "Fête des voisins" }))).value).toEqual({
      address: { id: EVENT, saved: "fete-des-voisins" },
    });
    expect((await run(eventActions.removeAddress, at({ address: "fete-des-voisins" }))).value).toEqual({
      address: { id: EVENT, removed: true },
    });
    expect(api.calls.map((call) => call.method)).toEqual(["PUT", "DELETE"]);
  });

  it("leaves once confirmed, and comes back to a public one", async () => {
    const api = fakeApi({
      [`POST /manage/events/${EVENT}/leave`]: () => json({ id: EVENT, left: true }),
      [`POST /manage/events/${EVENT}/join`]: () => json({ id: EVENT, left: false }),
    });
    expect((await run(eventActions.leave, at())).value).toMatchObject({ status: 400 });
    expect((await run(eventActions.leave, at({ confirm: "oui" }))).value).toEqual({ leave: { left: true } });
    expect((await run(eventActions.rejoin, at())).value).toEqual({ leave: { rejoined: true } });
    expect(api.calls.map((call) => call.path)).toEqual([
      `/manage/events/${EVENT}/leave`,
      `/manage/events/${EVENT}/join`,
    ]);
    fakeApi({ [`POST /manage/events/${EVENT}/leave`]: () => json({ error: "organizer_cannot_leave" }, 403) });
    expect((await run(eventActions.leave, at({ confirm: "oui" }))).value).toMatchObject({
      status: 403,
      data: { leave: { error: "organizer_cannot_leave" } },
    });
  });

  it("shows only the secret to who left", async () => {
    const left = {
      id: EVENT,
      name: "Noël",
      kind: "christmas",
      date: "2026-12-25",
      left: true,
      secretLifted: false,
    };
    const api = fakeApi({
      "GET /manage/events": () => json([left]),
      "GET /manage/lists": () => json([{ id: LIST, name: "Mes envies" }]),
    });
    expect((await run(eventPage, at())).value).toEqual({
      event: left,
      selected: [],
      choices: [],
      given: null,
      attachable: [],
      listNames: {},
    });
    // Nothing of the event's items is asked: they are no longer theirs to see
    expect(api.calls.map((call) => call.path)).toEqual(["/manage/events", "/manage/lists"]);
  });

  describe("joining it from its open link", () => {
    const preview = {
      id: EVENT,
      name: "Fête des voisins",
      kind: "other",
      date: "2026-12-20",
      visibility: "public",
      organizer: { displayName: "Alex" },
      joined: false,
    };
    const open = (id = EVENT, form?: Record<string, string>) =>
      fakeEvent({ params: { id }, ...(form ? { form } : {}) }).event;

    it("says what it is, with the person's lists", async () => {
      fakeApi({
        [`GET /manage/events/${EVENT}/join`]: () => json(preview),
        "GET /manage/lists": () => json([{ id: LIST, name: "Mes envies", event: null }]),
      });
      expect((await run(publicJoinPage, open())).value).toEqual({
        invitation: preview,
        lists: [{ id: LIST, name: "Mes envies", event: null }],
      });
    });

    it("says a private or missing event cannot be joined so", async () => {
      fakeApi({
        [`GET /manage/events/${EVENT}/join`]: () => json({ error: "not_found" }, 404),
        "GET /manage/lists": () => json([]),
      });
      expect((await run(publicJoinPage, open())).value).toEqual({ invitation: null, lists: [] });
      expect((await run(publicJoinPage, open("nope"))).value).toEqual({ invitation: null, lists: [] });
    });

    it("joins, brings a list if asked, and opens the event", async () => {
      const api = fakeApi({
        [`POST /manage/events/${EVENT}/join`]: () => json({ id: EVENT }),
        [`PATCH /manage/lists/${LIST}`]: () => json({ id: LIST }),
      });
      expect((await run(publicJoinActions.join, open(EVENT, { listId: LIST }))).thrown).toMatchObject({
        status: 303,
        location: `/evenements/${EVENT}`,
      });
      expect(api.calls.map((call) => call.method)).toEqual(["POST", "PATCH"]);
      fakeApi({ [`POST /manage/events/${EVENT}/join`]: () => json({ error: "not_found" }, 404) });
      expect((await run(publicJoinActions.join, open(EVENT, {}))).value).toMatchObject({
        status: 404,
        data: { join: { error: "not_found" } },
      });
      expect((await run(publicJoinActions.join, open("nope", {}))).value).toMatchObject({ status: 404 });
    });
  });
});
