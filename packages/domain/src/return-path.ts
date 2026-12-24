/** Any site: only tells whether a path stays on the one it is read from. */
const HERE = "http://here.invalid";

/**
 * A path to go back to (after signing in, after a display choice): only a path of the same site,
 * read the way a browser reads it, else the home page. A browser drops the tabs and the line
 * breaks of an address and takes "\" for "/": a path with a control character is refused.
 */
export function safeReturnPath(value: string | null): string {
  // eslint-disable-next-line no-control-regex
  if (!value?.startsWith("/") || /[\u0000-\u001f\u007f]/.test(value)) return "/";
  return URL.parse(value, HERE)?.origin === HERE ? value : "/";
}
