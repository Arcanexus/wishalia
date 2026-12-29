import { describe, expect, it } from "vitest";

import { isSecretLifted } from "./anti-spoil.js";
import {
  canEditEvent,
  canJoinEvent,
  canLeaveEvent,
  canMoveEventDate,
  giftEvent,
  isEventOver,
  isListEnded,
  isListFrozen,
  liftsSecretAtOnce,
  memberRevealState,
} from "./events.js";

describe("event roles", () => {
  it("lets only the organiser change the event", () => {
    expect(canEditEvent("organizer")).toBe(true);
    expect(canEditEvent("member")).toBe(false);
  });

  it("lets anyone but the organiser leave", () => {
    expect(canLeaveEvent("member")).toBe(true);
    expect(canLeaveEvent("organizer")).toBe(false);
  });

  it("lets anyone join a public event, only the invited a private one", () => {
    expect(canJoinEvent("public", false)).toBe(true);
    expect(canJoinEvent("private", true)).toBe(true);
    expect(canJoinEvent("private", false)).toBe(false);
  });
});

describe("memberRevealState", () => {
  const event = { date: "2026-12-25", revealDelayDays: 3 };
  const during = new Date("2026-12-27T12:00:00Z");
  const after = new Date("2026-12-30T00:00:00Z");

  it("keeps the secret of a person who did not lift it during the delay, whoever else did", () => {
    expect(isSecretLifted(memberRevealState(event, { revealedAt: null }), during)).toBe(false);
  });

  it("lifts it by itself at the end of the delay for the people still in the event", () => {
    expect(isSecretLifted(memberRevealState(event, { revealedAt: null }), after)).toBe(true);
    expect(isSecretLifted(memberRevealState(event, { revealedAt: null, leftAt: null }), after)).toBe(true);
  });

  it("never lifts it by itself for who left, nor for who never was in it", () => {
    const left = { revealedAt: null, leftAt: new Date("2026-12-01T00:00:00Z") };
    expect(isSecretLifted(memberRevealState(event, left), new Date("2030-01-01T00:00:00Z"))).toBe(false);
    expect(isSecretLifted(memberRevealState(event, null), after)).toBe(false);
    expect(isSecretLifted(memberRevealState(event, undefined), after)).toBe(false);
  });

  it("lets who left lift it by hand", () => {
    const left = { revealedAt: new Date("2026-12-27T10:00:00Z"), leftAt: new Date("2026-12-01T00:00:00Z") };
    expect(isSecretLifted(memberRevealState(event, left), during)).toBe(true);
  });

  it("lifts it for the person who did", () => {
    const state = memberRevealState(event, { revealedAt: new Date("2026-12-29T10:00:00Z") });
    expect(state).toEqual({
      eventDate: "2026-12-25",
      revealDelayDays: 3,
      revealedAt: new Date("2026-12-29T10:00:00Z"),
      autoReveal: true,
      timeZone: "UTC",
    });
    expect(isSecretLifted(state, after)).toBe(true);
  });
});

describe("canMoveEventDate", () => {
  const event = { date: "2026-12-25", revealDelayDays: 3 };
  const during = new Date("2026-12-27T12:00:00Z");

  it("allows it while nobody's secret is lifted", () => {
    expect(canMoveEventDate(event, [], during)).toBe(true);
    expect(canMoveEventDate(event, [{ revealedAt: null }, { revealedAt: null }], during)).toBe(true);
  });

  it("freezes it once anyone lifted theirs", () => {
    expect(
      canMoveEventDate(
        event,
        [{ revealedAt: null }, { revealedAt: new Date("2026-12-26T09:00:00Z") }],
        during,
      ),
    ).toBe(false);
  });

  it("freezes it once the secret lifted by itself", () => {
    expect(canMoveEventDate(event, [{ revealedAt: null }], new Date("2026-12-29T00:00:00Z"))).toBe(false);
    expect(
      canMoveEventDate(event, [{ revealedAt: null }], new Date("2026-12-28T23:00:00Z"), "Europe/Paris"),
    ).toBe(false);
  });
});

