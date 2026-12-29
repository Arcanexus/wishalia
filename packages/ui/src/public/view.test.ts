import { describe, expect, it } from "vitest";

import type { Funding, PublicItem } from "./types.ts";
import * as view from "./view.ts";

const { canGive, gauge, sortForGuests, unitsLeft } = view;

// The French words: the source language (packages/i18n). English is checked at the end
const formatDay = (date: string) => view.formatDay(date, "fr");
const formatEuros = (cents: number) => view.formatEuros(cents, "fr");
const gaugeLine = (value: view.Gauge) => view.gaugeLine(value, "fr");
const giveError = (code: string) => view.giveError(code, "fr");
const giveLabel = (_entry: PublicItem) => view.giveLabel("fr");
const givers = (value: Funding) => view.givers(value, "fr");
const heading = (value: Parameters<typeof view.heading>[0]) => view.heading(value, "fr");
const initials = (name: string | null) => view.initials(name, "fr");
const joinNames = (names: string[]) => view.joinNames(names, "fr");
const myGiftLine = (gift: Parameters<typeof view.myGiftLine>[0], entry: PublicItem) =>
  view.myGiftLine(gift, entry, "fr");
const poolBar = (entry: PublicItem, events: Parameters<typeof view.poolBar>[1]) =>
  view.poolBar(entry, events, "fr");
const standing = (entry: PublicItem) => view.standing(entry, "fr");
const withdrawError = (code: string) => view.withdrawError(code, "fr");

const funding = (patch: Partial<Funding> = {}): Funding => ({
  state: "free",
  progress: 0,
  contributors: [],
  ...patch,
});

const item = (patch: Partial<PublicItem> = {}): PublicItem => ({
  id: "i",
  kind: "unique",
  repeatable: false,
  title: "Lampe",
  url: null,
  notes: null,
  priceCents: null,
  targetCents: null,
  quantity: null,
  status: "open",
  eventIds: [],
  funding: funding(),
  ...patch,
});

/** Intl writes narrow and no-break spaces: compared as plain spaces. */
const plain = (text: string | null) => text?.replace(/[\u00a0\u202f]/g, " ") ?? null;

describe("sortForGuests", () => {
  it("puts what is still to give first, in the owner's order, then complete, then received", () => {
    const items = [
      item({ id: "received", status: "received" }),
      item({ id: "full", funding: funding({ state: "complete" }) }),
      item({ id: "a" }),
      item({ id: "hidden", funding: null }),
      item({ id: "b", funding: funding({ state: "almost" }) }),
    ];
    expect(sortForGuests(items).map((entry) => entry.id)).toEqual(["a", "hidden", "b", "full", "received"]);
  });
});

describe("words", () => {
  it("writes amounts and days the French way", () => {
    expect(plain(formatEuros(12000))).toBe("120 €");
    expect(plain(formatEuros(4990))).toBe("49,90 €");
    expect(formatDay("2026-12-24")).toBe("jeudi 24 décembre 2026");
  });

  it("joins names", () => {
    expect(joinNames([])).toBe("");
    expect(joinNames(["Paul"])).toBe("Paul");
    expect(joinNames(["Paul", "Jeanne", "Léa"])).toBe("Paul, Jeanne et Léa");
  });

  it("names the givers once each, and counts the anonymous ones", () => {
    const contributors = [
      { name: "Paul", mine: false },
      { name: "Paul", mine: false },
      { name: null, mine: false },
    ];
    expect(givers(funding({ contributors }))).toBe("Paul et une personne discrète");
    expect(
      givers(
        funding({
          contributors: [
            { name: null, mine: false },
            { name: null, mine: false },
          ],
        }),
      ),
    ).toBe("2 personnes discrètes");
  });

  it("titles the page after the event, else the list", () => {
    const event = { id: "e", name: "Noël", kind: "christmas" as const, date: "2026-12-24", open: true };
    expect(heading({ list: null, event })).toBe("Noël");
    expect(heading({ list: { name: "Mes envies" }, event: null })).toBe("Mes envies");
    expect(heading({ list: null, event: null })).toBe("Liste de souhaits");
  });
});

