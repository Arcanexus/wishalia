import { afterEach, describe, expect, it, vi } from "vitest";

import { sentTo, settled, transferable } from "#lib/server/transfer.ts";
import type { HistoryEntry, Item } from "#lib/types.ts";

import { fakeApi, fakeEvent, json, outcome } from "../test/event.ts";
import { load as addPage } from "./(app)/ajouter/+page.server.ts";
import { load as listPage } from "./(app)/listes/[id]/+page.server.ts";
import { load as iconPage } from "./(app)/listes/[id]/icone/+page.server.ts";
import { load as imagePage } from "./(app)/listes/[id]/image/[itemId]/+page.server.ts";
import { actions, load } from "./(app)/listes/[id]/transferer/+page.server.ts";

const LIST = "4f1f3f2e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const NEXT = "9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d";
const EVENT = "7a1f3f2e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const id = (n: number) => `0b6f8a4e-6a52-4a6c-9a39-6f4f3c0b9a1${n}`;

afterEach(() => void vi.unstubAllGlobals());

const run = (handler: unknown, event: unknown) =>
  outcome(() => (handler as (event: unknown) => unknown)(event));

const item = (patch: Partial<Item> & { id: string }): Item => ({
  listId: LIST,
  kind: "unique",
  parentId: null,
  repeatable: false,
  title: patch.id,
  url: null,
  notes: null,
  priceCents: 5000,
  targetCents: null,
  quantity: null,
  status: "open",
  position: 0,
  createdAt: "",
  ...patch,
});
const gift = (amountCents: number | null): HistoryEntry[] => [
  {
    id: 1,
    type: amountCents === null ? "reserved" : "contribution_added",
    at: "",
    actorId: null,
    payload: { contributionId: "c", eventId: EVENT, name: "Paul", amountCents },
  },
];
const past = {
  id: LIST,
  name: "Noël",
  icon: null,
  image: null,
  theme: null,
  frozen: true,
  revealMode: "received",
  secretLifted: false,
  event: { id: EVENT },
};
const next = { ...past, id: NEXT, name: "Anniversaire", frozen: false, event: null };
const over = {
  id: EVENT,
  name: "Noël",
  kind: "christmas",
  date: "2026-12-25",
  over: true,
  left: false,
  canReveal: true,
  secretLifted: true,
};

describe("the wishes that can go to another list", () => {
  const wishes = [
    item({ id: "free" }),
    item({ id: "part" }),
    item({ id: "whole" }),
    item({ id: "again", repeatable: true }),
    item({ id: "got", status: "received" }),
    item({ id: "done", kind: "series" }),
    item({ id: "done-1", parentId: "done" }),
    item({ id: "going", kind: "series" }),
    item({ id: "going-1", parentId: "going" }),
    item({ id: "going-2", parentId: "going" }),
    item({ id: "empty", kind: "series" }),
  ];
  const histories = {
    part: gift(2000),
    whole: gift(5000),
    again: gift(null),
    "done-1": gift(null),
    "going-1": gift(null),
  };
  const ids = (found: Item[]) => found.map((one) => one.id);

  it("are all of them but the archived ones, never a volume alone", () => {
    expect(ids(transferable([...wishes, item({ id: "old", status: "archived" })]))).toEqual([
      "free",
      "part",
      "whole",
      "again",
      "got",
      "done",
      "going",
      "empty",
    ]);
  });

  it("say which miss nothing any more, once the secret is lifted", () => {
    expect([...settled(wishes, histories, EVENT)]).toEqual([
      ["whole", "complete"],
      ["got", "received"],
      ["done", "complete"],
    ]);
  });

  it("only say what was received while the secret is kept: nothing else tells them apart", () => {
    expect([...settled(wishes, null, EVENT)]).toEqual([["got", "received"]]);
  });
});

