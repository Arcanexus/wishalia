import { type Database, schema } from "@wishalia/db";
import {
  addressAlternatives,
  addressProblem,
  claimAddress,
  hasAddressRoom,
  isAddressHeld,
  isWellFormedAddress,
  MAX_LIST_ADDRESSES,
  normalizeAddress,
} from "@wishalia/domain";
import { and, asc, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";

import type { Tx } from "./history.js";
import { HttpError, notFound } from "./http.js";

/**
 * The readable addresses of share links (docs/addresses.md), shared by the share links, the lists'
 * open links and the public guard. The rules themselves are pure functions of @wishalia/domain.
 */

type Db = Database | Tx;

/** Addresses an owner may try per minute: enough to find one, too few to probe the others'. */
export const ADDRESS_CHANGES_PER_MINUTE = 20;

/** What the owner sends: their words; the address is what normalizeAddress makes of them. */
export const addressInput = z
  .object({
    address: z.string().max(200),
    /** The address of the link it takes the place of; null adds one. Left out: the first one. */
    replaces: z.string().max(200).nullable().optional(),
  })
  .strict();
export type AddressInput = z.infer<typeof addressInput>;

/** Which address to remove: the one named, or all of them without a name. */
export const addressQuery = z.object({ address: z.string().max(200).optional() });

/** The address of a link on the public host: the origin, then the address. */
export const addressUrl = (publicOrigin: string, address: string) =>
  new URL(`/${address}`, publicOrigin).toString();

/** An address of a link, and that address whole. */
export interface ReadableAddress {
  address: string;
  url: string;
}

/** Link id → its current addresses, in the order they were given: the first is the one shown elsewhere. */
export async function currentAddresses(db: Db, shareLinkIds: string[]): Promise<Map<string, string[]>> {
  const addresses = new Map<string, string[]>();
  if (shareLinkIds.length === 0) return addresses;
  const rows = await db
    .select({ address: schema.shareAddresses.address, shareLinkId: schema.shareAddresses.shareLinkId })
    .from(schema.shareAddresses)
    .where(
      and(inArray(schema.shareAddresses.shareLinkId, shareLinkIds), isNull(schema.shareAddresses.releasedAt)),
    )
    .orderBy(asc(schema.shareAddresses.createdAt), asc(schema.shareAddresses.address));
  for (const row of rows) {
    addresses.set(row.shareLinkId, [...(addresses.get(row.shareLinkId) ?? []), row.address]);
  }
  return addresses;
}

/** A link's addresses as its owner reads them: the first alone, then all of them. */
export function addressFields(publicOrigin: string, addresses: string[] = []) {
  const all: ReadableAddress[] = addresses.map((address) => ({
    address,
    url: addressUrl(publicOrigin, address),
  }));
  return { address: all[0]?.address ?? null, addressUrl: all[0]?.url ?? null, addresses: all };
}

/** The first address of the link of a query's row: one row per link, however many it has. */
export const firstAddress = sql<string | null>`(
  SELECT "held"."address" FROM ${schema.shareAddresses} AS "held"
  WHERE "held"."share_link_id" = ${schema.shareLinks}."id" AND "held"."released_at" IS NULL
  ORDER BY "held"."created_at", "held"."address" LIMIT 1
)`;

/**
 * The link no longer has this address, or none of its addresses: they are held for the owner a
 * while, and lead nowhere.
 */
export async function releaseAddress(
  db: Db,
  shareLinkId: string,
  at: Date,
  address?: string,
): Promise<boolean> {
  const released = await db
    .update(schema.shareAddresses)
    .set({ releasedAt: at, replacedBy: null })
    .where(
      and(
        eq(schema.shareAddresses.shareLinkId, shareLinkId),
        isNull(schema.shareAddresses.releasedAt),
        address === undefined ? undefined : eq(schema.shareAddresses.address, address),
      ),
    )
    .returning({ address: schema.shareAddresses.address });
  return released.length > 0;
}

/** Removes the address asked, or all of them; 404 for one the link does not have. */
export async function removeAddress(
  db: Db,
  shareLinkIds: string[],
  asked: string | undefined,
  at: Date,
): Promise<void> {
  let found = false;
  for (const id of shareLinkIds) found = (await releaseAddress(db, id, at, asked)) || found;
  if (asked !== undefined && !found) throw notFound();
}

/** A link that gets addresses, with the list or the event it opens: what the limit is counted on. */
export interface AddressedLink {
  id: string;
  ownerId: string;
  listId: string | null;
  eventId: string | null;
}

/**
 * The current addresses of every link of the owner to the same list or event, in their order. The
 * list or event is locked first: two additions at once never both take the last room. An expired or
 * revoked link counts for nothing, since its owner no longer sees it among the active ones.
 */
async function addressesOfTarget(tx: Tx, link: AddressedLink, at: Date): Promise<string[]> {
  if (link.listId) {
    await tx
      .select({ id: schema.wishLists.id })
      .from(schema.wishLists)
      .where(eq(schema.wishLists.id, link.listId))
      .for("update");
  } else if (link.eventId) {
    await tx
      .select({ id: schema.events.id })
      .from(schema.events)
      .where(eq(schema.events.id, link.eventId))
      .for("update");
  }
  const rows = await tx
    .select({ address: schema.shareAddresses.address })
    .from(schema.shareAddresses)
    .innerJoin(schema.shareLinks, eq(schema.shareLinks.id, schema.shareAddresses.shareLinkId))
    .where(
      and(
        link.listId
          ? eq(schema.shareLinks.listId, link.listId)
          : eq(schema.shareLinks.eventId, link.eventId ?? ""),
        eq(schema.shareLinks.ownerId, link.ownerId),
        isNull(schema.shareLinks.revokedAt),
        or(isNull(schema.shareLinks.expiresAt), gt(schema.shareLinks.expiresAt, at)),
        isNull(schema.shareAddresses.releasedAt),
      ),
    )
    .orderBy(asc(schema.shareAddresses.createdAt), asc(schema.shareAddresses.address));
  return rows.map((row) => row.address);
}

/**
 * A list or an event public again gets its open link's addresses back (docs/addresses.md): those
 * past the limit, when its other links took the room meanwhile, are given up, the latest first.
 */
export async function restoreAddresses(
  tx: Tx,
  link: AddressedLink,
  formerLinkIds: string[],
  at: Date,
): Promise<void> {
  if (formerLinkIds.length === 0) return;
  await tx
    .update(schema.shareAddresses)
    .set({ shareLinkId: link.id })
    .where(
      and(
        inArray(schema.shareAddresses.shareLinkId, formerLinkIds),
        isNull(schema.shareAddresses.releasedAt),
      ),
    );
  const own = (await currentAddresses(tx, [link.id])).get(link.id) ?? [];
  if (own.length === 0) return;
  let over = (await addressesOfTarget(tx, link, at)).length - MAX_LIST_ADDRESSES;
  for (const address of own.reverse()) {
    if (over <= 0) return;
    await releaseAddress(tx, link.id, at, address);
    over -= 1;
  }
}

/**
 * Gives a link the address the owner typed, in a transaction. 400 when it is not one an address
 * can be (`address_invalid`, with the reason); 409 `address_taken` when somebody else has it, with
 * free ones to offer; 409 `too_many_addresses` when its list or event has as many as it may.
 *
 * `replaces` is the link's address whose place it takes, released and leading to the new one; null
 * adds the address to those the link has. Left out, it takes the place of the first one, if any.
 */
export async function setAddress(
  tx: Tx,
  link: AddressedLink,
  { address: typed, replaces }: AddressInput,
  at: Date,
): Promise<string> {
  const address = normalizeAddress(typed);
  const problem = addressProblem(address);
  if (problem) throw new HttpError(400, "address_invalid", { reason: problem, address });
  const all = await addressesOfTarget(tx, link, at);
  const own = await tx
    .select()
    .from(schema.shareAddresses)
    .where(and(eq(schema.shareAddresses.shareLinkId, link.id), isNull(schema.shareAddresses.releasedAt)))
    .orderBy(asc(schema.shareAddresses.createdAt), asc(schema.shareAddresses.address));
  const former = replaces === undefined ? own[0] : own.find((row) => row.address === replaces);
  if (replaces && !former) throw notFound();
  // Taken by the row's lock: two owners asking for the same address at once never both get it
  const [held] = await tx
    .select()
    .from(schema.shareAddresses)
    .where(eq(schema.shareAddresses.address, address))
    .for("update");
  const claim = claimAddress(held ?? null, { ownerId: link.ownerId, shareLinkId: link.id }, at);
  if (claim === "same") return address;
  if (claim === "taken") {
    throw new HttpError(409, "address_taken", { address, suggestions: await freeAmong(tx, address, at) });
  }
  // One that takes another's place, or comes from another link of the same list, adds none
  if (!former && !all.includes(address) && !hasAddressRoom(all.length)) {
    throw new HttpError(409, "too_many_addresses", { max: MAX_LIST_ADDRESSES });
  }
  // It keeps the place of the one it replaces: the first stays the one the home page gives
  const createdAt = former?.createdAt ?? at;
  if (held) {
    // Its former link (another of the owner's, or anyone's after the hold) loses it
    await tx
      .update(schema.shareAddresses)
      .set({ ownerId: link.ownerId, shareLinkId: link.id, createdAt, releasedAt: null, replacedBy: null })
      .where(eq(schema.shareAddresses.address, address));
  } else {
    const inserted = await tx
      .insert(schema.shareAddresses)
      .values({ address, ownerId: link.ownerId, shareLinkId: link.id, createdAt })
      .onConflictDoNothing()
      .returning({ address: schema.shareAddresses.address });
    // Somebody took it between the lookup and now
    if (inserted.length === 0) {
      throw new HttpError(409, "address_taken", { address, suggestions: await freeAmong(tx, address, at) });
    }
  }
  if (former) {
    // Those it had replaced itself now lead to the new one too
    await tx
      .update(schema.shareAddresses)
      .set({ replacedBy: address })
      .where(
        and(
          eq(schema.shareAddresses.ownerId, link.ownerId),
          eq(schema.shareAddresses.replacedBy, former.address),
        ),
      );
    await tx
      .update(schema.shareAddresses)
      .set({ releasedAt: at, replacedBy: address })
      .where(eq(schema.shareAddresses.address, former.address));
  }
  return address;
}

/** A few addresses close to a taken one that nobody holds, to offer instead. */
async function freeAmong(db: Db, address: string, at: Date): Promise<string[]> {
  const candidates = addressAlternatives(address, 8);
  const rows = await db
    .select()
    .from(schema.shareAddresses)
    .where(inArray(schema.shareAddresses.address, candidates));
  const held = new Map(rows.map((row) => [row.address, row]));
  return candidates
    .filter((candidate) => {
      const row = held.get(candidate);
      return !row || claimAddress(row, { ownerId: "", shareLinkId: "" }, at) === "free";
    })
    .slice(0, 3);
}

export type ResolvedAddress =
  | { kind: "link"; link: typeof schema.shareLinks.$inferSelect }
  /** A former address, that another took the place of: the guests go there. */
  | { kind: "moved"; address: string };

/**
 * What an address on the public host opens: its link, or the address that took its place while
 * it is held. Null for anything else, and the guard answers like for an unknown token.
 */
export async function resolveAddress(
  db: Database,
  value: unknown,
  now: Date,
): Promise<ResolvedAddress | null> {
  if (!isWellFormedAddress(value)) return null;
  const [row] = await db
    .select({ held: schema.shareAddresses, link: schema.shareLinks })
    .from(schema.shareAddresses)
    .innerJoin(schema.shareLinks, eq(schema.shareLinks.id, schema.shareAddresses.shareLinkId))
    .where(eq(schema.shareAddresses.address, value));
  if (!row) return null;
  if (row.held.releasedAt === null) return { kind: "link", link: row.link };
  if (!isAddressHeld(row.held.releasedAt, now)) return null;
  if (!row.held.replacedBy) return null;
  const [next] = await db
    .select({ address: schema.shareAddresses.address })
    .from(schema.shareAddresses)
    .where(
      and(
        eq(schema.shareAddresses.address, row.held.replacedBy),
        eq(schema.shareAddresses.ownerId, row.held.ownerId),
        isNull(schema.shareAddresses.releasedAt),
      ),
    );
  return next ? { kind: "moved", address: next.address } : null;
}