describe("availability", () => {
  it("tells the badge where an item stands, and nothing when the funding is hidden", () => {
    expect(view.availability(item())).toBe("free");
    expect(view.availability(item({ funding: funding({ state: "in_progress" }) }))).toBe("progress");
    expect(view.availability(item({ funding: funding({ state: "almost" }) }))).toBe("progress");
    expect(view.availability(item({ funding: funding({ state: "complete" }) }))).toBe("done");
    expect(view.availability(item({ status: "received", funding: null }))).toBe("received");
    expect(view.availability(item({ funding: null }))).toBeNull();
  });
});

describe("standing", () => {
  const paul = [{ name: "Paul", mine: false }];

  it("says nothing without funding, and thanks for a received item", () => {
    expect(standing(item({ funding: null }))).toBeNull();
    expect(standing(item({ status: "received", funding: null }))).toBe("Déjà reçu : merci !");
  });

  it("says nothing of a free item, which its badge shows, and tells who reserved it", () => {
    expect(standing(item())).toBeNull();
    expect(standing(item({ funding: funding({ state: "complete", contributors: paul }) }))).toBe(
      "Réservé par Paul.",
    );
    expect(standing(item({ funding: funding({ state: "complete" }) }))).toBe("Déjà réservé.");
  });

  it("counts the times a repeatable item was given", () => {
    expect(standing(item({ repeatable: true }))).toBeNull();
    expect(standing(item({ repeatable: true, funding: funding({ timesGiven: 1 }) }))).toContain("une fois");
    expect(standing(item({ repeatable: true, funding: funding({ timesGiven: 3 }) }))).toContain("3 fois");
  });

  it("counts the copies of a quantity item", () => {
    const copies = (reservedUnits: number, quantity = 5, contributors = paul) =>
      standing(item({ kind: "quantity", quantity, funding: funding({ reservedUnits, contributors }) }));
    expect(copies(0, 5, [])).toBeNull();
    expect(copies(0, 1, [])).toBeNull();
    expect(copies(1)).toBe("1 sur 5 déjà réservé, par Paul.");
    expect(copies(2, 5, [])).toBe("2 sur 5 déjà réservés.");
    expect(copies(5)).toBe("Tout est réservé, par Paul.");
    expect(copies(5, 5, [])).toBe("Tout est réservé.");
  });

  it("tells where a pool stands", () => {
    const pool = (patch: Partial<Funding>, targetCents: number | null = 12000) =>
      plain(standing(item({ kind: "pool", targetCents, funding: funding(patch) })));
    expect(pool({ totalCents: 0 })).toBe("Cagnotte de 120 €, à lancer.");
    expect(pool({ totalCents: 0 }, null)).toBe("Cagnotte à lancer.");
    expect(pool({ totalCents: 4500, remainingCents: 7500, contributors: paul })).toBe(
      "45 € réunis sur 120 € : il manque 75 €, avec Paul.",
    );
    expect(pool({ totalCents: 13000, remainingCents: 0, overshootCents: 1000 })).toBe(
      "130 € réunis sur 120 € : objectif atteint, 10 € en excédent.",
    );
    expect(pool({ totalCents: 2000 }, null)).toBe("20 € réunis.");
  });
});

