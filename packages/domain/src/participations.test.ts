import { describe, expect, it } from "vitest";

import { isWellFormedAddress } from "./addresses.js";
import {
  linkOfParticipationKey,
  participationKey,
  participationsOf,
  type ParticipationRow,
} from "./participations.js";

const row = (overrides: Partial<ParticipationRow>): ParticipationRow => ({
  contributionId: "c1",
  linkId: "link-lea",
  linkActive: true,
  linkScope: "list",
  eventName: null,
  listId: "list-lea",
  listName: "Noël de Léa",
  listOwnerId: "lea",
  ownerName: "Léa",
  itemId: "bike",
  itemTitle: "Vélo",
  amountCents: 2_500,
  units: null,
  at: new Date("2026-12-01T10:00:00Z"),
  ...overrides,
});

describe("participationsOf", () => {
  it("gathers the gifts by link, the most recent first", () => {
    const groups = participationsOf("me", [
      row({ contributionId: "c1", at: new Date("2026-12-01T10:00:00Z") }),
      row({
        contributionId: "c2",
        itemId: "book",
        itemTitle: "Livre",
        amountCents: null,
        units: 1,
        at: new Date("2026-12-03T10:00:00Z"),
      }),
      row({
        contributionId: "c3",
        linkId: "link-tom",
        listId: "list-tom",
        listName: "Anniversaire de Tom",
        listOwnerId: "tom",
        ownerName: "Tom",
        at: new Date("2026-12-02T10:00:00Z"),
      }),
    ]);
    expect(groups.map((group) => group.key)).toEqual(["link-lea", "link-tom"]);
    expect(groups[0]).toMatchObject({
      kind: "list",
      name: "Noël de Léa",
      listId: "list-lea",
      owners: ["Léa"],
      open: true,
      lastAt: new Date("2026-12-03T10:00:00Z"),
    });
    expect(groups[0]?.gifts.map((gift) => gift.id)).toEqual(["c2", "c1"]);
    expect(groups[0]?.gifts[0]).toMatchObject({ title: "Livre", units: 1, amountCents: null });
  });

  it("adds up the pledges on one wish, apart from the copies reserved", () => {
    const [group] = participationsOf("me", [
      row({ contributionId: "c1", amountCents: 4_000 }),
      row({ contributionId: "c2", amountCents: 1_000, at: new Date("2026-12-02T10:00:00Z") }),
      row({ contributionId: "c3", amountCents: null, units: 1 }),
      row({ contributionId: "c4", amountCents: null, units: 2 }),
    ]);
    expect(group?.gifts).toEqual([
      expect.objectContaining({ id: "c2", itemId: "bike", amountCents: 5_000, units: null }),
      expect.objectContaining({ id: "c3", itemId: "bike", amountCents: null, units: 3 }),
    ]);
  });

  it("names an event link after its event, with every owner once", () => {
    const [group] = participationsOf("me", [
      row({ linkId: "party", linkScope: "event", eventName: "Noël en famille" }),
      row({
        contributionId: "c2",
        linkId: "party",
        linkScope: "event",
        eventName: "Noël en famille",
        listId: "list-tom",
        listName: "Liste de Tom",
        listOwnerId: "tom",
        ownerName: "Tom",
        itemId: "game",
      }),
      row({ contributionId: "c3", linkId: "party", linkScope: "event", eventName: "Noël en famille" }),
    ]);
    expect(group).toMatchObject({ kind: "event", name: "Noël en famille", listId: null });
    expect(group?.owners).toEqual(["Léa", "Tom"]);
    expect(group?.gifts.map((gift) => gift.listName)).toContain("Liste de Tom");
  });

  it("falls back on the list's name for an event without one", () => {
    expect(participationsOf("me", [row({ linkScope: "event" })])[0]?.name).toBe("Noël de Léa");
  });

  it("keeps a gift whose link is unknown under its list, without a way in", () => {
    const [group] = participationsOf("me", [row({ linkId: null, linkScope: "event" })]);
    expect(group).toMatchObject({ key: "list:list-lea", kind: "list", open: false, linkId: null });
  });

  it("says when the link no longer opens anything", () => {
    expect(participationsOf("me", [row({ linkActive: false })])[0]?.open).toBe(false);
  });

  it("never shows anything of the person's own lists (anti-spoil)", () => {
    expect(participationsOf("lea", [row({})])).toEqual([]);
  });
});

describe("participation keys", () => {
  const id = "0b9e2c4a-1d2f-4e5a-9b8c-7d6e5f4a3b2c";
  it("name a link by its id, and read back", () => {
    expect(participationKey(id)).toBe(`p.${id}`);
    expect(linkOfParticipationKey(participationKey(id))).toBe(id);
  });
  it("are neither tokens nor addresses", () => {
    expect(isWellFormedAddress(participationKey(id))).toBe(false);
    expect(linkOfParticipationKey(id)).toBeNull();
    expect(linkOfParticipationKey(`p.${id.toUpperCase()}`)).toBeNull();
    expect(linkOfParticipationKey(undefined)).toBeNull();
  });
});
