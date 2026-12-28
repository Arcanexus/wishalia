import { describe, expect, it } from "vitest";

import {
  autoRevealAt,
  autoRevealDay,
  canRevealSecret,
  canSeeContributions,
  canSeeHistoryEntry,
  isLifted,
  type ListEventSecret,
  isSecretLifted,
  isTimeZone,
  resolveViewer,
  revealAvailableAt,
  type RevealState,
  type ViewerRole,
} from "./anti-spoil.js";

const OWNER = "user-owner";
const GUEST = "user-guest";

// Christmas 2026, 3 days of delay: the owner may lift the secret by hand from 2026-12-26T00:00Z,
// and it lifts by itself at 2026-12-29T00:00Z for the people of the event
const christmas = { eventDate: "2026-12-25", revealDelayDays: 3 };
const kept: RevealState = { ...christmas, revealedAt: null };
const before = new Date("2026-12-20T12:00:00Z");
const eventDay = new Date("2026-12-25T23:59:59Z");
const duringDelay = new Date("2026-12-28T23:59:59Z");
const afterDelay = new Date("2026-12-29T00:00:00Z");
const lifted: RevealState = { ...christmas, revealedAt: afterDelay };

describe("resolveViewer", () => {
  it("recognises the owner by their session", () => {
    expect(resolveViewer({ ownerId: OWNER, sessionUserId: OWNER, hasValidShareLink: false })).toBe("owner");
  });

  it("recognises the owner by the device marker, without a session", () => {
    expect(
      resolveViewer({ ownerId: OWNER, deviceMarkerUserIds: [GUEST, OWNER], hasValidShareLink: true }),
    ).toBe("owner");
  });

  it("keeps the owner as owner when they open their own share link", () => {
    expect(resolveViewer({ ownerId: OWNER, sessionUserId: OWNER, hasValidShareLink: true })).toBe("owner");
  });

  it("treats a share link holder as a guest", () => {
    expect(resolveViewer({ ownerId: OWNER, sessionUserId: GUEST, hasValidShareLink: true })).toBe("guest");
    expect(resolveViewer({ ownerId: OWNER, sessionUserId: null, hasValidShareLink: true })).toBe("guest");
  });

  it("treats anyone else as anonymous", () => {
    expect(resolveViewer({ ownerId: OWNER, sessionUserId: GUEST, hasValidShareLink: false })).toBe(
      "anonymous",
    );
    expect(resolveViewer({ ownerId: OWNER, deviceMarkerUserIds: [GUEST], hasValidShareLink: false })).toBe(
      "anonymous",
    );
  });
});

describe("revealAvailableAt", () => {
  it("is the end of the event day, in UTC by default, whatever the delay", () => {
    expect(revealAvailableAt(christmas)).toEqual(new Date("2026-12-26T00:00:00Z"));
    expect(revealAvailableAt({ eventDate: "2026-12-31" })).toEqual(new Date("2027-01-01T00:00:00Z"));
  });

  it("is the evening's midnight of a time zone", () => {
    expect(revealAvailableAt({ eventDate: "2026-12-25", timeZone: "Europe/Paris" })).toEqual(
      new Date("2026-12-25T23:00:00Z"),
    );
    // Summer time: two hours ahead
    expect(revealAvailableAt({ eventDate: "2026-07-14", timeZone: "Europe/Paris" })).toEqual(
      new Date("2026-07-14T22:00:00Z"),
    );
    expect(revealAvailableAt({ eventDate: "2026-12-25", timeZone: "America/New_York" })).toEqual(
      new Date("2026-12-26T05:00:00Z"),
    );
  });

  it.each(["25/12/2026", "2026-12-25T00:00:00Z", ""])("rejects the date %j", (eventDate) => {
    expect(() => revealAvailableAt({ eventDate })).toThrow(RangeError);
  });
});

describe("autoRevealAt", () => {
  it("is the midnight that ends the delay", () => {
    expect(autoRevealAt(christmas)).toEqual(afterDelay);
    expect(autoRevealAt({ eventDate: "2026-12-25", revealDelayDays: 0 })).toEqual(
      new Date("2026-12-26T00:00:00Z"),
    );
    expect(autoRevealAt({ ...christmas, timeZone: "Europe/Paris" })).toEqual(
      new Date("2026-12-28T23:00:00Z"),
    );
  });

  it("crosses a change of time at the right hour", () => {
    // Paris goes to summer time in the night of 28 to 29 March 2026
    expect(autoRevealAt({ eventDate: "2026-03-27", revealDelayDays: 1, timeZone: "Europe/Paris" })).toEqual(
      new Date("2026-03-28T23:00:00Z"),
    );
    expect(autoRevealAt({ eventDate: "2026-03-28", revealDelayDays: 1, timeZone: "Europe/Paris" })).toEqual(
      new Date("2026-03-29T22:00:00Z"),
    );
  });

  it("handles the end of a month and a leap year", () => {
    expect(autoRevealAt({ eventDate: "2028-02-28", revealDelayDays: 1 })).toEqual(
      new Date("2028-03-01T00:00:00Z"),
    );
  });

  it.each([-1, 1.5, Number.NaN])("rejects the delay %s", (revealDelayDays) => {
    expect(() => autoRevealAt({ eventDate: "2026-12-25", revealDelayDays })).toThrow(RangeError);
  });
});