describe("giving helpers", () => {
  const event = { id: "e", name: "Noël", kind: "christmas" as const, date: "2026-12-24", open: true };

  it("counts the copies left", () => {
    expect(unitsLeft(item({ kind: "pool" }))).toBe(0);
    expect(unitsLeft(item())).toBe(1);
    expect(unitsLeft(item({ funding: funding({ reservedUnits: 1 }) }))).toBe(0);
    expect(unitsLeft(item({ kind: "quantity", quantity: 4, funding: funding({ reservedUnits: 1 }) }))).toBe(
      3,
    );
    expect(unitsLeft(item({ repeatable: true, funding: funding({ reservedUnits: 3 }) }))).toBe(1);
  });

  it("offers to give only what a guest can still give", () => {
    const guest = { viewer: "guest", event: null };
    expect(canGive(item(), guest)).toBe(true);
    expect(canGive(item({ kind: "pool", funding: funding({ state: "complete" }) }), guest)).toBe(true);
    expect(canGive(item(), { viewer: "owner", event: null })).toBe(false);
    expect(canGive(item({ status: "received" }), guest)).toBe(false);
    expect(canGive(item({ funding: funding({ reservedUnits: 1 }) }), guest)).toBe(false);
    expect(canGive(item(), { viewer: "guest", event: { ...event, open: false } })).toBe(false);
    // The viewer's own item on an event shared with others (docs/events.md)
    expect(canGive(item({ own: true }), guest)).toBe(false);
    // Its list is frozen: the event is over (docs/frozen-lists.md)
    expect(canGive(item({ closed: true }), guest)).toBe(false);
  });

  it("names the button after the item", () => {
    // The same button on every item, with or without a price, whatever its kind
    expect(giveLabel(item({ kind: "pool" }))).toBe("Acheter / Participer");
    expect(giveLabel(item())).toBe("Acheter / Participer");
    expect(giveLabel(item({ priceCents: 2000 }))).toBe("Acheter / Participer");
    expect(giveLabel(item({ repeatable: true }))).toBe("Acheter / Participer");
    expect(giveLabel(item({ kind: "quantity", quantity: 3 }))).toBe("Acheter / Participer");
  });

  it("says what went wrong in plain words", () => {
    expect(giveError("already_reserved")).toContain("vient de le réserver");
    expect(giveError("weird")).toContain("Réessayez");
    expect(withdrawError("event_closed")).toContain("passée");
    expect(withdrawError("weird")).toContain("Réessayez");
  });

  it("tells the person what they gave", () => {
    const gift = { id: "g", itemId: "i", eventId: null, amountCents: null, units: null };
    expect(plain(myGiftLine({ ...gift, amountCents: 2000 }, item({ kind: "pool" })))).toBe(
      "Vous participez pour 20 €.",
    );
    expect(myGiftLine({ ...gift, units: 1 }, item({ kind: "quantity" }))).toBe("Vous en réservez un.");
    expect(myGiftLine({ ...gift, units: 2 }, item({ kind: "quantity" }))).toBe("Vous en réservez 2.");
    expect(myGiftLine({ ...gift, units: 1 }, item())).toBe("Vous l'avez réservé.");
  });
});

