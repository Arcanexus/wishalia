/**
 * « Mes participations » (docs/participations.md): the gifts a person made, signed in, on the lists
 * of others, gathered by the link they came through, for the home page of the management app.
 *
 * Anti-spoil: only the person's own gifts, and never one on a list they own. A list owner cannot
 * give to their own items, but a list can change hands only through its owner, so the rule holds
 * here too: whatever the rows say, nothing of their own lists reaches them.
 */

/** One of the person's active gifts, as the database gives it. */
export interface ParticipationRow {
  contributionId: string;
  /** The link it came through; null for an old gift whose link is unknown. */
  linkId: string | null;
  /** Whether that link still opens something (not revoked, not expired). */
  linkActive: boolean;
  /** An event link shows the lists of several people; a list link one list. */
  linkScope: "list" | "event";
  eventName: string | null;
  listId: string;
  listName: string;
  listOwnerId: string;
  ownerName: string;
  itemId: string;
  itemTitle: string;
  amountCents: number | null;
  units: number | null;
  at: Date;
}

/** What the person gave to one wish: their pledges on it added up. */
export interface ParticipationGift {
  /** Their most recent gift on it. */
  id: string;
  itemId: string;
  title: string;
  /** The list of the gift, shown when the link opens an event (several lists). */
  listName: string;
  amountCents: number | null;
  units: number | null;
  at: Date;
}

export interface Participation {
  /** The link's id, or `list:<id>` for gifts whose link is unknown. */
  key: string;
  linkId: string | null;
  /** Whether the link can still be opened from the app. */
  open: boolean;
  kind: "list" | "event";
  /** The list's name, or the event's for an event link. */
  name: string;
  /** The list whose picture shows (a list link), null for an event. */
  listId: string | null;
  /** Whose wishes these are, without repeats, in the order of the gifts. */
  owners: string[];
  /** The most recent gift: the most recent participation comes first. */
  lastAt: Date;
  gifts: ParticipationGift[];
}

/** The person's gifts on the lists of others, by link, the most recent first. */
export function participationsOf(viewerId: string, rows: readonly ParticipationRow[]): Participation[] {
  const groups = new Map<string, Participation>();
  const recentFirst = [...rows].sort((a, b) => b.at.getTime() - a.at.getTime());
  for (const row of recentFirst) {
    if (row.listOwnerId === viewerId) continue;
    const event = row.linkScope === "event" && row.linkId !== null;
    const key = row.linkId ?? `list:${row.listId}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        linkId: row.linkId,
        open: row.linkId !== null && row.linkActive,
        kind: event ? "event" : "list",
        name: event ? (row.eventName ?? row.listName) : row.listName,
        listId: event ? null : row.listId,
        owners: [],
        lastAt: row.at,
        gifts: [],
      };
      groups.set(key, group);
    }
    if (!group.owners.includes(row.ownerName)) group.owners.push(row.ownerName);
    // Two pledges on one wish read as one: « 50 € », not « 40 € » and « 10 € »
    const same = group.gifts.find(
      (gift) => gift.itemId === row.itemId && (gift.amountCents === null) === (row.amountCents === null),
    );
    if (same) {
      if (same.amountCents !== null) same.amountCents += row.amountCents ?? 0;
      if (same.units !== null) same.units += row.units ?? 0;
      continue;
    }
    group.gifts.push({
      id: row.contributionId,
      itemId: row.itemId,
      title: row.itemTitle,
      listName: row.listName,
      amountCents: row.amountCents,
      units: row.units,
      at: row.at,
    });
  }
  return [...groups.values()];
}

/**
 * The key that opens a link again from « Mes participations », in place of its token (which only
 * its hash keeps): `p.<link id>`. It is no secret: the public API opens it only for a signed-in
 * person with an active gift through that link, who had its token once. Neither a token (43
 * characters, no dot) nor an address (no dot), so the three never meet.
 */
export const participationKey = (linkId: string) => `p.${linkId}`;

const KEY = /^p\.([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

/** The link id of a participation key, or null when it is not one. */
export function linkOfParticipationKey(value: unknown): string | null {
  return typeof value === "string" ? (KEY.exec(value)?.[1] ?? null) : null;
}