describe("autoRevealDay", () => {
  it("is the day at whose midnight the secret lifts", () => {
    expect(autoRevealDay(christmas)).toBe("2026-12-28");
    expect(autoRevealDay({ eventDate: "2026-12-25", revealDelayDays: 0 })).toBe("2026-12-25");
    expect(autoRevealDay({ eventDate: "2028-02-28", revealDelayDays: 1 })).toBe("2028-02-29");
  });
});

describe("isTimeZone", () => {
  it("knows the IANA names, not the rest", () => {
    expect(isTimeZone("Europe/Paris")).toBe(true);
    expect(isTimeZone("UTC")).toBe(true);
    expect(isTimeZone("Mars/Olympus")).toBe(false);
  });
});

describe("canRevealSecret", () => {
  it.each([
    [before, false],
    [eventDay, false],
    [new Date("2026-12-26T00:00:00Z"), true],
    [duringDelay, true],
    [afterDelay, true],
  ])("at %s: %s", (now, expected) => {
    expect(canRevealSecret(christmas, now)).toBe(expected);
  });
});

describe("isSecretLifted", () => {
  it("needs the owner to lift it, without the automatic reveal", () => {
    expect(isSecretLifted(kept, new Date("2027-06-01T00:00:00Z"))).toBe(false);
  });

  it("is lifted once asked after the event day", () => {
    expect(isSecretLifted(lifted, afterDelay)).toBe(true);
    expect(isSecretLifted({ ...christmas, revealedAt: duringDelay }, duringDelay)).toBe(true);
  });

  it("lifts by itself at the midnight that ends the delay, not a second before", () => {
    const auto: RevealState = { ...kept, autoReveal: true };
    expect(isSecretLifted(auto, duringDelay)).toBe(false);
    expect(isSecretLifted(auto, afterDelay)).toBe(true);
    const paris: RevealState = { ...auto, timeZone: "Europe/Paris" };
    expect(isSecretLifted(paris, new Date("2026-12-28T22:59:59Z"))).toBe(false);
    expect(isSecretLifted(paris, new Date("2026-12-28T23:00:00Z"))).toBe(true);
  });

  it("ignores a reveal recorded in the future", () => {
    expect(isSecretLifted({ ...christmas, revealedAt: new Date("2027-01-10T00:00:00Z") }, afterDelay)).toBe(
      false,
    );
  });

  it("ignores a reveal dated before the event day was over (corrupted row)", () => {
    expect(isSecretLifted({ ...christmas, revealedAt: eventDay }, eventDay)).toBe(false);
  });
});

describe("canSeeContributions", () => {
  const moments = [before, eventDay, duringDelay, afterDelay, new Date("2030-01-01T00:00:00Z")];

  it.each(moments)("hides them from the owner while the secret is kept (%s)", (now) => {
    expect(canSeeContributions("owner", kept, now)).toBe(false);
  });

  it("hides them from the owner recognised by the device marker, like by the session", () => {
    const viaMarker = resolveViewer({
      ownerId: OWNER,
      deviceMarkerUserIds: [OWNER],
      hasValidShareLink: true,
    });
    expect(canSeeContributions(viaMarker, kept, duringDelay)).toBe(false);
    expect(canSeeContributions(viaMarker, { ...kept, autoReveal: true }, duringDelay)).toBe(false);
  });

  it("shows them to the owner once the secret is lifted after the event", () => {
    expect(canSeeContributions("owner", lifted, afterDelay)).toBe(true);
  });

  it.each(moments)("shows them to a guest, before and after the event (%s)", (now) => {
    expect(canSeeContributions("guest", kept, now)).toBe(true);
    expect(canSeeContributions("guest", lifted, now)).toBe(true);
  });

  it.each(moments)("shows them to an anonymous visitor, the view folds them (%s)", (now) => {
    expect(canSeeContributions("anonymous", kept, now)).toBe(true);
  });
});