describe("a gift shared by amounts", () => {
  const priced = (patch: Partial<Funding> = {}) =>
    item({ priceCents: 20000, funding: funding({ totalCents: 0, remainingCents: 20000, ...patch }) });
  const paul = [{ name: "Paul", mine: false }];

  it("is any unique gift given once, with or without a price", () => {
    expect(view.takesShares(priced())).toBe(true);
    expect(view.takesShares(item())).toBe(true);
    expect(view.priceOf(item())).toBeNull();
    expect(view.priceOf(item({ priceCents: 0 }))).toBeNull();
    expect(view.priceOf(priced())).toBe(20000);
    expect(view.takesShares(item({ priceCents: 20000, repeatable: true }))).toBe(false);
    expect(view.takesShares(item({ kind: "pool", priceCents: 20000 }))).toBe(false);
    expect(view.sharing(priced())).toBe(false);
    expect(view.sharing(priced({ totalCents: 5000 }))).toBe(true);
  });

  it("offers to give it whole or to chip in, then only to chip in", () => {
    expect(standing(priced())).toBeNull();
    expect(giveLabel(priced())).toBe("Acheter / Participer");
    const started = priced({
      state: "in_progress",
      totalCents: 5000,
      remainingCents: 15000,
      contributors: paul,
    });
    expect(plain(standing(started))).toBe("50 € réunis sur 200 € : il manque 150 €, avec Paul.");
    expect(giveLabel(started)).toBe("Acheter / Participer");
    expect(canGive(started, { viewer: "guest", event: null })).toBe(true);
  });

  it("is shared without a price too, by any amount, and stays partly given", () => {
    const started = item({
      funding: funding({ state: "in_progress", totalCents: 4500, remainingCents: null, contributors: paul }),
    });
    expect(plain(standing(started))).toBe("45 € réunis, avec Paul.");
    expect(giveLabel(started)).toBe("Acheter / Participer");
    expect(canGive(started, { viewer: "guest", event: null })).toBe(true);
    // No bar: with nothing to measure against, a full one would read « given »
    expect(poolBar(started, [])).toBeNull();
  });

  it("is given together once the shares reach the price", () => {
    const done = priced({ state: "complete", totalCents: 20000, remainingCents: 0, contributors: paul });
    expect(standing(done)).toBe("Offert ensemble, par Paul.");
    const anonymous = priced({ state: "complete", totalCents: 20000, remainingCents: 0 });
    expect(standing(anonymous)).toBe("Offert ensemble.");
    expect(canGive(done, { viewer: "guest", event: null })).toBe(false);
    const reserved = priced({ state: "complete", reservedUnits: 1, contributors: paul });
    expect(standing(reserved)).toBe("Réservé par Paul.");
    expect(canGive(reserved, { viewer: "guest", event: null })).toBe(false);
  });

  it("draws a bar up to the price once shared, and none before", () => {
    expect(poolBar(priced(), [])).toBeNull();
    const bar = poolBar(priced({ totalCents: 5000, byEvent: [{ eventId: null, amountCents: 5000 }] }), []);
    expect(bar?.segments).toEqual([
      { key: "none", label: "Sans occasion", cents: 5000, start: 0, width: 0.25, tone: 0 },
    ]);
    expect(bar?.target).toBe(1);
    expect(bar?.overshoot).toBeNull();
  });

  it("says so in English", () => {
    expect(view.giveLabel("en")).toBe("Buy / Chip in");
    expect(view.giveError("amount_too_high", "en")).toContain("more than what is missing");
  });
});

describe("the drawings", () => {
  const noel = { id: "noel", name: "Noël", kind: "christmas" as const, date: "2026-12-24", open: true };
  const pool = (patch: Partial<Funding>, targetCents: number | null = 10000) =>
    item({ kind: "pool", targetCents, funding: funding({ totalCents: 0, ...patch }) });

  it("draws a pool's bar per event, on the scale of the target, with the overshoot past it", () => {
    const bar = poolBar(
      pool({
        totalCents: 6000,
        byEvent: [
          { eventId: "noel", amountCents: 4000 },
          { eventId: null, amountCents: 1500 },
          { eventId: "elsewhere", amountCents: 500 },
        ],
      }),
      [noel],
    );
    expect(bar?.segments.map(({ label, start, width, tone }) => [label, start, width, tone])).toEqual([
      ["Noël", 0, 0.4, 0],
      ["Sans occasion", 0.4, 0.15, 1],
      ["Une autre occasion", 0.55, 0.05, 2],
    ]);
    expect(bar?.target).toBe(1);
    expect(bar?.overshoot).toBeNull();

    const over = poolBar(pool({ totalCents: 12500, byEvent: [{ eventId: "noel", amountCents: 12500 }] }), [
      noel,
    ]);
    expect(over?.target).toBe(0.8);
    expect(over?.overshoot).toEqual({ start: 0.8, width: expect.closeTo(0.2) });
    expect(over?.segments[0]?.width).toBe(1);
  });

  it("draws nothing when there is nothing to draw, or nothing to see", () => {
    expect(poolBar(pool({ totalCents: 0 }, null), [])).toBeNull();
    expect(poolBar(item({ kind: "pool", targetCents: 100, funding: null }), [])).toBeNull();
    expect(poolBar(item(), [])).toBeNull();
    // Without a split, the whole total is one segment; without a target, no mark
    const plainBar = poolBar(pool({ totalCents: 3000 }, null), []);
    expect(plainBar?.segments).toHaveLength(1);
    expect(plainBar?.target).toBeNull();
  });

  it("counts where an event stands, received items as complete, hidden ones not at all", () => {
    const items = [
      item({ funding: funding({ state: "complete" }) }),
      item({ status: "received", funding: null }),
      item({ funding: funding({ state: "almost" }) }),
      item({ funding: funding({ state: "in_progress" }) }),
      item(),
      item({ funding: null }),
    ];
    const result = gauge(items);
    expect(result).toEqual({ complete: 2, inProgress: 2, free: 1 });
    expect(gaugeLine(result ?? { complete: 0, inProgress: 0, free: 0 })).toBe(
      "2 complets, 2 en cours, 1 à offrir.",
    );
    expect(gauge([item({ funding: null })])).toBeNull();
  });

  it("gives an avatar one or two letters", () => {
    expect(initials("Paul")).toBe("P");
    expect(initials("jean-pierre dupont")).toBe("JP");
    expect(initials("Élise Martin")).toBe("ÉM");
    expect(initials("Camille (exemple)")).toBe("C");
    expect(initials("(42)")).toBe("?");
    expect(initials(null)).toBe("?");
  });
});

