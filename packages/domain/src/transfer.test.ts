import { describe, expect, it } from "vitest";

import { giverNameShown } from "./directory.js";
import { cameAlong, copiedWish, type CopiedFields, giftListOf, volumesToTransfer } from "./transfer.js";

const pool: CopiedFields = {
  kind: "pool",
  repeatable: false,
  title: "Vélo",
  url: "https://shop.example/velo",
  notes: "Taille M",
  imageCrop: { x: 0.1, y: 0.1, width: 0.8, height: 0.8 },
  priceCents: null,
  foundTitle: "Vélo de ville",
  foundPriceCents: 45_000,
  targetCents: 40_000,
  quantity: null,
  enrichment: "done",
};

describe("copiedWish", () => {
  it("takes what describes the wish, and opens it", () => {
    expect(copiedWish(pool)).toEqual({ ...pool, status: "open" });
  });

  it("reads again a link still being read", () => {
    expect(copiedWish({ ...pool, enrichment: "running" }).enrichment).toBe("pending");
    expect(copiedWish({ ...pool, enrichment: "pending" }).enrichment).toBe("pending");
    expect(copiedWish({ ...pool, url: null, enrichment: "running" }).enrichment).toBeNull();
  });

  it("keeps what a link already gave, or failed to", () => {
    expect(copiedWish({ ...pool, enrichment: "failed" }).enrichment).toBe("failed");
    expect(copiedWish({ ...pool, url: null, enrichment: null }).enrichment).toBeNull();
  });
});

describe("giftListOf", () => {
  it("is the list of the link the gift came through", () => {
    expect(giftListOf("list-a", "list-b")).toBe("list-a");
  });

  it("is the wish's list when the link names none", () => {
    expect(giftListOf(null, "list-b")).toBe("list-b");
    expect(giftListOf(undefined, "list-b")).toBe("list-b");
  });
});

describe("cameAlong", () => {
  it("tells a gift made on another list", () => {
    expect(cameAlong("list-a", "list-b")).toBe(true);
    expect(cameAlong("list-b", "list-b")).toBe(false);
    expect(cameAlong(null, "list-b")).toBe(false);
    expect(cameAlong(undefined, "list-b")).toBe(false);
  });

  it("keeps the giver's name with the guests of the list they gave on", () => {
    const shown = (mine: boolean) =>
      giverNameShown({ openLink: false, anonymous: false, mine, name: "Mamie", cameAlong: true });
    expect(shown(false)).toBeNull();
    expect(shown(true)).toBe("Mamie");
  });
});

describe("volumesToTransfer", () => {
  const volumes = [
    { id: "open", status: "open" as const },
    { id: "received", status: "received" as const },
    { id: "archived", status: "archived" as const },
    { id: "gone-on", status: "open" as const },
    { id: "given", status: "open" as const },
  ];

  it("keeps the volumes still to be received", () => {
    const known = { continued: new Set(["gone-on"]), complete: new Set(["given"]) };
    expect(volumesToTransfer(volumes, known).map(({ id }) => id)).toEqual(["open"]);
  });

  it("takes along a volume given in secret: nothing says it was", () => {
    const known = { continued: new Set<string>(), complete: new Set<string>() };
    expect(volumesToTransfer(volumes, known).map(({ id }) => id)).toEqual(["open", "gone-on", "given"]);
  });
});
