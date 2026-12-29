import { describe, expect, it } from "vitest";

import {
  ADDRESS_HOLD_DAYS,
  addressAlternatives,
  addressProblem,
  claimAddress,
  hasAddressRoom,
  isAddressHeld,
  isWellFormedAddress,
  MAX_ADDRESS_LENGTH,
  normalizeAddress,
  RESERVED_ADDRESSES,
  suggestAddress,
} from "./addresses.js";

const DAY = 24 * 3600 * 1000;
const now = new Date("2026-12-01T12:00:00Z");

describe("normalizeAddress", () => {
  it("drops accents, case and punctuation, one hyphen between words", () => {
    expect(normalizeAddress("  Noël de Léa !! ")).toBe("noel-de-lea");
    expect(normalizeAddress("Cœur_d'Ève / 2026")).toBe("coeur-d-eve-2026");
    expect(normalizeAddress("Straße--Æon")).toBe("strasse-aeon");
    expect(normalizeAddress("---")).toBe("");
    // Linear time, whatever is typed (no regular expression on the hyphens)
    const started = performance.now();
    expect(normalizeAddress(`${"-".repeat(50_000)}a${"-".repeat(50_000)}`)).toBe("a");
    expect(performance.now() - started).toBeLessThan(500);
  });
});

describe("addressProblem", () => {
  it("takes letters, digits and single hyphens", () => {
    expect(addressProblem("noel-de-lea")).toBeNull();
    expect(addressProblem("lea2026")).toBeNull();
  });
  it("refuses too short, too long, malformed and reserved addresses", () => {
    expect(addressProblem("lea")).toBe("too_short");
    expect(addressProblem("a".repeat(MAX_ADDRESS_LENGTH + 1))).toBe("too_long");
    expect(addressProblem("Noel-Lea")).toBe("invalid");
    expect(addressProblem("noel--lea")).toBe("invalid");
    expect(addressProblem("-noel")).toBe("invalid");
    expect(addressProblem("noël")).toBe("invalid");
    expect(addressProblem("healthz")).toBe("reserved");
    expect(addressProblem("preferences")).toBe("reserved");
  });
  it("keeps every reserved word in the address form, or it would never match", () => {
    for (const word of RESERVED_ADDRESSES) expect(normalizeAddress(word)).toBe(word);
  });
  it("never takes a share token's form (43 characters, case and underscores)", () => {
    expect(isWellFormedAddress("A".repeat(43))).toBe(false);
    expect(isWellFormedAddress(42)).toBe(false);
    expect(isWellFormedAddress("noel-lea")).toBe(true);
  });
});

describe("suggestAddress", () => {
  it("joins the name and the owner's first name", () => {
    expect(suggestAddress("Noël", "Léa Martin")).toBe("noel-lea");
    expect(suggestAddress("Liste de Léa", "Léa")).toBe("liste-de-lea");
  });
  it("cuts a long name at a word, never past the longest address", () => {
    const suggested = suggestAddress(
      "Les livres que je voudrais lire pendant les vacances d'été",
      "Alexandre",
    );
    expect(suggested).toBe("les-livres-que-je-voudrais-lire-pendant");
    expect(suggested?.length).toBeLessThanOrEqual(MAX_ADDRESS_LENGTH);
    expect(suggestAddress("a".repeat(60))).toBe("a".repeat(MAX_ADDRESS_LENGTH));
  });
  it("goes without the owner when the name alone is enough, and gives up on nothing", () => {
    expect(suggestAddress("Anniversaire")).toBe("anniversaire");
    expect(suggestAddress("🎁", "")).toBeNull();
    expect(suggestAddress("Aide")).toBeNull();
    expect(suggestAddress("Aide", "Léa")).toBe("aide-lea");
  });
});

describe("addressAlternatives", () => {
  it("numbers the taken address, still within the length", () => {
    expect(addressAlternatives("noel-lea", 3)).toEqual(["noel-lea-2", "noel-lea-3", "noel-lea-4"]);
    const long = addressAlternatives("a".repeat(MAX_ADDRESS_LENGTH), 1);
    expect(long[0]).toHaveLength(MAX_ADDRESS_LENGTH);
    expect(long[0]?.endsWith("-2")).toBe(true);
  });
});

describe("claimAddress", () => {
  const mine = { ownerId: "me", shareLinkId: "link" };
  it("gives a free address", () => {
    expect(claimAddress(null, mine, now)).toBe("free");
  });
  it("knows the link has it already, and moves the owner's own", () => {
    expect(claimAddress({ ...mine, releasedAt: null }, mine, now)).toBe("same");
    expect(claimAddress({ ownerId: "me", shareLinkId: "other", releasedAt: null }, mine, now)).toBe("own");
    expect(claimAddress({ ...mine, releasedAt: now }, mine, now)).toBe("own");
  });
  it("refuses somebody else's, current or held, and frees it after the hold", () => {
    const theirs = { ownerId: "them", shareLinkId: "x" };
    expect(claimAddress({ ...theirs, releasedAt: null }, mine, now)).toBe("taken");
    const recent = new Date(now.getTime() - (ADDRESS_HOLD_DAYS * DAY - 1));
    expect(claimAddress({ ...theirs, releasedAt: recent }, mine, now)).toBe("taken");
    expect(isAddressHeld(recent, now)).toBe(true);
    const old = new Date(now.getTime() - ADDRESS_HOLD_DAYS * DAY);
    expect(claimAddress({ ...theirs, releasedAt: old }, mine, now)).toBe("free");
    expect(isAddressHeld(old, now)).toBe(false);
  });
});

describe("hasAddressRoom", () => {
  it("lets a list have five", () => {
    expect([0, 4, 5, 6].map(hasAddressRoom)).toEqual([true, true, false, false]);
  });
});
