import { gunzipSync } from "node:zlib";

import { describe, expect, it } from "vitest";

import { acceptsGzip, compressed } from "./compress.ts";

const page = `<!doctype html>${"<p>Une envie</p>".repeat(200)}`;
const ask = (headers: Record<string, string> = {}, path = "/s/token") =>
  new Request(`https://example.test${path}`, { headers: { "accept-encoding": "gzip, br", ...headers } });
const html = (headers: Record<string, string> = {}, body: string | null = page, status = 200) =>
  new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8", ...headers } });
const encoding = (response: Response) => response.headers.get("content-encoding");

describe("compressed", () => {
  it("sends the same page, much lighter, with the headers that go with it", async () => {
    const answer = compressed(
      ask(),
      html({ etag: '"abc"', "content-length": String(page.length), "cache-control": "private" }, page, 404),
    );
    expect(answer.status).toBe(404);
    expect(encoding(answer)).toBe("gzip");
    expect(answer.headers.get("vary")).toBe("Accept-Encoding");
    expect(answer.headers.get("etag")).toBe('W/"abc"');
    expect(answer.headers.get("cache-control")).toBe("private");
    expect(answer.headers.has("content-length")).toBe(false);
    const bytes = Buffer.from(await answer.arrayBuffer());
    expect(bytes.length).toBeLessThan(page.length / 10);
    expect(gunzipSync(bytes).toString()).toBe(page);
  });

  it("compresses the data of a navigation, and keeps a weak tag and an existing Vary", () => {
    const answer = compressed(
      ask(),
      html({ "content-type": "application/json", etag: 'W/"abc"', vary: "Cookie" }),
    );
    expect(encoding(answer)).toBe("gzip");
    expect(answer.headers.get("etag")).toBe('W/"abc"');
    expect(answer.headers.get("vary")).toBe("Cookie, Accept-Encoding");
    expect(compressed(ask(), html({ vary: "accept-encoding" })).headers.get("vary")).toBe("accept-encoding");
  });

  it("leaves alone what is an image, small, empty, compressed already, or not asked for", async () => {
    for (const [request, response] of [
      [ask(), html({ "content-type": "image/webp" })],
      [ask(), new Response(page, { headers: {} })],
      [ask(), html({ "content-length": "15" })],
      [ask(), html({}, null, 304)],
      [ask(), html({ "content-encoding": "br" })],
      [ask({ "accept-encoding": "br" }), html()],
    ] as const) {
      expect(compressed(request, response)).toBe(response);
    }
    // Still told to the caches: the answer depends on what the browser takes
    expect(compressed(ask({ "accept-encoding": "br" }), html()).headers.get("vary")).toBe("Accept-Encoding");
  });

  it("never compresses a page whose words another site chose (BREACH)", () => {
    for (const site of ["cross-site", "same-site"]) {
      expect(encoding(compressed(ask({ "sec-fetch-site": site }, "/?q=abc"), html()))).toBeNull();
    }
    // A share link opened from a webmail, and this site's own search, stay fast
    expect(encoding(compressed(ask({ "sec-fetch-site": "cross-site" }), html()))).toBe("gzip");
    expect(encoding(compressed(ask({ "sec-fetch-site": "same-origin" }, "/?q=abc"), html()))).toBe("gzip");
    expect(encoding(compressed(ask({}, "/?q=abc"), html()))).toBe("gzip");
  });
});

describe("acceptsGzip", () => {
  it("reads the names and their weights", () => {
    for (const yes of ["gzip", "br, GZIP;q=0.5", "*", "deflate, *;q=0.1"])
      expect(acceptsGzip(yes)).toBe(true);
    for (const no of [null, "", "br", "gzip;q=0", "*, gzip;q=0", "gzip;q=0.0"])
      expect(acceptsGzip(no)).toBe(false);
  });
});
