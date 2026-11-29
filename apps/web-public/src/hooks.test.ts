import { describe, expect, it } from "vitest";

import { reroute } from "./hooks.ts";

const to = (path: string) =>
  reroute({ url: new URL(path, "https://wishalia.test"), fetch } as Parameters<typeof reroute>[0]);

describe("readable addresses (docs/addresses.md)", () => {
  it("serve their link's page and its live updates, without a redirect", () => {
    expect(to("/noel-de-lea")).toBe("/s/noel-de-lea");
    expect(to("/noel-de-lea/")).toBe("/s/noel-de-lea");
    expect(to("/noel-de-lea/suivi")).toBe("/s/noel-de-lea/suivi");
  });

  it("never hide the host's own pages, nor anything else", () => {
    for (const path of [
      "/",
      "/healthz",
      "/preferences",
      "/img/x",
      "/s/abc",
      "/Noel",
      "/favicon.ico",
      "/_app/x",
    ]) {
      expect(to(path)).toBeUndefined();
    }
  });
});
