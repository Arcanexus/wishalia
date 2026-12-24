import { processMetrics } from "@wishalia/metrics";
import { describe, expect, it } from "vitest";

import { handle, init } from "./hooks.server.ts";

type HandleInput = Parameters<typeof handle>[0];

function request(
  routeId: string | null,
  url: string,
  status = 200,
  cookies: Record<string, string> = {},
  headers: Record<string, string> = {},
): HandleInput {
  return {
    event: {
      request: new Request(`https://example.test${url}`, { headers }),
      route: { id: routeId },
      cookies: { get: (name: string) => cookies[name] },
      locals: {},
    },
    resolve: async (
      event: { locals: App.Locals },
      options?: { transformPageChunk?: (input: { html: string }) => string },
    ) =>
      new Response(
        options?.transformPageChunk?.({
          html: '<html data-theme="%wishalia.theme%" data-mode="%wishalia.mode%">',
        }) ?? "ok",
        { status },
      ),
  } as unknown as HandleInput;
}

describe("hooks", () => {
  it("adds the security headers to every response", async () => {
    const response = await handle(request("/healthz", "/healthz"));
    expect(response.headers.get("referrer-policy")).toBe("same-origin");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("x-frame-options")).toBe("DENY");
    expect(response.headers.get("cross-origin-opener-policy")).toBe("same-origin");
    expect(response.headers.get("permissions-policy")).toContain("camera=()");
  });

  it("keeps every page out of search engines", async () => {
    const response = await handle(request("/s/[token]", "/s/x"));
    expect(response.headers.get("x-robots-tag")).toBe("noindex, nofollow");
  });

  it("renders the person's theme and mode from the first byte", async () => {
    const response = await handle(
      request("/", "/", 200, { "wishalia.theme": "christmas", "wishalia.mode": "dark" }),
    );
    expect(await response.text()).toBe('<html data-theme="christmas" data-mode="dark">');
  });

  it("records the route id, never the URL", async () => {
    await handle(request("/[token]", "/s3cr3t-share-token"));
    await handle(request(null, "/missing", 404));

    const text = await processMetrics("web-public", "dev").registry.metrics();
    expect(text).toMatch(
      /_count\{component="web-public",method="GET",route="\/\[token\]",status_code="200"\} 1/,
    );
    expect(text).toMatch(
      /_count\{component="web-public",method="GET",route="unmatched",status_code="404"\} 1/,
    );
    expect(text).not.toContain("s3cr3t");
  });

  it("compresses the pages for the browsers that take it", async () => {
    const page = () =>
      ({
        ...request("/", "/", 200, {}, { "accept-encoding": "gzip" }),
        resolve: async () => new Response("<p></p>", { headers: { "content-type": "text/html" } }),
      }) as unknown as HandleInput;
    const response = await handle(page());
    expect(response.headers.get("content-encoding")).toBe("gzip");
    expect(response.headers.get("x-frame-options")).toBe("DENY");
  });

  it("starts no metrics server without METRICS_PORT", async () => {
    await expect(init()).resolves.toBeUndefined();
  });
});