describe("canSeeHistoryEntry", () => {
  const viewers: ViewerRole[] = ["owner", "guest", "anonymous"];

  it.each(viewers)("shows non-secret entries to the %s", (viewer) => {
    expect(canSeeHistoryEntry("owner", viewer, kept, before)).toBe(true);
  });

  it("never shows guest-only entries to the owner, even after the reveal", () => {
    expect(canSeeHistoryEntry("guests", "owner", kept, before)).toBe(false);
    expect(canSeeHistoryEntry("guests", "owner", lifted, afterDelay)).toBe(false);
    expect(canSeeHistoryEntry("guests", "guest", kept, before)).toBe(true);
    expect(canSeeHistoryEntry("guests", "anonymous", kept, before)).toBe(true);
  });

  it("seals contribution entries for the owner until the reveal", () => {
    expect(canSeeHistoryEntry("sealed", "owner", kept, afterDelay)).toBe(false);
    expect(canSeeHistoryEntry("sealed", "owner", lifted, afterDelay)).toBe(true);
    expect(canSeeHistoryEntry("sealed", "guest", kept, before)).toBe(true);
  });
});

describe("the secret of a contribution without an event", () => {
  const now = new Date("2026-12-01T12:00:00Z");
  const received = (itemReceived: boolean) => ({
    mode: "received" as const,
    itemReceived,
    listRevealedAt: null,
  });
  const manual = (listRevealedAt: Date | null) => ({
    mode: "manual" as const,
    itemReceived: true,
    listRevealedAt,
  });

  it("by default, hides it from the owner until they mark the item received", () => {
    expect(canSeeContributions("owner", received(false), now)).toBe(false);
    expect(canSeeContributions("owner", received(true), now)).toBe(true);
    expect(isLifted(received(true), now)).toBe(true);
  });

  it("in manual mode, hides it until the owner lifts the secret of the list, received or not", () => {
    expect(canSeeContributions("owner", manual(null), now)).toBe(false);
    expect(canSeeContributions("owner", manual(new Date("2026-12-01T11:00:00Z")), now)).toBe(true);
    expect(canSeeContributions("owner", manual(new Date("2026-12-02T00:00:00Z")), now)).toBe(false);
  });

  describe("on a list that is for an event", () => {
    // Over on 25 December, lifted by itself the midnight after
    const secret = { eventDate: "2026-12-25", revealDelayDays: 0, revealedAt: null, autoReveal: true };
    const liftedAt = new Date("2026-12-26T00:00:00Z");
    const earlier = new Date("2026-11-20T10:00:00Z");
    const later = new Date("2026-12-27T10:00:00Z");
    const given = (event: Partial<ListEventSecret>) => ({
      ...received(false),
      listEvent: { secret, since: earlier, givenAt: earlier, ...event },
    });

    it("lifts a gift made before with the event's secret, not sooner", () => {
      expect(isLifted(given({}), new Date(liftedAt.getTime() - 1))).toBe(false);
      expect(isLifted(given({}), liftedAt)).toBe(true);
    });

    it("lifts it by the owner's hand too, before the end of the delay", () => {
      const byHand = { ...secret, revealDelayDays: 3, revealedAt: new Date("2026-12-26T09:00:00Z") };
      expect(isLifted(given({ secret: { ...byHand, revealedAt: null } }), later)).toBe(false);
      expect(isLifted(given({ secret: byHand }), later)).toBe(true);
      // Made between the lifting by hand and the end of the delay: for the next time
      expect(isLifted(given({ secret: byHand, givenAt: later }), new Date("2027-01-10T00:00:00Z"))).toBe(
        false,
      );
    });

    it("keeps a gift made once the secret was lifted", () => {
      expect(isLifted(given({ givenAt: liftedAt }), later)).toBe(false);
      expect(isLifted(given({ givenAt: later }), new Date("2027-06-01T00:00:00Z"))).toBe(false);
    });

    it("keeps the gifts of a list put into an event already over, or since nobody knows when", () => {
      expect(isLifted(given({ since: later }), new Date("2027-06-01T00:00:00Z"))).toBe(false);
      expect(isLifted(given({ since: null }), later)).toBe(false);
    });

    it("never lifts for someone who is not in the event", () => {
      expect(isLifted(given({ secret: { ...secret, autoReveal: false } }), later)).toBe(false);
    });
  });

  it("shows it to the guests all along", () => {
    expect(canSeeContributions("guest", received(false), now)).toBe(true);
    expect(canSeeHistoryEntry("sealed", "owner", received(false), now)).toBe(false);
    expect(canSeeHistoryEntry("sealed", "owner", manual(now), now)).toBe(true);
  });
});
