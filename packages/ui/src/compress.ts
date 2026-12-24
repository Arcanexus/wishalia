/**
 * Compression of what the two frontends render (docs/architecture.md#performance). SvelteKit's
 * Node adapter only compresses the static files, once, at build time: a page goes out as it is, and
 * a list is repetitive enough to weigh ten times less compressed. Done here, not in the ingress, so
 * that every installation has it; an ingress that compresses too leaves these answers alone.
 */

/** Below it, compressing costs more than it saves. */
const MIN_BYTES = 1024;

/** Pages, and the data SvelteKit fetches on a navigation. Images are compressed already. */
const COMPRESSIBLE = /^(?:text\/html|application\/json)\b/i;

/** Whether the browser takes gzip: named (or « * »), and not refused with q=0. */
export function acceptsGzip(acceptEncoding: string | null): boolean {
  const weights = new Map(
    (acceptEncoding ?? "").split(",").map((part) => {
      const [name = "", ...parameters] = part.split(";").map((text) => text.trim().toLowerCase());
      const q = parameters.find((parameter) => parameter.startsWith("q="));
      return [name, q ? Number(q.slice(2)) : 1] as const;
    }),
  );
  return (weights.get("gzip") ?? weights.get("*") ?? 0) > 0;
}

/**
 * Whether another site chose words of this page. Compressing them next to a secret of the page
 * would let someone who watches the network guess it from the sizes (the BREACH attack). Another
 * site can only choose the query: a share link opened from a webmail has none, and stays fast.
 */
function chosenElsewhere(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  return (site === "cross-site" || site === "same-site") && new URL(request.url).search !== "";
}

/** The response, compressed when the browser takes it and it is worth it; the same one otherwise. */
export function compressed(request: Request, response: Response): Response {
  if (!COMPRESSIBLE.test(response.headers.get("content-type") ?? "")) return response;
  // A cache must not give the compressed page to a browser that did not ask for it
  const vary = response.headers.get("vary");
  if (!/(?:^|,)\s*(?:accept-encoding|\*)\s*(?:,|$)/i.test(vary ?? "")) {
    response.headers.set("vary", vary ? `${vary}, Accept-Encoding` : "Accept-Encoding");
  }
  const length = response.headers.get("content-length");
  if (
    !response.body ||
    response.headers.has("content-encoding") ||
    (length !== null && Number(length) < MIN_BYTES) ||
    !acceptsGzip(request.headers.get("accept-encoding")) ||
    chosenElsewhere(request)
  ) {
    return response;
  }
  const headers = new Headers(response.headers);
  headers.set("content-encoding", "gzip");
  headers.delete("content-length");
  // The same page, not the same bytes: a weak tag, which still answers 304
  const etag = headers.get("etag");
  if (etag && !etag.startsWith("W/")) headers.set("etag", `W/${etag}`);
  return new Response(response.body.pipeThrough(new CompressionStream("gzip")), {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
