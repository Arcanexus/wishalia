import { error, redirect, type RequestEvent } from "@sveltejs/kit";
import { isWellFormedAddress, linkOfParticipationKey, normalizeAddress } from "@wishalia/domain";

import type { GoneGift, PublicView } from "@wishalia/ui/public/types.ts";

/**
 * Calls to the internal API, server side: the browser never reaches it (spec §8). The share token
 * goes in a header, never in the URL, so that it stays out of the API's access logs. The cookies go
 * along: the session and the owner's device marker tell the API who is looking.
 */

type ApiEvent = Pick<RequestEvent, "request" | "getClientAddress">;

/** A share token as the management app makes them: 32 random bytes in base64url. */
export const isWellFormedToken = (value: string) => /^[A-Za-z0-9_-]{43}$/.test(value);

/**
 * What names a link in this host's addresses: its token (/s/<token>), its readable address
 * (/<address>, docs/addresses.md), or a participation key (/s/p.<link id>, the way back from
 * « Mes participations » for whom gave signed in, docs/participations.md). The three never meet: a
 * token has 43 characters, upper case and underscores, an address 40 at most, lowercase, and only
 * a participation key has a dot.
 */
export const isWellFormedKey = (value: string) =>
  isWellFormedToken(value) || isWellFormedAddress(value) || linkOfParticipationKey(value) !== null;

/** The header that carries a key to the API: a token, an address, or a participation key. */
const keyHeader = (key: string) =>
  isWellFormedToken(key) ? "x-share-token" : linkOfParticipationKey(key) ? "x-share-via" : "x-share-address";

/** Where the link's page is, as the guest's browser sees it: the cookies of the link live there. */
export const linkPath = (key: string) => (isWellFormedAddress(key) ? `/${key}` : `/s/${key}`);

export function apiUrl(): string {
  const url =
    process.env.API_URL ?? (process.env.NODE_ENV === "production" ? undefined : "http://localhost:3000");
  if (!url) throw error(500, "API_URL is not set");
  return url;
}

export interface PublicCall {
  method?: "GET" | "POST" | "DELETE";
  body?: unknown;
  headers?: Record<string, string>;
}

