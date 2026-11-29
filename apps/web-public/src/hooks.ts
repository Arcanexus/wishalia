import type { Reroute } from "@sveltejs/kit/hooks";
import { isWellFormedAddress } from "@wishalia/domain";

/**
 * A readable address (docs/addresses.md), « /noel-de-lea », is the page of its link: served by
 * /s/[token] without a redirect, so that the guest keeps the address they typed. The host's own
 * pages are reserved words, never addresses (RESERVED_ADDRESSES of @wishalia/domain).
 */
export const reroute: Reroute = ({ url }) => {
  const match = /^\/([^/]+)(\/suivi)?\/?$/.exec(url.pathname);
  if (match?.[1] && isWellFormedAddress(match[1])) return `/s/${match[1]}${match[2] ?? ""}`;
};
