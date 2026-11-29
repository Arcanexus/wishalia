import { describe, expect, it } from "vitest";

import {
  dataImage,
  fractionOf,
  fromTransfer,
  htmlImage,
  isImageType,
  isTyping,
  namedImage,
  postAction,
  type Progress,
  readClipboard,
  type TransferLike,
  webAddress,
  type XhrLike,
} from "./image-input.ts";

const PNG_DATA = "data:image/png;base64,iVBORw0KGgo=";

function transfer({
  files = [],
  items = [],
  data = {},
}: {
  files?: File[];
  items?: { kind: string; type: string; getAsFile(): File | null }[];
  data?: Record<string, string>;
}): TransferLike {
  return { files, items, getData: (format) => data[format] ?? "" };
}

describe("addresses and data: images", () => {
  it("keeps a web address alone, never another scheme or text with spaces", () => {
    expect(webAddress("  https://shop.example/a.png ")).toBe("https://shop.example/a.png");
    expect(webAddress("http://shop.example/a b.png")).toBeNull();
    expect(webAddress("javascript:alert(1)")).toBeNull();
    expect(webAddress("file:///etc/passwd")).toBeNull();
    expect(webAddress("une lampe")).toBeNull();
    expect(webAddress("")).toBeNull();
    expect(webAddress("https://x.example/" + "a".repeat(2048))).toBeNull();
  });

  it("turns a data: image into a named file, never SVG", async () => {
    const file = dataImage(PNG_DATA);
    expect(file).toMatchObject({ name: "image.png", type: "image/png" });
    expect(new Uint8Array(await (file as File).arrayBuffer()).slice(0, 4)).toEqual(
      new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    );
    expect(dataImage("data:image/svg+xml;base64,PHN2Zz4=")).toBeNull();
    expect(dataImage("data:image/png;base64,!!!")).toBeNull();
    expect(dataImage("https://shop.example/a.png")).toBeNull();
  });

  it("finds the image of copied HTML", () => {
    expect(htmlImage('<p>x</p><img alt="" src="https://shop.example/a.jpg?w=1&amp;h=2">')).toBe(
      "https://shop.example/a.jpg?w=1&h=2",
    );
    expect(htmlImage("<img src='https://shop.example/b.png'>")).toBe("https://shop.example/b.png");
    expect(htmlImage("<img src=https://shop.example/c.png>")).toBe("https://shop.example/c.png");
    expect(htmlImage(`<img src="${PNG_DATA}">`)).toBeNull();
    expect(htmlImage("<p>no image</p>")).toBeNull();
  });

  it("knows the types the API keeps and names a pasted image by its type", () => {
    expect(isImageType("IMAGE/JPEG")).toBe(true);
    expect(isImageType("image/svg+xml")).toBe(false);
    expect(namedImage(new Blob([], { type: "image/webp" })).name).toBe("image.webp");
    expect(namedImage(new Blob([]), "image/unknown").name).toBe("image.png");
  });
});

describe("fromTransfer", () => {
  const photo = new File([new Uint8Array(4)], "Capture d'écran.png", { type: "image/png" });

  it("takes an image file first, from the items or the files", () => {
    expect(
      fromTransfer(
        transfer({
          items: [{ kind: "file", type: "image/png", getAsFile: () => photo }],
          data: { "text/plain": "https://shop.example/a.png" },
        }),
      ),
    ).toMatchObject({ file: { name: "image.png", type: "image/png" } });
    expect(fromTransfer(transfer({ files: [photo] }))).toMatchObject({ file: { type: "image/png" } });
  });

  it("leaves SVG and other files, then reads copied HTML, a link list and plain text", () => {
    const svg = new File(["<svg/>"], "a.svg", { type: "image/svg+xml" });
    expect(
      fromTransfer(
        transfer({
          files: [svg],
          items: [
            { kind: "file", type: "image/svg+xml", getAsFile: () => svg },
            { kind: "file", type: "image/png", getAsFile: () => null },
          ],
        }),
      ),
    ).toBeNull();
    expect(
      fromTransfer(transfer({ data: { "text/html": '<img src="https://shop.example/h.jpg">' } })),
    ).toEqual({
      url: "https://shop.example/h.jpg",
    });
    expect(
      fromTransfer(transfer({ data: { "text/uri-list": "# a comment\r\nhttps://shop.example/u.jpg" } })),
    ).toEqual({ url: "https://shop.example/u.jpg" });
    expect(fromTransfer(transfer({ data: { "text/plain": " https://shop.example/t.jpg " } }))).toEqual({
      url: "https://shop.example/t.jpg",
    });
    expect(fromTransfer(transfer({ data: { "text/plain": PNG_DATA } }))).toMatchObject({
      file: { type: "image/png" },
    });
    expect(fromTransfer(transfer({ data: { "text/plain": "juste du texte" } }))).toBeNull();
    expect(fromTransfer(null)).toBeNull();
  });
});

