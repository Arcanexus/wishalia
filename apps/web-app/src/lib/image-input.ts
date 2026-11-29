/**
 * The three ways an owner gives an item its image (docs/images.md): a file of the device, the
 * address of an image, or an image pasted from the clipboard (or dropped on the page). What the
 * clipboard holds is read here; what the image really is, the API reads from its bytes.
 */

/** What a paste or a drop brings: an image file, or the address of one. */
export type Pasted = { file: File } | { url: string };

/** The part of a DataTransfer (paste, drop) that is read: kept small, so tests can fake it. */
export interface TransferLike {
  readonly files?: ArrayLike<File> | null;
  readonly items?: ArrayLike<{ kind: string; type: string; getAsFile(): File | null }> | null;
  getData(format: string): string;
}

/** The types the API keeps (never SVG, which can carry scripts). */
export const IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
  "image/heic",
  "image/heif",
] as const;

export const isImageType = (type: string) => (IMAGE_TYPES as readonly string[]).includes(type.toLowerCase());

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
  "image/heic": "heic",
  "image/heif": "heif",
};

/** A pasted image has no name, or a meaningless one: it gets a plain one, by its type. */
export function namedImage(blob: Blob, type = blob.type): File {
  return new File([blob], `image.${EXTENSIONS[type.toLowerCase()] ?? "png"}`, { type });
}

/** A web address, alone: http or https, nothing else (no javascript:, no file:). */
export function webAddress(text: string): string | null {
  const value = text.trim();
  if (!value || /\s/.test(value) || value.length > 2048) return null;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

/** An image written as a data: address (some sites and apps copy that), as a file. */
export function dataImage(text: string): File | null {
  const match = text.trim().match(/^data:(image\/[\w.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i);
  const type = match?.[1]?.toLowerCase();
  const data = match?.[2];
  if (!type || !data || !isImageType(type)) return null;
  try {
    const binary = atob(data.replace(/\s/g, ""));
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return namedImage(new Blob([bytes], { type }), type);
  } catch {
    return null;
  }
}

/** The first image of copied HTML (an image copied from a web page): its address. */
export function htmlImage(html: string): string | null {
  const src = html.match(/<img\b[^>]*?\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
  const value = src?.[1] ?? src?.[2] ?? src?.[3];
  return value ? (dataImage(value) ? null : webAddress(value.replace(/&amp;/g, "&"))) : null;
}

/** Copied or dropped text: an image address, a data: image, or nothing usable. */
function fromText(text: string): Pasted | null {
  const file = dataImage(text);
  if (file) return { file };
  const url = webAddress(text);
  return url ? { url } : null;
}

/**
 * What a paste or a drop brings, in order: an image file (a screenshot, an image copied from an
 * app), the image of copied HTML, then an address (a link dropped or pasted). Null otherwise:
 * plain text stays plain text.
 */
export function fromTransfer(transfer: TransferLike | null | undefined): Pasted | null {
  if (!transfer) return null;
  for (const item of Array.from(transfer.items ?? [])) {
    if (item.kind === "file" && isImageType(item.type)) {
      const file = item.getAsFile();
      if (file) return { file: namedImage(file, item.type) };
    }
  }
  for (const file of Array.from(transfer.files ?? [])) {
    if (isImageType(file.type)) return { file: namedImage(file) };
  }
  const html = transfer.getData("text/html");
  const fromHtml = html ? htmlImage(html) : null;
  if (fromHtml) return { url: fromHtml };
  // text/uri-list: one address per line, comments start with #
  const uri = transfer
    .getData("text/uri-list")
    .split(/\r?\n/)
    .find((line) => line.trim() && !line.startsWith("#"));
  return fromText(uri ?? "") ?? fromText(transfer.getData("text/plain"));
}

/** The part of navigator.clipboard that is read (Clipboard.read). */
export interface ClipboardLike {
  read(): Promise<ArrayLike<{ types: readonly string[]; getType(type: string): Promise<Blob> }>>;
}

/**
 * What the « Coller » button reads: the first image of the clipboard, else an address in its
 * text. The browser asks the person first (or shows its own « Coller » bubble).
 */
export async function readClipboard(clipboard: ClipboardLike): Promise<Pasted | null> {
  const items = Array.from(await clipboard.read());
  for (const item of items) {
    const type = item.types.find(isImageType);
    if (type) return { file: namedImage(await item.getType(type), type) };
  }
  for (const item of items) {
    if (item.types.includes("text/html")) {
      const url = htmlImage(await (await item.getType("text/html")).text());
      if (url) return { url };
    }
    if (item.types.includes("text/plain")) {
      const found = fromText(await (await item.getType("text/plain")).text());
      if (found) return found;
    }
  }
  return null;
}

/** Whether the paste goes into a field the person is typing in (then it is left to the field). */
export function isTyping(target: EventTarget | null): boolean {
  if (!target || typeof target !== "object") return false;
  const element = target as { tagName?: string; isContentEditable?: boolean; type?: string };
  if (element.isContentEditable) return true;
  if (element.tagName === "TEXTAREA") return true;
  return (
    element.tagName === "INPUT" &&
    !["file", "button", "submit", "radio", "checkbox"].includes(element.type ?? "")
  );
}

/** Where an image being added is: getting ready, on its way (a fraction, or unknown), being kept. */
export type Progress =
  | { phase: "preparing" }
  | { phase: "sending"; fraction: number | null }
  | { phase: "fetching" }
  | { phase: "saving" };

/** The fraction sent, from an upload progress event; null when the size is unknown. */
export function fractionOf(event: {
  loaded: number;
  total: number;
  lengthComputable: boolean;
}): number | null {
  if (!event.lengthComputable || event.total <= 0) return null;
  return Math.min(1, Math.max(0, event.loaded / event.total));
}

/** The constructor of XMLHttpRequest: the tests give their own. */
export type XhrLike = new () => {
  open(method: string, url: string): void;
  setRequestHeader(name: string, value: string): void;
  send(body: FormData): void;
  upload: { onprogress: ((event: ProgressEvent) => void) | null; onload: (() => void) | null };
  onload: (() => void) | null;
  onerror: (() => void) | null;
  onabort: (() => void) | null;
  responseText: string;
  status: number;
};

/**
 * Sends a form to a SvelteKit action, like `enhance` would, but through XMLHttpRequest: fetch
 * does not tell how much of a body is sent, and a photo on a weak connection takes a while, so the
 * person sees how far it is. Resolves with the action's answer, as text (for `deserialize`).
 */
export function postAction(
  action: string,
  data: FormData,
  onProgress: (progress: Progress) => void,
  Xhr: XhrLike = XMLHttpRequest as unknown as XhrLike,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const request = new Xhr();
    request.open("POST", action);
    request.setRequestHeader("accept", "application/json");
    request.setRequestHeader("x-sveltekit-action", "true");
    request.upload.onprogress = (event) => onProgress({ phase: "sending", fraction: fractionOf(event) });
    // Everything is sent: the server now reads the image and keeps it
    request.upload.onload = () => onProgress({ phase: "saving" });
    request.onload = () => resolve(request.responseText);
    request.onerror = () => reject(new Error("network"));
    request.onabort = () => reject(new Error("aborted"));
    onProgress({ phase: "sending", fraction: 0 });
    request.send(data);
  });
}
