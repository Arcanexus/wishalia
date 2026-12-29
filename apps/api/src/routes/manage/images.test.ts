import { schema } from "@wishalia/db";
import { FetchError, fetchImage, memoryStorage } from "@wishalia/storage";
import { and, eq } from "drizzle-orm";
import type { InjectOptions } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestApp, OWNER_EMAIL, signIn, type TestApp } from "../../test/app.js";
import { IMAGE_URLS_PER_MINUTE, urlRefusal } from "./item-images.js";

const OTHER_EMAIL = "other-owner@example.test";
const hex = "ab".repeat(32);
const storage = memoryStorage();
let t: TestApp;
let off: TestApp;
let owner: string;
let other: string;

/** The thumbnails the API had the cache make (docs/images.md), in order. */
const warmed: string[] = [];
const warmer = {
  warm: async (paths: readonly string[]) => {
    warmed.push(...paths);
  },
};

/** The addresses asked for, as the API passed them to the fetcher. */
const fetched: string[] = [];

/**
 * The image addresses of the tests: shop.example answers from here; any other address goes
 * through the real guard, which refuses private or invalid ones before connecting.
 */
async function fakeFetchImage(url: string) {
  fetched.push(url);
  const answers: Record<string, () => Buffer> = {
    "https://shop.example/photo.png": () => png(800, 600),
    "https://shop.example/second.png": () => png(300, 300),
    "https://shop.example/drawing.svg": () =>
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
  };
  const errors: Record<string, string> = {
    "https://shop.example/page.html": "not_image",
    "https://shop.example/huge.jpg": "too_large",
    "https://down.example/photo.jpg": "timeout",
  };
  const answer = answers[url];
  if (answer) return { url, bytes: answer(), contentType: "image/png" };
  const code = errors[url];
  if (code) throw new FetchError(code);
  return fetchImage(url);
}

beforeAll(async () => {
  t = await createTestApp({ OWNER_EMAILS: `${OWNER_EMAIL},${OTHER_EMAIL}` }, undefined, {
    storage,
    imgproxy: { key: hex, salt: hex, source: "s3://wishalia/" },
    fetchImage: fakeFetchImage,
    warmer,
  });
  owner = await signIn(t, OWNER_EMAIL);
  other = await signIn(t, OTHER_EMAIL);
  off = await createTestApp();
}, 30_000);

afterAll(async () => {
  await t.close();
  await off.close();
});

async function as(
  cookie: string,
  method: NonNullable<InjectOptions["method"]>,
  url: string,
  payload?: unknown,
  type?: string,
) {
  const options: InjectOptions = {
    method,
    url,
    headers: { cookie, ...(type ? { "content-type": type } : {}) },
  };
  if (payload !== undefined) options.payload = payload as never;
  const response = await t.app.inject(options);
  return { status: response.statusCode, body: response.body ? response.json() : null };
}

function png(width: number, height: number): Buffer {
  const bytes = Buffer.alloc(64);
  Buffer.from("\x89PNG\r\n\x1a\n", "latin1").copy(bytes, 0);
  bytes.writeUInt32BE(13, 8);
  bytes.write("IHDR", 12, "latin1");
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
}

async function newItem(cookie = owner) {
  const created = await as(cookie, "POST", "/manage/items", { input: "Une lampe" });
  expect(created.status).toBe(201);
  return created.body.id as string;
}

const upload = (itemId: string, body: Buffer, type = "image/png", cookie = owner) =>
  as(cookie, "PUT", `/manage/items/${itemId}/image`, body, type);