describe("liftsSecretAtOnce", () => {
  const event = { date: "2026-12-25", revealDelayDays: 3 };
  const before = new Date("2026-12-10T12:00:00Z");
  const during = new Date("2026-12-27T12:00:00Z");

  it("refuses a day already over: the secret could be lifted by hand at once, whatever the delay", () => {
    expect(liftsSecretAtOnce(event, { date: "2026-12-01", revealDelayDays: 3 }, before)).toBe(true);
    expect(liftsSecretAtOnce(event, { date: "2026-12-09", revealDelayDays: 365 }, before)).toBe(true);
  });

  it("takes today and any day to come, and the event as it is", () => {
    expect(liftsSecretAtOnce(event, { date: "2026-12-10", revealDelayDays: 0 }, before)).toBe(false);
    expect(liftsSecretAtOnce(event, { date: "2027-12-25", revealDelayDays: 3 }, before)).toBe(false);
    expect(liftsSecretAtOnce(event, event, during)).toBe(false);
  });

  it("during the delay, refuses only what would end it now", () => {
    expect(liftsSecretAtOnce(event, { ...event, revealDelayDays: 1 }, during)).toBe(true);
    expect(liftsSecretAtOnce(event, { ...event, revealDelayDays: 2 }, during)).toBe(false);
    expect(liftsSecretAtOnce(event, { ...event, date: "2026-12-24" }, during)).toBe(false);
    expect(liftsSecretAtOnce(event, { ...event, date: "2026-12-23" }, during)).toBe(true);
  });

  it("counts the days in the time zone", () => {
    const night = new Date("2026-12-10T23:30:00Z");
    const next = { date: "2026-12-10", revealDelayDays: 3 };
    expect(liftsSecretAtOnce(event, next, night)).toBe(false);
    expect(liftsSecretAtOnce(event, next, night, "Europe/Paris")).toBe(true);
  });
});

describe("isListEnded", () => {
  it("is never ended without an event", () => {
    expect(isListEnded(null, "2030-01-01")).toBe(false);
  });

  it("ends the day after its event", () => {
    expect(isListEnded("2026-12-25", "2026-12-24")).toBe(false);
    expect(isListEnded("2026-12-25", "2026-12-25")).toBe(false);
    expect(isListEnded("2026-12-25", "2026-12-26")).toBe(true);
  });
});

describe("giftEvent", () => {
  const listEvent = { id: "noel", open: true };

  it("pins the event of an event link", () => {
    expect(giftEvent({ pinned: "noel", itemEvents: [], listEvent: null })).toEqual({ eventId: "noel" });
    expect(giftEvent({ pinned: "noel", requested: "noel", itemEvents: [], listEvent: null })).toEqual({
      eventId: "noel",
    });
    expect(giftEvent({ pinned: "noel", requested: "anniv", itemEvents: ["anniv"], listEvent: null })).toEqual(
      {
        refused: "not_found",
      },
    );
  });

  it("takes the event the guest picked among the item's", () => {
    expect(giftEvent({ pinned: null, requested: "anniv", itemEvents: ["noel", "anniv"], listEvent })).toEqual(
      {
        eventId: "anniv",
      },
    );
    expect(giftEvent({ pinned: null, requested: "autre", itemEvents: ["noel"], listEvent })).toEqual({
      refused: "not_found",
    });
  });

  it("counts a gift for the list's event by default, while it takes gifts", () => {
    expect(giftEvent({ pinned: null, itemEvents: ["noel"], listEvent })).toEqual({ eventId: "noel" });
    expect(giftEvent({ pinned: null, itemEvents: ["noel"], listEvent: { id: "noel", open: false } })).toEqual(
      {
        eventId: null,
      },
    );
    expect(giftEvent({ pinned: null, itemEvents: [], listEvent: null })).toEqual({ eventId: null });
  });
});

describe("isListFrozen", () => {
  const PARIS = "Europe/Paris";
  it("freezes the list at the midnight that ends its event's day, in the instance's time zone", () => {
    const last = new Date("2026-12-25T22:59:59Z");
    const after = new Date("2026-12-25T23:00:00Z");
    expect(isEventOver("2026-12-25", last, PARIS)).toBe(false);
    expect(isListFrozen("2026-12-25", last, PARIS)).toBe(false);
    expect(isListFrozen("2026-12-25", after, PARIS)).toBe(true);
    expect(isListFrozen("2026-12-25", after)).toBe(false);
  });

  it("never freezes a list for no event", () => {
    expect(isListFrozen(null, new Date("2100-01-01T00:00:00Z"), PARIS)).toBe(false);
  });
});