describe("readClipboard", () => {
  const item = (parts: Record<string, Blob>) => ({
    types: Object.keys(parts),
    getType: async (type: string) => parts[type] as Blob,
  });

  it("gives the first image, else an address in the text or the HTML", async () => {
    const image = new Blob([new Uint8Array(3)], { type: "image/png" });
    expect(
      await readClipboard({
        read: async () => [item({ "text/plain": new Blob(["x"]) }), item({ "image/png": image })],
      }),
    ).toMatchObject({ file: { name: "image.png" } });
    expect(
      await readClipboard({
        read: async () => [item({ "text/html": new Blob(['<img src="https://s.example/a.gif">']) })],
      }),
    ).toEqual({ url: "https://s.example/a.gif" });
    expect(
      await readClipboard({
        read: async () => [
          item({ "text/html": new Blob(["<b>x</b>"]), "text/plain": new Blob(["https://s.example/b"]) }),
        ],
      }),
    ).toEqual({ url: "https://s.example/b" });
    expect(
      await readClipboard({ read: async () => [item({ "text/plain": new Blob(["bonjour"]) })] }),
    ).toBeNull();
    await expect(
      readClipboard({ read: () => Promise.reject(new Error("NotAllowedError")) }),
    ).rejects.toThrow();
  });
});

describe("isTyping", () => {
  it("leaves a paste to the field typed in, not to the file field or a button", () => {
    expect(isTyping({ tagName: "INPUT", type: "url" } as unknown as EventTarget)).toBe(true);
    expect(isTyping({ tagName: "INPUT", type: "file" } as unknown as EventTarget)).toBe(false);
    expect(isTyping({ tagName: "TEXTAREA" } as unknown as EventTarget)).toBe(true);
    expect(isTyping({ tagName: "DIV", isContentEditable: true } as unknown as EventTarget)).toBe(true);
    expect(isTyping({ tagName: "BUTTON" } as unknown as EventTarget)).toBe(false);
    expect(isTyping(null)).toBe(false);
  });
});

describe("postAction", () => {
  it("says how much is sent, then that the server keeps it, and gives the answer", async () => {
    const steps: Progress[] = [];
    const made: FakeXhr[] = [];
    class FakeXhr {
      headers: Record<string, string> = {};
      opened = "";
      upload = {
        onprogress: null as ((event: ProgressEvent) => void) | null,
        onload: null as (() => void) | null,
      };
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;
      responseText = "";
      status = 0;
      constructor() {
        made.push(this);
      }
      open(method: string, url: string) {
        this.opened = `${method} ${url}`;
      }
      setRequestHeader(name: string, value: string) {
        this.headers[name] = value;
      }
      send() {
        this.upload.onprogress?.({ loaded: 50, total: 200, lengthComputable: true } as ProgressEvent);
        this.upload.onload?.();
        this.responseText = '{"type":"success"}';
        this.onload?.();
      }
    }
    const answer = await postAction(
      "/x?/upload",
      new FormData(),
      (step) => steps.push(step),
      FakeXhr as unknown as XhrLike,
    );
    expect(answer).toBe('{"type":"success"}');
    expect(made[0]?.opened).toBe("POST /x?/upload");
    expect(made[0]?.headers["x-sveltekit-action"]).toBe("true");
    expect(steps).toEqual([
      { phase: "sending", fraction: 0 },
      { phase: "sending", fraction: 0.25 },
      { phase: "saving" },
    ]);

    class Broken extends FakeXhr {
      override send() {
        this.onerror?.();
      }
    }
    await expect(
      postAction("/x", new FormData(), () => undefined, Broken as unknown as XhrLike),
    ).rejects.toThrow("network");
    class Aborted extends FakeXhr {
      override send() {
        this.onabort?.();
      }
    }
    await expect(
      postAction("/x", new FormData(), () => undefined, Aborted as unknown as XhrLike),
    ).rejects.toThrow("aborted");
  });

  it("knows the fraction only when the size is known", () => {
    expect(fractionOf({ loaded: 5, total: 10, lengthComputable: true })).toBe(0.5);
    expect(fractionOf({ loaded: 12, total: 10, lengthComputable: true })).toBe(1);
    expect(fractionOf({ loaded: 5, total: 0, lengthComputable: true })).toBeNull();
    expect(fractionOf({ loaded: 5, total: 10, lengthComputable: false })).toBeNull();
  });
});
