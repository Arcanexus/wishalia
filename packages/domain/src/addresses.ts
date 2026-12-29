/**
 * Readable addresses of share links (docs/addresses.md): « wish.example.com/noel-de-lea » opens the
 * same list as the long link it stands for. Pure functions, no I/O: the API and both frontends
 * check an address with the same rules.
 *
 * A readable address can be guessed, by design: it says so to the owner, it is never shorter than
 * MIN_ADDRESS_LENGTH, and the API slows down whoever tries addresses that do not exist.
 */

export const MIN_ADDRESS_LENGTH = 4;
export const MAX_ADDRESS_LENGTH = 40;
/**
 * Once an address stops being a link's (changed, removed, link revoked), it stays that owner's for
 * this many days: the old address takes the guests to the new one, and nobody else can take it and
 * receive the guests of an address printed on a card.
 */
export const ADDRESS_HOLD_DAYS = 30;
/**
 * How many a list may have at once, all its links together (its share links and, once public, its
 * open link), on top of the long address each link has. An event has its own as many.
 */
export const MAX_LIST_ADDRESSES = 5;
const DAY_MS = 24 * 3600 * 1000;

/** Lowercase letters and digits, single hyphens between them. */
const ADDRESS = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Words that are, or may become, pages of the public host (or of the app, for people who type the
 * wrong one): an address never hides them. The public host's own routes are first.
 */
export const RESERVED_ADDRESSES: ReadonlySet<string> = new Set([
  // The public host's pages today
  "healthz",
  "preferences",
  "img",
  "s",
  "suivi",
  // Pages it may have one day, in both languages
  "about",
  "a-propos",
  "account",
  "compte",
  "admin",
  "aide",
  "help",
  "api",
  "app",
  "assets",
  "static",
  "icons",
  "favicon",
  "manifest",
  "robots",
  "sitemap",
  "service-worker",
  "health",
  "livez",
  "readyz",
  "metrics",
  "status",
  "manage",
  "public",
  "v1",
  "v2",
  "login",
  "logout",
  "signin",
  "signup",
  "connexion",
  "deconnexion",
  "inscription",
  "contact",
  "legal",
  "mentions-legales",
  "privacy",
  "confidentialite",
  "terms",
  "cgu",
  "lists",
  "listes",
  "list",
  "liste",
  "search",
  "recherche",
  "share",
  "partage",
  "events",
  "evenements",
  "settings",
  "reglages",
  "ajouter",
  "add",
  "new",
  "nouveau",
  "null",
  "undefined",
  "wishalia",
  "www",
  "mail",
]);

export type AddressProblem = "too_short" | "too_long" | "invalid" | "reserved";

/**
 * What a person typed, as an address: « Noël de Léa ! » → « noel-de-lea ». Accents go, every run
 * of other characters becomes one hyphen, none at the ends. It may still be too short or too long.
 */
export function normalizeAddress(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, "-")
    .split("-")
    .filter(Boolean)
    .join("-");
}

/** Without the hyphens at its end, in linear time (a regular expression would not be, on « ----a »). */
function trimEnd(address: string): string {
  let end = address.length;
  while (end > 0 && address[end - 1] === "-") end -= 1;
  return address.slice(0, end);
}

/** Why an address (normalised already) cannot be taken; null when it can. */
export function addressProblem(address: string): AddressProblem | null {
  if (address.length < MIN_ADDRESS_LENGTH) return "too_short";
  if (address.length > MAX_ADDRESS_LENGTH) return "too_long";
  if (!ADDRESS.test(address)) return "invalid";
  if (RESERVED_ADDRESSES.has(address)) return "reserved";
  return null;
}

/** An address as a request may carry it: the right form, not reserved. */
export const isWellFormedAddress = (value: unknown): value is string =>
  typeof value === "string" && addressProblem(value) === null;

/** Cut at a hyphen, so that a word is never halved, and never past the longest address. */
function fit(address: string, max = MAX_ADDRESS_LENGTH): string {
  if (address.length <= max) return address;
  const cut = address.slice(0, max + 1);
  const at = cut.lastIndexOf("-");
  return trimEnd(at >= MIN_ADDRESS_LENGTH ? cut.slice(0, at) : address.slice(0, max));
}

/**
 * The address the app suggests for a link: the list's (or event's) name, then the owner's first
 * name, « Noël » by Léa Martin → « noel-lea ». A first name makes it the person's, and harder to
 * take by chance. Null when nothing usable comes out.
 */
export function suggestAddress(name: string, ownerName = ""): string | null {
  const first = normalizeAddress(ownerName).split("-")[0] ?? "";
  const base = normalizeAddress(name);
  const withOwner = base.split("-").includes(first) ? base : [base, first].filter(Boolean).join("-");
  for (const candidate of [fit(withOwner), fit(base)]) {
    if (addressProblem(candidate) === null) return candidate;
  }
  return null;
}

/** Others to offer when an address is taken: « noel-lea-2 », « noel-lea-3 »… */
export function addressAlternatives(address: string, count = 5): string[] {
  const out: string[] = [];
  for (let n = 2; out.length < count && n < 2 + count * 2; n += 1) {
    const suffix = `-${n}`;
    const candidate = `${fit(address, MAX_ADDRESS_LENGTH - suffix.length)}${suffix}`;
    if (addressProblem(candidate) === null) out.push(candidate);
  }
  return out;
}

/** An address as the database keeps it: whose it is, and since when it is no longer a link's. */
export interface HeldAddress {
  ownerId: string;
  shareLinkId: string;
  /** When it stopped being the link's address; null while it is. */
  releasedAt: Date | null;
}

export type AddressClaim =
  /** Nobody has it, or nobody any more: it is taken for the link. */
  | "free"
  /** The link has it already: nothing to do. */
  | "same"
  /** The owner's own, from another of their links, current or held: it moves to this link. */
  | "own"
  /** Somebody else's, current or still held. */
  | "taken";

/** Whether an owner may give an address to one of their links, by the rule above. */
export function claimAddress(
  held: HeldAddress | null,
  claim: { ownerId: string; shareLinkId: string },
  now: Date,
): AddressClaim {
  if (!held) return "free";
  if (held.ownerId === claim.ownerId) {
    return held.shareLinkId === claim.shareLinkId && held.releasedAt === null ? "same" : "own";
  }
  if (held.releasedAt !== null && now.getTime() - held.releasedAt.getTime() >= ADDRESS_HOLD_DAYS * DAY_MS) {
    return "free";
  }
  return "taken";
}

/** Whether a list (or an event) with this many addresses may get one more. */
export const hasAddressRoom = (count: number) => count < MAX_LIST_ADDRESSES;

/** Whether an address given up still leads to its link's new one (within the hold). */
export const isAddressHeld = (releasedAt: Date, now: Date) =>
  now.getTime() - releasedAt.getTime() < ADDRESS_HOLD_DAYS * DAY_MS;
