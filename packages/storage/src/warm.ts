import { IMAGE_PREFIX, isImagePath } from "./imgproxy.js";
import { withoutTrailingSlashes } from "./url.js";

/**
 * The warm-up of the image cache (docs/images.md): as soon as an image is kept (sent by the owner,
 * fetched from an address, found on a page) or framed again, the API and the worker ask the cache
 * in front of imgproxy for its thumbnails, so that the first person to open the list gets them at
 * once instead of waiting for imgproxy to read the whole file and make each size.
 *
 * One request at a time, in the background, oldest first: a burst of new images (a list imported,
 * a page with eight photos) never takes more than one of imgproxy's workers. A path already waiting
 * is not asked twice. Best effort: a thumbnail that fails is made on its first view, as without a
 * cache.
 */
export interface ImageWarmer {
  /** Queues the signed paths (under /img/); resolves once they were all tried, for the tests. */
  warm(paths: readonly string[]): Promise<void>;
}

export interface WarmerOptions {
  /** The cache's base URL (IMAGE_CACHE_URL); unset: no warm-up. */
  cacheUrl: string | undefined;
  fetch?: typeof fetch;
  /** The longest a thumbnail may take, file read and sizes made: 60 s by default. */
  timeoutMs?: number;
  /** The most paths waiting; past it, new ones are dropped (made on their first view). */
  maxQueued?: number;
  log?: (message: string) => void;
}

/** The warm-up the options describe, or null without a cache to warm. */
export function imageWarmer(options: WarmerOptions): ImageWarmer | null {
  const base = options.cacheUrl?.trim();
  if (!base) return null;
  const root = withoutTrailingSlashes(base);
  const send = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 60_000;
  const maxQueued = options.maxQueued ?? 500;
  const waiting = new Set<string>();
  let chain: Promise<void> = Promise.resolve();

  async function ask(path: string) {
    try {
      const answer = await send(`${root}${path}`, {
        headers: { accept: "image/webp" },
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
      // Read to the end: the cache keeps an answer only once it came whole
      await answer.arrayBuffer();
      if (!answer.ok) options.log?.(`image warm-up: the cache answered ${answer.status}`);
    } catch (error) {
      options.log?.(`image warm-up failed: ${(error as Error).message}`);
    } finally {
      waiting.delete(path);
    }
  }

  return {
    warm(paths) {
      const fresh: string[] = [];
      for (const signed of paths) {
        if (!signed.startsWith(`${IMAGE_PREFIX}/`)) continue;
        const path = signed.slice(IMAGE_PREFIX.length);
        if (!isImagePath(path) || waiting.has(path) || waiting.size >= maxQueued) continue;
        waiting.add(path);
        fresh.push(path);
      }
      for (const path of fresh) chain = chain.then(() => ask(path));
      return chain;
    },
  };
}