describe("in English", () => {
  const en = "en" as const;

  it("writes amounts, days and names the English way", () => {
    expect(view.formatEuros(4990, en)).toBe("€49.90");
    expect(view.formatEuros(12000, en)).toBe("€120");
    expect(view.formatDay("2026-12-24", en)).toBe("Thursday, 24 December 2026");
    expect(view.joinNames(["Paul", "Jeanne", "Léa"], en)).toBe("Paul, Jeanne and Léa");
  });

  it("says where an item stands", () => {
    const paul = [{ name: "Paul", mine: false }];
    expect(view.standing(item({ status: "received", funding: null }), en)).toBe(
      "Already received: thank you!",
    );
    expect(view.standing(item({ funding: funding({ state: "complete", contributors: paul }) }), en)).toBe(
      "Reserved by Paul.",
    );
    expect(view.standing(item({ repeatable: true, funding: funding({ timesGiven: 2 }) }), en)).toContain(
      "twice",
    );
    expect(
      view.standing(
        item({
          kind: "quantity",
          quantity: 4,
          funding: funding({ reservedUnits: 2, contributors: [...paul, { name: null, mine: false }] }),
        }),
        en,
      ),
    ).toBe("2 of 4 already reserved, by Paul and someone discreet.");
    expect(
      view.standing(
        item({
          kind: "pool",
          targetCents: 10000,
          funding: funding({ totalCents: 4000, remainingCents: 6000, contributors: paul }),
        }),
        en,
      ),
    ).toBe("€40 raised of €100: €60 to go, with Paul.");
  });

  it("names the buttons, the errors and the gauge", () => {
    expect(view.giveLabel(en)).toBe("Buy / Chip in");
    expect(view.giveError("weird", en)).toContain("Try again");
    expect(view.withdrawError("list_closed", en)).toContain("lifted");
    expect(view.heading({ list: null, event: null }, en)).toBe("Wishlist");
    expect(view.gaugeLine({ complete: 2, inProgress: 1, free: 1 }, en)).toBe(
      "2 complete, 1 in progress, 1 to give.",
    );
    expect(
      view.myGiftLine(
        { id: "g", itemId: "i", eventId: null, amountCents: null, units: 2 },
        item({ kind: "quantity" }),
        en,
      ),
    ).toBe("You are reserving 2.");
  });
});

