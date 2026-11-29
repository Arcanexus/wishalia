import { isImagePath } from "./imgproxy.js";
import { withoutTrailingSlashes } from "./url.js";

/**
 * What the frontends answer under /img/ (docs/images.md): imgproxy's answer to a signed path,
 * passed on. imgproxy stays inside the cluster, so the CSP keeps img-src 'self' and the bucket is
 * never reachable from outside. The paths are content-addressed (a new file is a new key), so the
 * browsers may keep them for a year. With the chart, imgproxyUrl is the cache in front of
 * imgproxy (images.cache), which keeps every thumbnail made.
 */
export async function proxyImage(
  path: string,
  options: { imgproxyUrl: string | undefined; fetch?: typeof fetch; timeoutMs?: number },
): Promise<Response> {
  const notFound = () =>
    new Response("Not found", {
      status: 404,
      headers: { "content-type": "text/plain", "cache-control": "no-store" },
    });
  if (!options.imgproxyUrl || !isImagePath(path)) return notFound();
  const send = options.fetch ?? fetch;
  // The time limit is for imgproxy to start answering (the file read, the size made), never for
  // the image to be passed on: a slow connection must not get half an image
  const waiting = new AbortController();
  const timer = setTimeout(
    () => waiting.abort(new Error("imgproxy took too long")),
    options.timeoutMs ?? 30_000,
  );
  let answer: Response;
  try {
    answer = await send(`${withoutTrailingSlashes(options.imgproxyUrl)}${path}`, {
      headers: { accept: "image/webp" },
      redirect: "error",
      signal: waiting.signal,
    });
  } catch {
    return new Response("Unavailable", {
      status: 502,
      headers: { "content-type": "text/plain", "cache-control": "no-store" },
    });
  } finally {
    clearTimeout(timer);
  }
  const type = answer.headers.get("content-type") ?? "";
  if (!answer.ok || !/^image\/(webp|jpeg|png|avif|gif)$/.test(type)) {
    await answer.body?.cancel();
    return notFound();
  }
  return new Response(answer.body, {
    status: 200,
    headers: {
      "content-type": type,
      "cache-control": "public, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
      ...(answer.headers.get("content-length")
        ? { "content-length": answer.headers.get("content-length") ?? "" }
        : {}),
    },
  });
}
