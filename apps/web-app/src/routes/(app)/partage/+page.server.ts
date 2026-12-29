import { fail, redirect } from "@sveltejs/kit";
import { suggestAddress } from "@wishalia/domain";
import { appMessages } from "@wishalia/i18n/messages/app";

import { removeAddress, saveAddress, sendAddress } from "#lib/server/addresses.ts";
import { apiFetch, apiJson, forwardSetCookies } from "#lib/server/api.ts";
import { renewShareLink, revokeShareLink, shownOnce } from "#lib/server/share-links.ts";
import type { CreatedShareLink, List, ShareLink, WishEvent } from "#lib/types.ts";

import type { Actions, PageServerLoad } from "./$types";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const load: PageServerLoad = async (event) => {
  const [links, lists, events] = await Promise.all([
    apiJson<ShareLink[]>(event, "/manage/share-links"),
    apiJson<List[]>(event, "/manage/lists"),
    apiJson<WishEvent[]>(event, "/manage/events"),
  ]);
  // From a list or an event page: that one is chosen already
  const liste = event.url.searchParams.get("liste");
  const evenement = event.url.searchParams.get("evenement");
  const asked = evenement ? `event:${evenement}` : liste ? `list:${liste}` : null;
  const m = appMessages(event.locals.locale).share;
  // The readable address each target suggests (docs/addresses.md): its name, then the owner's
  const { me } = await event.parent();
  const names = new Map([
    ...lists.map((list) => [`list:${list.id}`, list.name] as const),
    ...events.map((wishEvent) => [`event:${wishEvent.id}`, wishEvent.name] as const),
  ]);
  const suggestions = Object.fromEntries(
    [...names].map(([target, name]) => [target, suggestAddress(name, me.displayName) ?? ""]),
  );
  // How many each list or event has, all its links together: there is a limit (docs/addresses.md)
  const usedAddresses: Record<string, number> = {};
  const uses = (target: string, count: number) =>
    (usedAddresses[target] = (usedAddresses[target] ?? 0) + count);
  for (const list of lists) uses(`list:${list.id}`, list.openAddresses.length);
  for (const one of events) uses(`event:${one.id}`, one.role === "organizer" ? one.openAddresses.length : 0);
  for (const link of links) {
    if (link.active)
      uses(link.listId ? `list:${link.listId}` : `event:${link.eventId}`, link.addresses.length);
  }
  const shared = [
    ...lists.map((list) => ({
      value: `list:${list.id}`,
      label: m.targetList(list.name),
      frozen: list.frozen,
    })),
    ...events.map((wishEvent) => ({
      value: `event:${wishEvent.id}`,
      label: m.targetEvent(wishEvent.name),
      frozen: wishEvent.over,
    })),
  ];
  // A frozen list and an event over keep the links they have, without a new one (docs/frozen-lists.md)
  const targets = shared.filter((one) => !one.frozen).map(({ value, label }) => ({ value, label }));
  return {
    links,
    suggestions,
    usedAddresses,
    publicOrigin: me.publicOrigin,
    targets,
    labels: Object.fromEntries(shared.map(({ value, label }) => [value, label])),
    preset: targets.some((one) => one.value === asked) ? asked : null,
  };
};

export const actions: Actions = {
  /**
   * A link per guest or per group. The address is shown once: only its hash is kept. Making it
   * also marks this device as the owner's, so the public view never spoils them (spec §3).
   */
  create: async (event) => {
    const form = await event.request.formData();
    const target = String(form.get("target") ?? "");
    const audience = String(form.get("audience") ?? "").trim();
    const expires = String(form.get("expires") ?? "");
    // An easy-to-type address, if the owner wants one now (docs/addresses.md)
    const address = String(form.get("address") ?? "")
      .trim()
      .slice(0, 200);
    const values = { target, audience, expires, address };
    const [scope, id = ""] = target.split(":");
    if ((scope !== "list" && scope !== "event") || !UUID.test(id)) {
      return fail(400, { create: { error: "invalid_target", ...values } });
    }
    if (!audience || audience.length > 60)
      return fail(400, { create: { error: "invalid_audience", ...values } });
    if (expires && !DATE.test(expires)) return fail(400, { create: { error: "invalid_expires", ...values } });

    const response = await apiFetch(event, "/manage/share-links", {
      method: "POST",
      body: {
        scope,
        ...(scope === "list" ? { listId: id } : { eventId: id }),
        audience,
        // The link works until the end of the chosen day
        expiresAt: expires ? `${expires}T23:59:59Z` : null,
      },
    });
    if (response.status === 401) redirect(303, "/connexion?retour=%2Fpartage");
    const payload = (await response.json().catch(() => null)) as
      (CreatedShareLink & { error?: string }) | null;
    if (!response.ok || !payload) {
      const code =
        payload?.error === "invalid_request" && expires ? "invalid_expires" : (payload?.error ?? "unknown");
      return fail(response.status, { create: { error: code, ...values } });
    }
    forwardSetCookies(event.cookies, response);
    // The easy-to-type address goes on the link just made; if it cannot, the link stays and the
    // page says why next to it
    let readable: { address: string; url: string } | null = null;
    let addressError: { error: string; typed: string; suggestions: string[] } | null = null;
    if (address) {
      const sent = await sendAddress(event, "share-links", payload.id, address);
      if (sent.ok) {
        readable = { address: sent.saved, url: new URL(`/${sent.saved}`, payload.url).toString() };
      } else {
        const { error, typed, suggestions } = sent.failure;
        addressError = { error, typed, suggestions };
      }
    }
    return { created: shownOnce(payload, readable, addressError) };
  },

  /** A new long address for a link whose own was lost; the former one stops working. */
  renew: (event) => renewShareLink(event),

  /** Final: the guest's link then answers like an unknown one. */
  revoke: (event) => revokeShareLink(event),

  /** An easy-to-type address for a link (docs/addresses.md), or another one. */
  address: (event) => saveAddress(event, "share-links"),

  /** The link keeps working by its long address only. */
  removeAddress: (event) => removeAddress(event, "share-links"),
};
