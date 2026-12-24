import { describe, expect, it } from "vitest";

import { safeReturnPath } from "./return-path.js";

describe("safeReturnPath", () => {
  it("keeps a path of the site, its search and its hash", () => {
    for (const path of ["/", "/listes/1?x=2", "/s/abc#envie", "/?retour=https://other.test/", "/été"]) {
      expect(safeReturnPath(path), path).toBe(path);
    }
  });

  it("goes home for anything a browser could read as another site", () => {
    for (const unsafe of [
      null,
      "",
      "listes",
      "https://other.test",
      "javascript:alert(1)",
      "//other.test",
      "/\\other.test",
      "/\t/other.test",
      "/\n/other.test",
      "/\r\\other.test",
      "/listes\n",
      "/\u0000",
    ]) {
      expect(safeReturnPath(unsafe), JSON.stringify(unsafe)).toBe("/");
    }
  });
});