describe("the images of an item", () => {
  it("says whether images are on", async () => {
    expect((await as(owner, "GET", "/manage/me")).body.features).toMatchObject({ images: true });
    const offOwner = await signIn(off, OWNER_EMAIL);
    const me = await off.app.inject({ method: "GET", url: "/manage/me", headers: { cookie: offOwner } });
    expect(me.json().features).toMatchObject({ images: false });
    const id = (
      await off.app.inject({
        method: "POST",
        url: "/manage/items",
        headers: { cookie: offOwner },
        payload: { input: "x" },
      })
    ).json().id;
    const refused = await off.app.inject({
      method: "PUT",
      url: `/manage/items/${id}/image`,
      headers: { cookie: offOwner, "content-type": "image/png" },
      payload: png(10, 10),
    });
    expect(refused.statusCode).toBe(503);
    const byUrl = await off.app.inject({
      method: "POST",
      url: `/manage/items/${id}/image/url`,
      headers: { cookie: offOwner },
      payload: { url: "https://shop.example/photo.png" },
    });
    expect(byUrl.statusCode).toBe(503);
    const listed = await off.app.inject({
      method: "GET",
      url: `/manage/items/${id}/images`,
      headers: { cookie: offOwner },
    });
    expect(listed.json()).toEqual({ imageId: null, crop: null, images: [] });
  });

  it("keeps an image the owner sends, read from its bytes, and gives signed thumbnails", async () => {
    const itemId = await newItem();
    // The browser may say anything: the bytes decide
    warmed.length = 0;
    const sent = await upload(itemId, png(800, 600), "application/octet-stream");
    expect(sent.status).toBe(200);
    expect(sent.body.image.small).toMatch(/^\/img\/[\w-]{43}\/rs:fill:192:192:0\/[\w-]+\.webp$/);
    // Its three sizes are made at once, before anyone opens the list
    expect(warmed).toEqual([sent.body.image.small, sent.body.image.medium, sent.body.image.large]);
    expect(sent.body.imageCrop).toBeNull();
    const [stored] = await t.db.select().from(schema.wishImages).where(eq(schema.wishImages.wishId, itemId));
    expect(stored).toMatchObject({ source: "upload", contentType: "image/png", width: 800, height: 600 });
    expect(storage.objects.get(stored?.key ?? "")?.contentType).toBe("image/png");
    expect(sent.body.image.small).not.toContain(stored?.key);

    // A second one replaces the first, file included
    const again = await upload(itemId, png(400, 400));
    expect(again.status).toBe(200);
    expect(storage.objects.has(stored?.key ?? "")).toBe(false);
    const listed = await as(owner, "GET", `/manage/items/${itemId}/images`);
    expect(listed.body.images).toHaveLength(1);
    expect(listed.body.images[0]).toMatchObject({ source: "upload", width: 400 });
    expect(listed.body.imageId).toBe(listed.body.images[0].id);

    const history = (await as(owner, "GET", `/manage/items/${itemId}/history`)).body;
    expect(history.filter((entry: { type: string }) => entry.type === "image_changed")).toHaveLength(2);
    // The list shows it too
    const items = (await as(owner, "GET", `/manage/lists/${sent.body.listId}/items`)).body;
    expect(items.find((item: { id: string }) => item.id === itemId).image.medium).toContain(
      "rs:fill:480:480:0",
    );
  });

  it("refuses what is not an image, SVG included, too many pixels, too big, or someone else's item", async () => {
    const itemId = await newItem();
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    expect((await upload(itemId, svg, "image/svg+xml")).status).toBe(415);
    expect((await upload(itemId, Buffer.from("not an image at all"))).status).toBe(415);
    expect((await upload(itemId, png(20_000, 20_000))).status).toBe(422);
    expect((await upload(itemId, Buffer.alloc(11 * 1024 * 1024))).status).toBe(413);
    expect((await as(owner, "PUT", `/manage/items/${itemId}/image`, "{}", "application/json")).status).toBe(
      415,
    );
    expect((await upload(itemId, png(800, 600), "image/png", other)).status).toBe(404);
    expect((await as(other, "GET", `/manage/items/${itemId}/images`)).status).toBe(404);
  });

  it("fetches the image at an address the owner gives and keeps it as theirs, without the address", async () => {
    const itemId = await newItem();
    const sent = await as(owner, "POST", `/manage/items/${itemId}/image/url`, {
      url: "  https://shop.example/photo.png ",
    });
    expect(sent.status).toBe(200);
    expect(fetched.at(-1)).toBe("https://shop.example/photo.png");
    expect(sent.body.image.small).toBeTruthy();
    const [stored] = await t.db.select().from(schema.wishImages).where(eq(schema.wishImages.wishId, itemId));
    expect(stored).toMatchObject({ source: "upload", contentType: "image/png", width: 800, height: 600 });

    // Another address replaces it, as a second file would
    const again = await as(owner, "POST", `/manage/items/${itemId}/image/url`, {
      url: "https://shop.example/second.png",
    });
    expect(again.status).toBe(200);
    expect(storage.objects.has(stored?.key ?? "")).toBe(false);
    const listed = await as(owner, "GET", `/manage/items/${itemId}/images`);
    expect(listed.body.images).toHaveLength(1);
    expect(listed.body.images[0]).toMatchObject({ source: "upload", width: 300 });

    const history = (await as(owner, "GET", `/manage/items/${itemId}/history`)).body;
    const changes = history.filter((entry: { type: string }) => entry.type === "image_changed");
    expect(changes.at(-1).payload).toEqual({ source: "upload", from: "url" });
    expect(JSON.stringify(history)).not.toContain("shop.example");
  });

  it("refuses an address that is not public, gives no image, is too big or does not answer", async () => {
    const itemId = await newItem();
    const send = (url: unknown, cookie = owner) =>
      as(cookie, "POST", `/manage/items/${itemId}/image/url`, { url });
    for (const [url, status, error] of [
      ["http://127.0.0.1/photo.png", 422, "url_refused"],
      ["http://10.0.0.8/photo.png", 422, "url_refused"],
      ["http://[::1]/photo.png", 422, "url_refused"],
      ["http://wishalia.internal/photo.png", 422, "url_refused"],
      ["https://shop.example:8443/photo.png", 422, "url_refused"],
      ["file:///etc/passwd", 400, "invalid_url"],
      ["javascript:alert(1)", 400, "invalid_url"],
      ["pas une adresse", 400, "invalid_url"],
      ["https://shop.example/page.html", 415, "not_an_image"],
      ["https://shop.example/drawing.svg", 415, "not_an_image"],
      ["https://shop.example/huge.jpg", 413, "too_heavy"],
      ["https://down.example/photo.jpg", 502, "url_unreachable"],
    ] as const) {
      const refused = await send(url);
      expect({ url, status: refused.status, error: refused.body.error }).toEqual({ url, status, error });
    }
    expect((await send("")).status).toBe(400);
    expect((await send("https://x.example/" + "a".repeat(2100))).status).toBe(400);
    expect(
      (
        await as(owner, "POST", `/manage/items/${itemId}/image/url`, {
          url: "https://shop.example/photo.png",
          more: 1,
        })
      ).status,
    ).toBe(400);
    // Someone else's item: not found, and nothing fetched
    const before = fetched.length;
    expect((await send("https://shop.example/photo.png", other)).status).toBe(404);
    expect(fetched.length).toBe(before);
    expect(
      (await t.db.select().from(schema.wishImages).where(eq(schema.wishImages.wishId, itemId))).length,
    ).toBe(0);
  });

  it("words every refusal of the fetcher", () => {
    expect(urlRefusal(new FetchError("http_404")).code).toBe("url_unreachable");
    expect(urlRefusal(new FetchError("too_many_redirects")).code).toBe("url_unreachable");
    expect(urlRefusal(new Error("boom")).code).toBe("url_unreachable");
    expect(urlRefusal(new FetchError("blocked_port")).code).toBe("url_refused");
  });

  it("chooses a proposal of the page, frames it, and shows none", async () => {
    const itemId = await newItem();
    const proposals = await t.db
      .insert(schema.wishImages)
      .values(
        [0, 1].map((position) => ({
          wishId: itemId,
          source: "page" as const,
          key: `wishes/${itemId}/page-${position}`,
          contentType: "image/jpeg",
          bytes: 1000,
          width: 600,
          height: 600,
          position,
        })),
      )
      .returning();
    const [one, two] = proposals;

    const chosen = await as(owner, "PATCH", `/manage/items/${itemId}/image`, { imageId: one?.id });
    expect(chosen.status).toBe(200);
    expect(chosen.body.image.small).toBeTruthy();

    const framed = await as(owner, "PATCH", `/manage/items/${itemId}/image`, {
      crop: { x: 0.9, y: 0, width: 0.5, height: 0.5 },
    });
    expect(framed.body.imageCrop).toEqual({ x: 0.5, y: 0, width: 0.5, height: 0.5 });
    expect(framed.body.image.small).toContain("/c:0.5:0.5:nowe:0.5:0/");
    expect(framed.body.image.large).not.toContain("/c:");
    // The new frame's sizes are made at once too
    expect(warmed.slice(-3)).toEqual([
      framed.body.image.small,
      framed.body.image.medium,
      framed.body.image.large,
    ]);

    // Nothing new: no history entry
    const before = (await as(owner, "GET", `/manage/items/${itemId}/history`)).body.length;
    await as(owner, "PATCH", `/manage/items/${itemId}/image`, {
      crop: { x: 0.5, y: 0, width: 0.5, height: 0.5 },
    });
    expect((await as(owner, "GET", `/manage/items/${itemId}/history`)).body.length).toBe(before);

    // Another image starts whole
    const switched = await as(owner, "PATCH", `/manage/items/${itemId}/image`, { imageId: two?.id });
    expect(switched.body.imageCrop).toBeNull();
    const none = await as(owner, "PATCH", `/manage/items/${itemId}/image`, { imageId: null });
    expect(none.body).toMatchObject({ image: null, imageCrop: null });
    const history = (await as(owner, "GET", `/manage/items/${itemId}/history`)).body;
    expect(history.at(-1)).toMatchObject({
      type: "image_changed",
      payload: { changes: { imageId: { from: two?.id, to: null } } },
    });
  });

  it("gives the item's other images, whole, after the one shown, and none when it shows none", async () => {
    const itemId = await newItem();
    const proposals = await t.db
      .insert(schema.wishImages)
      .values(
        [0, 1, 2].map((position) => ({
          wishId: itemId,
          source: "page" as const,
          key: `wishes/${itemId}/gallery-${position}`,
          contentType: "image/jpeg",
          bytes: 1000,
          width: 600,
          height: 600,
          position,
        })),
      )
      .returning();
    const [first, second, third] = proposals;
    await as(owner, "PATCH", `/manage/items/${itemId}/image`, { imageId: second?.id });
    await as(owner, "PATCH", `/manage/items/${itemId}/image`, {
      crop: { x: 0, y: 0, width: 0.5, height: 0.5 },
    });
    const item = (await as(owner, "GET", `/manage/items/${itemId}`)).body;
    const choices = (await as(owner, "GET", `/manage/items/${itemId}/images`)).body;
    const large = (id: string | undefined) =>
      choices.images.find((image: { id: string }) => image.id === id)?.sources.large;
    // Whole and in the page's order, the one shown left out
    expect(item.image.gallery).toEqual([large(first?.id), large(third?.id)]);
    for (const path of item.image.gallery) expect(path).not.toContain("/c:");
    const listed = (await as(owner, "GET", `/manage/lists/${item.listId}/items`)).body;
    expect(listed.find((entry: { id: string }) => entry.id === itemId).image.gallery).toHaveLength(2);

    await as(owner, "PATCH", `/manage/items/${itemId}/image`, { imageId: null });
    expect((await as(owner, "GET", `/manage/items/${itemId}`)).body.image).toBeNull();
  });

  it("removes the image the owner sent, shows the page's again and reads the link anew", async () => {
    const created = await as(owner, "POST", "/manage/items", { input: "https://shop.example.com/lampe" });
    const itemId = created.body.id as string;
    const [page] = await t.db
      .insert(schema.wishImages)
      .values({
        wishId: itemId,
        source: "page",
        key: `wishes/${itemId}/page-0`,
        contentType: "image/jpeg",
        bytes: 1000,
        width: 600,
        height: 600,
        position: 0,
      })
      .returning();
    // The worker had read the page; then the owner sent their own photo
    await t.db
      .update(schema.wishes)
      .set({ enrichment: "done", enrichmentAttempts: 2 })
      .where(eq(schema.wishes.id, itemId));
    await upload(itemId, png(400, 400));
    const [mine] = await t.db
      .select()
      .from(schema.wishImages)
      .where(and(eq(schema.wishImages.source, "upload"), eq(schema.wishImages.wishId, itemId)));

    const removed = await as(owner, "DELETE", `/manage/items/${itemId}/image/upload`);
    expect(removed.status).toBe(200);
    expect(removed.body.image.small).toBeTruthy();
    expect(removed.body.enrichment).toBe("pending");
    expect(storage.objects.has(mine?.key ?? "")).toBe(false);
    const [row] = await t.db.select().from(schema.wishes).where(eq(schema.wishes.id, itemId));
    expect(row).toMatchObject({ imageId: page?.id, enrichment: "pending", enrichmentAttempts: 0 });
    const listed = await as(owner, "GET", `/manage/items/${itemId}/images`);
    expect(listed.body.images.map((image: { source: string }) => image.source)).toEqual(["page"]);
    const history = (await as(owner, "GET", `/manage/items/${itemId}/history`)).body;
    expect(history.at(-1)).toMatchObject({
      type: "image_changed",
      payload: { source: "upload", removed: true, to: page?.id },
    });

    // Nothing left to remove, and never on someone else's item
    expect((await as(owner, "DELETE", `/manage/items/${itemId}/image/upload`)).status).toBe(404);
    expect((await as(other, "DELETE", `/manage/items/${itemId}/image/upload`)).status).toBe(404);
  });

  it("removes a sent image that was not shown, and without a link shows none", async () => {
    const itemId = await newItem();
    await upload(itemId, png(400, 400));
    const removed = await as(owner, "DELETE", `/manage/items/${itemId}/image/upload`);
    expect(removed.status).toBe(200);
    expect(removed.body).toMatchObject({ image: null, enrichment: null });
  });

  it("refuses an image of another item, a frame without an image, and an empty change", async () => {
    const itemId = await newItem();
    const elsewhere = await newItem();
    const [foreign] = await t.db
      .insert(schema.wishImages)
      .values({
        wishId: elsewhere,
        source: "page",
        key: `wishes/${elsewhere}/x`,
        contentType: "image/png",
        bytes: 1,
      })
      .returning();
    expect((await as(owner, "PATCH", `/manage/items/${itemId}/image`, { imageId: foreign?.id })).status).toBe(
      400,
    );
    expect(
      (
        await as(owner, "PATCH", `/manage/items/${itemId}/image`, {
          crop: { x: 0, y: 0, width: 0.5, height: 0.5 },
        })
      ).status,
    ).toBe(409);
    expect((await as(owner, "PATCH", `/manage/items/${itemId}/image`, {})).status).toBe(400);
    expect((await as(owner, "PATCH", `/manage/items/${itemId}/image`, { crop: { x: "a" } })).status).toBe(
      400,
    );
  });

  it("gives the guests the signed thumbnails, never where the file is", async () => {
    const itemId = await newItem();
    await upload(itemId, png(800, 600));
    const item = (await as(owner, "GET", `/manage/items/${itemId}`)).body;
    const link = await as(owner, "POST", "/manage/share-links", {
      scope: "list",
      listId: item.listId,
      audience: "Mamie",
    });
    expect(link.status).toBe(201);
    const view = await t.app.inject({
      method: "GET",
      url: "/public/view",
      headers: { "x-share-token": link.body.token },
    });
    const seen = view.json().items.find((entry: { id: string }) => entry.id === itemId);
    expect(seen.image).toEqual(item.image);
    expect(JSON.stringify(view.json())).not.toContain("wishes/");
  });

  it("offers a series every image of its volumes, and shows the one chosen (docs/series.md)", async () => {
    const list = (await as(owner, "POST", "/manage/lists", { name: "Mangas" })).body.id as string;
    const volume = async (input: string) =>
      (await as(owner, "POST", "/manage/items", { input, listId: list })).body.id as string;
    const t2 = await volume("One Piece T2");
    const t1 = await volume("One Piece T1");
    const series = await as(owner, "POST", `/manage/lists/${list}/series`, { itemIds: [t2, t1] });
    expect(series.status).toBe(201);
    const seriesId = series.body.id as string;
    const pictures = await t.db
      .insert(schema.wishImages)
      .values(
        [
          [t2, 0],
          [t1, 0],
          [t1, 1],
        ].map(([wishId, position]) => ({
          wishId: wishId as string,
          source: "page" as const,
          key: `wishes/${wishId}/page-${position}`,
          contentType: "image/jpeg",
          bytes: 1000,
          width: 600,
          height: 600,
          position: position as number,
        })),
      )
      .returning();
    const lamp = await newItem();
    const [elsewhere] = await t.db
      .insert(schema.wishImages)
      .values({
        wishId: lamp,
        source: "page",
        key: `wishes/${lamp}/page`,
        contentType: "image/jpeg",
        bytes: 1,
      })
      .returning();

    // Volume by volume, in their reading order, each image with the volume it comes from
    const listed = (await as(owner, "GET", `/manage/items/${seriesId}/images`)).body;
    expect(
      listed.images.map((image: { id: string; volume: { id: string; title: string } | null }) => [
        image.id,
        image.volume?.title,
      ]),
    ).toEqual([
      [pictures[1]?.id, "One Piece T1"],
      [pictures[2]?.id, "One Piece T1"],
      [pictures[0]?.id, "One Piece T2"],
    ]);
    expect(JSON.stringify(listed)).not.toContain(`/${lamp}/`);
    // A wish of its own lists its images without a volume
    expect((await as(owner, "GET", `/manage/items/${t1}/images`)).body.images[0].volume).toBeNull();

    // The series shows a volume's image, framed as its own, to the owner and to the guests
    const chosen = await as(owner, "PATCH", `/manage/items/${seriesId}/image`, {
      imageId: pictures[2]?.id,
      crop: { x: 0, y: 0, width: 0.5, height: 0.5 },
    });
    expect(chosen.status).toBe(200);
    expect(chosen.body.image.small).toBeTruthy();
    expect(chosen.body.image.gallery).toEqual([]);
    const shown = (await as(owner, "GET", `/manage/lists/${list}/items`)).body.find(
      (item: { id: string }) => item.id === seriesId,
    );
    expect(shown.image.small).toBe(chosen.body.image.small);
    // Never an image of another wish, nor a volume's for a wish that is not a series
    expect(
      (await as(owner, "PATCH", `/manage/items/${seriesId}/image`, { imageId: elsewhere?.id })).status,
    ).toBe(400);
    expect((await as(owner, "PATCH", `/manage/items/${t2}/image`, { imageId: pictures[1]?.id })).status).toBe(
      400,
    );
  });

  it("limits the addresses fetched per owner and per minute", async () => {
    const created = await as(other, "POST", "/manage/items", { input: "Un cerf-volant" });
    const send = () =>
      as(other, "POST", `/manage/items/${created.body.id}/image/url`, {
        url: "https://shop.example/page.html",
      });
    for (let index = 0; index < IMAGE_URLS_PER_MINUTE; index += 1) expect((await send()).status).toBe(415);
    const limited = await send();
    expect(limited).toMatchObject({ status: 429, body: { error: "rate_limited" } });
  });
});
