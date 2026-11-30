import { describe, expect, it } from "vitest";

import { isSecretLifted } from "./anti-spoil.js";
import { canEditEvent, canMoveEventDate, giftEvent, isListEnded, memberRevealState } from "./events.js";

describe("event roles", () => {
  it("lets only the organiser change the event", () => {
    expect(canEditEvent("organizer")).toBe(true);
    expect(canEditEvent("member")).toBe(false);
  });
});

describe("memberRevealState", () => {
  const event = { date: "2026-12-25", revealDelayDays: 3 };
  const after = new Date("2026-12-30T00:00:00Z");

  it("keeps the secret of a person who did not lift it, whoever else did", () => {
    expect(isSecretLifted(memberRevealState(event, { revealedAt: null }), after)).toBe(false);
    expect(isSecretLifted(memberRevealState(event, null), after)).toBe(false);
    expect(isSecretLifted(memberRevealState(event, undefined), after)).toBe(false);
  });

  it("lifts it for the person who did", () => {
    const state = memberRevealState(event, { revealedAt: new Date("2026-12-29T10:00:00Z") });
    expect(state).toEqual({
      eventDate: "2026-12-25",
      revealDelayDays: 3,
      revealedAt: new Date("2026-12-29T10:00:00Z"),
    });
    expect(isSecretLifted(state, after)).toBe(true);
  });
});

describe("canMoveEventDate", () => {
  it("allows it while nobody lifted their secret", () => {
    expect(canMoveEventDate([])).toBe(true);
    expect(canMoveEventDate([{ revealedAt: null }, { revealedAt: null }])).toBe(true);
  });

  it("freezes it once anyone did", () => {
    expect(canMoveEventDate([{ revealedAt: null }, { revealedAt: new Date() }])).toBe(false);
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