describe("series (docs/series.md)", () => {
  const series = item({ id: "s", kind: "series", title: "Dragon Ball", funding: funding() });
  const t30 = item({ id: "t30", parentId: "s", title: "Dragon Ball T30" });
  const t31 = item({
    id: "t31",
    parentId: "s",
    title: "Dragon Ball T31",
    funding: funding({ state: "complete" }),
  });
  const lamp = item({ id: "lamp" });

  it("shows the volumes inside their series' card", () => {
    expect(view.cardsOf([series, t30, t31, lamp]).map((entry) => entry.id)).toEqual(["s", "lamp"]);
    expect(
      view
        .volumesOf([series, t30, t31, lamp])
        .get("s")
        ?.map((entry) => entry.id),
    ).toEqual(["t30", "t31"]);
  });

  it("sorts a series as one, complete once every volume is", () => {
    const given = { ...t30, funding: funding({ state: "complete" }) };
    expect(view.sortForGuests([series, given, t31, lamp]).map((entry) => entry.id)).toEqual([
      "lamp",
      "s",
      "t30",
      "t31",
    ]);
    expect(view.sortForGuests([series, t30, t31, lamp]).map((entry) => entry.id)).toEqual([
      "s",
      "t30",
      "t31",
      "lamp",
    ]);
    const received = [
      { ...t30, status: "received" as const },
      { ...t31, status: "received" as const },
    ];
    expect(view.sortForGuests([series, ...received, lamp, given]).map((entry) => entry.id)[0]).toBe("lamp");
  });

  it("says how many volumes are left, never to the owner", () => {
    expect(view.seriesLeft([t30, t31])).toEqual({ left: 1, total: 2 });
    expect(view.seriesLeft([{ ...t30, funding: null }])).toBeNull();
    expect(view.seriesLeft([])).toBeNull();
  });

  it("is never given itself, and counts by its volumes", () => {
    expect(standing(series)).toBeNull();
    expect(view.unitsLeft(series)).toBe(0);
    expect(view.canGive(series, { viewer: "guest", event: null })).toBe(false);
    expect(view.gauge([series, t30, t31])).toEqual({ complete: 1, inProgress: 0, free: 1 });
  });
});

describe("the guests' filter chips", () => {
  const { cardPrice, filterCards, NO_FILTER, stillToGive } = view;
  const lamp = item({ id: "lamp", priceCents: 4990, eventIds: ["noel"] });
  const given = item({ id: "given", priceCents: 1000, funding: funding({ state: "complete" }) });
  const received = item({ id: "received", status: "received" });
  const pool = item({ id: "pool", kind: "pool", targetCents: 20000 });
  const free = item({ id: "free" });
  const series = item({ id: "s", kind: "series", funding: null });
  const t1 = item({ id: "t1", parentId: "s", priceCents: 895, funding: funding({ state: "complete" }) });
  const t2 = item({ id: "t2", parentId: "s", priceCents: 895, eventIds: ["anniv"] });
  const t3 = item({ id: "t3", parentId: "s", priceCents: 700 });
  const volumes = new Map([["s", [t1, t2, t3]]]);
  const cards = [lamp, given, received, pool, free, series];
  const ids = (list: PublicItem[]) => list.map((entry) => entry.id);

  it("tells what still waits for a gift", () => {
    expect(stillToGive(lamp)).toBe(true);
    expect(stillToGive(given)).toBe(false);
    expect(stillToGive(received)).toBe(false);
    expect(stillToGive(series, [t1, t2])).toBe(true);
    expect(stillToGive(series, [t1])).toBe(false);
    // Funding hidden (a folded page): an open volume still counts
    expect(stillToGive(series, [item({ funding: null })])).toBe(true);
    expect(stillToGive(series, [])).toBe(false);
  });

  it("prices a card: a pool by its target, a series by its volumes left", () => {
    expect(cardPrice(lamp)).toBe(4990);
    expect(cardPrice(pool)).toBe(20000);
    expect(cardPrice(item({ kind: "pool" }))).toBeNull();
    expect(cardPrice(free)).toBeNull();
    expect(cardPrice(series, [t1, t2, t3])).toBe(1595);
    expect(cardPrice(series, [t1])).toBeNull();
    expect(cardPrice(series)).toBeNull();
  });

  it("keeps every card in order without a filter", () => {
    expect(ids(filterCards(cards, volumes, NO_FILTER, new Set()))).toEqual(ids(cards));
  });

  it("keeps only what is still to give", () => {
    expect(ids(filterCards(cards, volumes, { ...NO_FILTER, toGive: true }, new Set()))).toEqual([
      "lamp",
      "pool",
      "free",
      "s",
    ]);
  });

  it("keeps the wishes of one occasion, a series by its volumes", () => {
    expect(ids(filterCards(cards, volumes, { ...NO_FILTER, eventId: "noel" }, new Set()))).toEqual(["lamp"]);
    expect(ids(filterCards(cards, volumes, { ...NO_FILTER, eventId: "anniv" }, new Set()))).toEqual(["s"]);
  });

  it("keeps the person's own gifts", () => {
    const mine = new Set(["given", "t1"]);
    expect(ids(filterCards(cards, volumes, { ...NO_FILTER, mine: true }, mine))).toEqual(["given", "s"]);
  });

  it("sorts by price, those without one last, ties in the owner's order", () => {
    const sorted = filterCards(cards, volumes, { ...NO_FILTER, byPrice: true }, new Set());
    expect(ids(sorted)).toEqual(["given", "s", "lamp", "pool", "received", "free"]);
  });
});

