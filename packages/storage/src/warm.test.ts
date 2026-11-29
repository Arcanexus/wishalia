import { describe, expect, it } from "vitest";

import { imageSources } from "./imgproxy.js";
import { imageWarmer } from "./warm.js";

const settings = { key: "ab".repeat(32), salt: "cd".repeat(32), source: "s3://wishalia/" };
const sources = imageSources(settings, "wishes/a/b", null);

function cache(status = 200) {
  const asked: string[] = [];
  let running = 0;
  let most = 0;
  const fetch = (async (url: string) => {
    asked.push(url);
    running += 1;
    most = Math.max(most, running);
    await new Promise((resolve) => setTimeout(resolve, 1));
    running -= 1;
    return new Response(new Uint8Array([1]), { status, headers: { "content-type": "image/webp" } });
  }) as unknown as typeof globalThis.fetch;
  return { asked, fetch, most: () => most };
}

describe("imageWarmer", () => {
  it("is off without a cache", () => {
    expect(imageWarmer({ cacheUrl: undefined })).toBeNull();
    expect(imageWarmer({ cacheUrl: "  " })).toBeNull();
  });

  it("asks the cache for each size, one at a time, in order", async () => {
    const { asked, fetch, most } = cache();
    const warmer = imageWarmer({ cacheUrl: "http://cache:8080/", fetch });
    await warmer?.warm([sources.small, sources.medium, sources.large]);
    expect(asked).toEqual(
      [sources.small, sources.medium, sources.large].map((path) => `http://cache:8080${path.slice(4)}`),
    );
    expect(most()).toBe(1);
  });

  it("skips paths already waiting, paths that are not signed thumbnails, and past the queue", async () => {
    const { asked, fetch } = cache();
    const warmer = imageWarmer({ cacheUrl: "http://cache", fetch, maxQueued: 2 });
    const first = warmer?.warm([sources.small, sources.small, "/img/insecure/plain/x.webp", "/other"]);
    await warmer?.warm([sources.small, sources.medium, sources.large]);
    await first;
    expect(asked).toEqual([sources.small, sources.medium].map((path) => `http://cache${path.slice(4)}`));
    // Done: the same path may be warmed again (framed again, say)
    await warmer?.warm([sources.small]);
    expect(asked).toHaveLength(3);
  });

  it("never rejects: a refusal or a failure is logged", async () => {
    const logged: string[] = [];
    const refused = cache(502);
    await imageWarmer({ cacheUrl: "http://c", fetch: refused.fetch, log: (line) => logged.push(line) })?.warm(
      [sources.small],
    );
    const failing = (async () => {
      throw new Error("ECONNREFUSED");
    }) as unknown as typeof globalThis.fetch;
    await imageWarmer({ cacheUrl: "http://c", fetch: failing, log: (line) => logged.push(line) })?.warm([
      sources.small,
    ]);
    await imageWarmer({ cacheUrl: "http://c", fetch: failing })?.warm([sources.small]);
    expect(logged).toEqual(["image warm-up: the cache answered 502", "image warm-up failed: ECONNREFUSED"]);
  });
});