export async function publicFetch(
  event: ApiEvent,
  token: string,
  path: string,
  { method = "GET", body, headers: extra = {} }: PublicCall = {},
): Promise<Response> {
  const headers = new Headers({
    accept: "application/json",
    [keyHeader(token)]: token,
    "x-forwarded-for": event.getClientAddress(),
    ...extra,
  });
  const cookie = event.request.headers.get("cookie");
  if (cookie) headers.set("cookie", cookie);
  if (body !== undefined) headers.set("content-type", "application/json");
  return fetch(new URL(path, apiUrl()), {
    method,
    headers,
    redirect: "manual",
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

/**
 * What the link opens, or null when it opens nothing: unknown, revoked or expired, the API
 * answers the same for the three, and so does this page.
 */
export async function loadView(event: ApiEvent, token: string): Promise<PublicView | null> {
  if (!isWellFormedKey(token)) return null;
  const response = await publicFetch(event, token, "/public/view");
  if (response.status === 404) {
    // A readable address the owner changed: the guest goes on to the new one
    const payload = (await response.json().catch(() => null)) as { error?: string; address?: string } | null;
    if (payload?.error === "link_moved" && isWellFormedAddress(payload.address)) {
      redirect(302, `/${payload.address}`);
    }
    return null;
  }
  // Somebody trying addresses one after the other
  if (response.status === 429) throw error(429, "rate_limited");
  if (!response.ok) throw error(503, "unavailable");
  return (await response.json()) as PublicView;
}

/**
 * The person's own gifts whose item left the list, archived or deleted, so that the page tells
 * them not to buy it. Asked with the withdraw keys of this device (never shown to the page) and
 * the account's session. Nothing to ask without either; a failure only leaves the notice out.
 */
export async function loadGone(
  event: ApiEvent,
  token: string,
  kept: { id: string; key: string }[],
  signedIn: boolean,
): Promise<GoneGift[]> {
  if (kept.length === 0 && !signedIn) return [];
  const response = await publicFetch(event, token, "/public/gifts/gone", {
    method: "POST",
    body: { gifts: kept.map(({ id, key }) => ({ id, key })) },
  });
  if (!response.ok) return [];
  return (await response.json()) as GoneGift[];
}

/** A public list, as the home page's search gives it: never anything about a gift. */
export interface PublicListEntry {
  name: string;
  ownerName: string;
  itemCount: number;
  /** Its picture (docs/list-pictures.md): the icon chosen (null: the default) or the owner's image. */
  icon?: string | null;
  image?: { small: string; medium: string } | null;
  /** The open link: /s/<token>, or its readable address /<address>. */
  path: string;
}

/** A public event to come (docs/events.md), as the home page's search finds it. */
export interface PublicEventEntry {
  name: string;
  kind: "birthday" | "christmas" | "other";
  /** YYYY-MM-DD */
  date: string;
  organizerName: string;
  /** Its open link: /s/<token>, or its readable address /<address>. */
  path: string;
}

export interface HomeData {
  me: { displayName: string } | null;
  /** The search as the API understood it; empty when it lists everything. */
  query: string;
  lists: PublicListEntry[];
  events: PublicEventEntry[];
  more: boolean;
}

/** An open link's path on this host, and nothing else: /s/<token> or /<address>. */
export const isOwnPath = (path: string) =>
  /^\/s\/[A-Za-z0-9_-]{43}$/.test(path) || isWellFormedAddress(path.slice(1));

/**
 * The home page's data: who is signed in, and the public lists (only those, whatever the search).
 * The session cookie goes along; no share token is involved.
 */
export async function loadHome(event: ApiEvent, query: string): Promise<HomeData> {
  const url = new URL("/public/home", apiUrl());
  if (query) url.searchParams.set("q", query.slice(0, 200));
  const headers = new Headers({ accept: "application/json", "x-forwarded-for": event.getClientAddress() });
  const cookie = event.request.headers.get("cookie");
  if (cookie) headers.set("cookie", cookie);
  const response = await fetch(url, { headers, redirect: "manual" });
  if (!response.ok) throw error(503, "unavailable");
  const data = (await response.json()) as HomeData;
  // Only addresses of this host: a result never sends anyone elsewhere
  return {
    ...data,
    lists: data.lists.filter((list) => isOwnPath(list.path)),
    events: (data.events ?? []).filter((one) => isOwnPath(one.path)),
  };
}

/**
 * The token of a share link the person pasted: the whole address (any host, since it may come
 * from a message) or the token alone. Null when it holds none.
 */
export function tokenFromPasted(pasted: string): string | null {
  const text = pasted.trim();
  if (isWellFormedToken(text)) return text;
  const match = /\/s\/([A-Za-z0-9_-]{43})(?:[/?#]|$)/.exec(text);
  return match?.[1] ?? null;
}

/**
 * Where to open what the person pasted or typed: a share link (/s/<token>), or a readable address,
 * whole (« wish.example.com/Noël-de-Léa ») or alone (« noel-de-lea »). Null otherwise.
 */
export function pathFromPasted(pasted: string): string | null {
  const token = tokenFromPasted(pasted);
  if (token) return `/s/${token}`;
  const text = pasted.trim();
  // The whole address, any host: its path is the readable address, as typed from a card
  const whole = /^(?:https?:\/\/)?[^/\s]+\.[^/\s]+\/([^/?#\s]+)\/?(?:[?#].*)?$/i.exec(text);
  let address: string;
  try {
    address = whole?.[1] ? normalizeAddress(decodeURIComponent(whole[1])) : text.toLowerCase();
  } catch {
    return null;
  }
  return isWellFormedAddress(address) ? `/${address}` : null;
}

/**
 * The management app's address, for « Se connecter » and « Mes listes ». adapter-node runs on
 * Node.js: the configuration is read from the environment at request time.
 */
export function appOrigin(): string | null {
  const value =
    process.env.APP_ORIGIN ?? (process.env.NODE_ENV === "production" ? "" : "http://localhost:3003");
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.origin : null;
  } catch {
    return null;
  }
}