describe("a series' volumes given together", () => {
  const { givableTogether, MAX_GIVEN_TOGETHER } = view;
  const guest = { viewer: "guest", event: null };
  const volume = (id: string, patch: Partial<PublicItem> = {}) => item({ id, parentId: "s", ...patch });

  it("offers the free volumes, at least two", () => {
    const taken = volume("t1", { funding: funding({ state: "complete", reservedUnits: 1 }) });
    const started = volume("t2", { funding: funding({ state: "in_progress", totalCents: 300 }) });
    const free = [volume("t3"), volume("t4")];
    expect(givableTogether([taken, started, ...free], guest).map((entry) => entry.id)).toEqual(["t3", "t4"]);
    expect(givableTogether([taken, volume("t3")], guest)).toEqual([]);
  });

  it("never for the owner, nor too many at once", () => {
    expect(givableTogether([volume("a"), volume("b")], { viewer: "owner", event: null })).toEqual([]);
    const many = Array.from({ length: MAX_GIVEN_TOGETHER + 1 }, (_, index) => volume(`v${index}`));
    expect(givableTogether(many, guest)).toEqual([]);
  });
});

describe("an event shared by several people", () => {
  const lea = { id: "l1", name: "Noël de Léa", ownerName: "Léa", mine: false };
  const tom = { id: "l2", name: "Noël de Tom", ownerName: "Tom", mine: true };

  it("groups the cards list by list, in the lists' order", () => {
    const cards = [
      { id: "a", listId: "l2" },
      { id: "b", listId: "l1" },
      { id: "c", listId: "l2" },
      { id: "d", listId: "other" },
    ];
    expect(view.groupByList(cards, [lea, tom])).toEqual([
      { list: lea, items: [{ id: "b", listId: "l1" }] },
      {
        list: tom,
        items: [
          { id: "a", listId: "l2" },
          { id: "c", listId: "l2" },
        ],
      },
      { list: null, items: [{ id: "d", listId: "other" }] },
    ]);
    // Nothing to group with one list, or none
    expect(view.groupByList(cards, [lea])).toEqual([{ list: null, items: cards }]);
    expect(view.groupByList(cards, undefined)).toEqual([{ list: null, items: cards }]);
    // A list with nothing left to show goes
    expect(view.groupByList([{ id: "b", listId: "l1" }], [lea, tom])).toEqual([
      { list: lea, items: [{ id: "b", listId: "l1" }] },
    ]);
  });

  it("names everyone whose wishes the link shows", () => {
    expect(view.ownersOf({ owner: { displayName: "Alex" } })).toEqual(["Alex"]);
    expect(view.ownersOf({ owner: { displayName: "Alex" }, lists: [] })).toEqual(["Alex"]);
    expect(
      view.ownersOf({ owner: { displayName: "Alex" }, lists: [lea, tom, { ...tom, id: "l3" }] }),
    ).toEqual(["Léa", "Tom"]);
  });
});