describe("the page to send wishes to another list", () => {
  const open = async (lifted: boolean) => {
    const api = fakeApi({
      "GET /manage/lists": () => json([past, next]),
      [`GET /manage/lists/${LIST}/items`]: () =>
        json([
          item({ id: id(1) }),
          item({ id: id(2), continuedIn: { listName: "Anniversaire" } as never }),
          item({ id: id(3) }),
        ]),
      "GET /manage/events": () =>
        json([
          { ...over, secretLifted: lifted },
          { ...over, id: "e2", name: "Fête", over: false },
        ]),
      "POST /manage/items/histories": () => json({ [id(1)]: gift(null) }),
    });
    const { event } = fakeEvent({
      url: `https://app.test/listes/${LIST}/transferer?envie=${id(2)}`,
      params: { id: LIST },
    });
    return { api, value: (await run(load, event)).value };
  };

  it("offers every wish, what is missing first, the lists that still change and the events to come", async () => {
    const { value } = await open(true);
    expect(value).toMatchObject({
      wishes: [
        { id: id(3), state: null },
        { id: id(1), state: "complete" },
        { id: id(2), state: null, continuedIn: "Anniversaire" },
      ],
      lists: [{ id: NEXT, name: "Anniversaire" }],
      events: [{ id: "e2", name: "Fête" }],
      ticked: id(2),
    });
  });

  it("says nothing of what was given while the secret is kept", async () => {
    const { api, value } = await open(false);
    expect(value).toMatchObject({
      wishes: [
        { id: id(1), state: null },
        { id: id(3), state: null },
        { id: id(2), state: null },
      ],
    });
    expect(api.calls.some((call) => call.path.endsWith("/histories"))).toBe(false);
  });

  it("is not found for a list that is not there", async () => {
    fakeApi({ "GET /manage/lists": () => json([]), "GET /manage/events": () => json([]) });
    const missing = await run(load, fakeEvent({ params: { id: LIST } }).event);
    expect(missing.thrown).toMatchObject({ status: 404 });
    fakeApi({
      "GET /manage/lists": () => json([next]),
      [`GET /manage/lists/${LIST}/items`]: () => json([]),
      "GET /manage/events": () => json([]),
    });
    expect((await run(load, fakeEvent({ params: { id: LIST } }).event)).thrown).toMatchObject({
      status: 404,
    });
  });
});

