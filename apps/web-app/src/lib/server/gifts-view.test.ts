import { describe, expect, it } from "vitest";

import type { HistoryEntry, Item } from "../types.ts";
import { giftsView } from "./gifts-view.ts";

const item = (id: string, fields: Partial<Item> = {}) =>
  ({
    id,
    listId: "list",
    kind: "unique",
    parentId: null,
    repeatable: false,
    title: id,
    url: null,
    notes: null,
    priceCents: null,
    targetCents: null,
    quantity: null,
    status: "open",
    ...fields,
  }) as Item;
const gave = (name: string | null, payload: Record<string, unknown> = {}): HistoryEntry => ({
  id: 1,
  type: "amountCents" in payload ? "contribution_added" : "reserved",
  at: "",
  actorId: null,
  payload: { contributionId: name, eventId: "e", name, ...payload },
});
const view = (items: Item[], histories: Record<string, HistoryEntry[]>) => giftsView(items, histories, "e");
const cards = (items: Item[], histories: Record<string, HistoryEntry[]>) =>
  Object.fromEntries(view(items, histories).items.map((card) => [card.id, card]));

describe("giftsView", () => {
  it("gives the guests' card its state, its amounts and its givers", () => {
    const { lamp, books, pool, copies, free } = cards(
      [
        item("lamp", { priceCents: 5000 }),
        item("books", { priceCents: 3900 }),
        item("pool", { kind: "pool", targetCents: 6000 }),
        item("copies", { kind: "quantity", quantity: 4 }),
        item("free"),
      ],
      {
        lamp: [gave("Mamie")],
        books: [gave("Paul", { amountCents: 2000 })],
        pool: [gave("Paul", { amountCents: 5000, eventId: null }), gave(null, { amountCents: 2000 })],
        copies: [gave("Mamie", { units: 2 })],
      },
    );
    expect(lamp?.funding).toMatchObject({ state: "complete", contributors: [{ name: "Mamie" }] });
    expect(books?.funding).toMatchObject({ state: "in_progress", totalCents: 2000, remainingCents: 1900 });
    expect(pool?.funding).toMatchObject({
      state: "complete",
      overshootCents: 1000,
      byEvent: [
        { eventId: null, amountCents: 5000 },
        { eventId: "e", amountCents: 2000 },
      ],
      contributors: [{ name: "Paul" }, { name: null }],
    });
    expect(copies?.funding).toMatchObject({ state: "in_progress", progress: 0.5, reservedUnits: 2 });
    expect(free?.funding).toMatchObject({ state: "free", contributors: [] });
  });

  it("keeps the gifts of what was received or archived, and leaves out what was archived without one", () => {
    const shown = cards(
      [
        item("received", { status: "received" }),
        item("thanked", { status: "received" }),
        item("archived", { status: "archived" }),
        item("gone", { status: "archived" }),
      ],
      { received: [gave("Paul")], archived: [gave("Léo")] },
    );
    expect(Object.keys(shown).sort()).toEqual(["archived", "received", "thanked"]);
    expect(shown.received).toMatchObject({ status: "open", funding: { state: "complete" } });
    expect(shown.thanked?.status).toBe("received");
  });

  it("judges what can be given again on this event only", () => {
    const { items, gifts } = view([item("again", { repeatable: true })], {
      again: [gave("Paul", { eventId: "last" })],
    });
    expect(gifts).toEqual({});
    expect(items[0]?.funding).toMatchObject({ state: "free", timesGiven: 0 });
  });

  it("keeps a series for its volumes given, and follows what is being read", () => {
    const { items, gifts } = view(
      [
        item("series", { kind: "series", status: "archived" }),
        item("t1", { parentId: "series", status: "archived" }),
        item("t2", { parentId: "series", status: "archived" }),
        item("old", { kind: "series", status: "archived" }),
        item("o1", { parentId: "old" }),
        item("new", { enrichment: "pending" }),
      ],
      { t1: [gave("Paul")] },
    );
    expect(items.map((card) => card.id).sort()).toEqual(["new", "series", "t1"]);
    expect(Object.keys(gifts)).toEqual(["t1"]);
    expect(items.find((card) => card.id === "new")?.stage).toBe("reading");
  });
});