describe("sending wishes", () => {
  const send = (itemIds: string[], fields: Record<string, string>) => {
    const formData = new FormData();
    for (const itemId of itemIds) formData.append("itemIds", itemId);
    for (const [name, value] of Object.entries(fields)) formData.append(name, value);
    return run(actions.default, fakeEvent({ formData, params: { id: LIST } }).event);
  };
  const ok = () =>
    fakeApi({
      "POST /manage/items/transfer": (body) =>
        json(
          { listId: NEXT, items: (body as { itemIds: string[] }).itemIds.map((one) => ({ id: one })) },
          201,
        ),
    });

  it("goes to a list there is, one or several together, then back to say where", async () => {
    const api = ok();
    expect((await send([id(1), id(2), id(1)], { how: "move", listId: NEXT })).thrown).toMatchObject({
      status: 303,
      location: `/listes/${LIST}?transferees=2&vers=${NEXT}`,
    });
    expect(api.calls.at(-1)?.body).toEqual({ itemIds: [id(1), id(2)], how: "move", listId: NEXT });
    expect((await send([id(1)], { how: "copy", listId: LIST })).thrown).toMatchObject({
      location: `/listes/${LIST}?dupliquees=1&vers=${NEXT}`,
    });
  });

  it("goes to a new list, made with its event", async () => {
    const api = ok();
    await send([id(1)], {
      how: "move",
      listId: "new",
      name: "Mes 40 ans",
      eventId: "new",
      "event.name": "Mes 40 ans",
      "event.kind": "birthday",
      "event.date": "2027-03-01",
    });
    expect(api.calls.at(-1)?.body).toEqual({
      itemIds: [id(1)],
      how: "move",
      newList: {
        name: "Mes 40 ans",
        event: { name: "Mes 40 ans", kind: "birthday", date: "2027-03-01", revealDelayDays: 0 },
      },
    });
  });

  it("is refused before the API when something is missing, keeping what was chosen", async () => {
    const api = ok();
    for (const [ids, fields, error, about] of [
      [[], { how: "move", listId: NEXT }, "no_item", "transfer"],
      [[id(1)], { how: "move" }, "no_list", "transfer"],
      [[id(1)], { how: "move", listId: LIST }, "same_list", "transfer"],
      [[id(1)], { how: "fly", listId: NEXT }, "invalid_request", "transfer"],
      [["x"], { how: "move", listId: NEXT }, "invalid_request", "transfer"],
      [[id(1)], { how: "move", listId: "new" }, "invalid_name", "list"],
      [[id(1)], { how: "move", listId: "new", name: "A", eventId: "new" }, "invalid_name", "event"],
    ] as const) {
      expect((await send([...ids], fields)).value).toMatchObject({
        data: { transfer: { error, about, itemIds: ids } },
      });
    }
    expect(api.calls).toHaveLength(0);
  });

  it("passes the API's refusal on, next to what it is about", async () => {
    fakeApi({ "POST /manage/items/transfer": () => json({ error: "event_over" }, 409) });
    const event = { "event.name": "A", "event.kind": "other", "event.date": "2020-01-01" };
    expect(
      (await send([id(1)], { how: "move", listId: "new", name: "A", eventId: "new", ...event })).value,
    ).toMatchObject({ status: 409, data: { transfer: { error: "event_over", about: "event" } } });
    fakeApi({ "POST /manage/items/transfer": () => json({ error: "not_open" }, 409) });
    expect((await send([id(1)], { how: "move", listId: NEXT })).value).toMatchObject({
      status: 409,
      data: { transfer: { error: "not_open", about: "transfer" } },
    });
  });

  it("is said by the list's page, never from a made-up address", () => {
    const lists = [{ id: NEXT, name: "Anniversaire" }];
    const read = (query: string) => sentTo(new URLSearchParams(query), lists);
    expect(read(`transferees=2&vers=${NEXT}`)).toEqual({
      how: "move",
      count: 2,
      listId: NEXT,
      name: "Anniversaire",
    });
    expect(read(`dupliquees=1&vers=${NEXT}`)).toMatchObject({ how: "copy", count: 1 });
    for (const query of ["", "transferees=2&vers=x", `transferees=x&vers=${NEXT}`, `vers=${NEXT}`]) {
      expect(read(query)).toBeNull();
    }
  });
});

describe("a frozen list", () => {
  it("is no place for a new wish, and keeps its picture and those of its wishes", async () => {
    fakeApi({
      "GET /manage/lists": () => json([past, next]),
      [`GET /manage/items/${id(1)}`]: () => json(item({ id: id(1) })),
      [`GET /manage/items/${id(1)}/images`]: () => json({ imageId: null, crop: null, images: [] }),
    });
    expect((await run(addPage, fakeEvent().event)).value).toMatchObject({ lists: [{ id: NEXT }] });
    const back = { status: 303, location: `/listes/${LIST}` };
    expect((await run(iconPage, fakeEvent({ params: { id: LIST } }).event)).thrown).toMatchObject(back);
    expect(
      (await run(imagePage, fakeEvent({ params: { id: LIST, itemId: id(1) } }).event)).thrown,
    ).toMatchObject(back);
  });

  it("gives its wishes on with what was given: the next list shows it, whatever its own secret", async () => {
    fakeApi({
      "GET /manage/lists": () => json([past, next]),
      [`GET /manage/lists/${NEXT}/items`]: () =>
        json([
          item({ id: id(1), listId: NEXT }),
          item({
            id: id(2),
            listId: NEXT,
            origin: { itemId: id(3), listId: LIST, listName: "Noël", how: "continues" },
          }),
        ]),
      // The API leaves out what is still secret (docs/frozen-lists.md)
      "POST /manage/items/histories": () => json({ [id(2)]: gift(2000) }),
      "GET /manage/events": () => json([over]),
      "GET /manage/share-links": () => json([]),
    });
    const { value } = await run(listPage, fakeEvent({ params: { id: NEXT } }).event);
    expect(value).toMatchObject({ given: null, gifts: { [id(2)]: [{ name: "Paul", amountCents: 2000 }] } });
    expect(Object.keys((value as { gifts: object }).gifts)).toEqual([id(2)]);
  });
});
