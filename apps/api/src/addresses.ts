import { type Database, schema } from "@wishalia/db";
import {
  addressAlternatives,
  addressProblem,
  claimAddress,
  isAddressHeld,
  isWellFormedAddress,
  normalizeAddress,
} from "@wishalia/domain";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";

import type { Tx } from "./history.js";
import { HttpError } from "./http.js";

/**
 * The readable addresses of share links (docs/addresses.md), shared by the share links, the lists'
 * open links and the public guard. The rules themselves are pure functions of @wishalia/domain.
 */

type Db = Database | Tx;

/** Addresses an owner may try per minute: enough to find one, too few to probe the others'. */
export const ADDRESS_CHANGES_PER_MINUTE = 20;

/** What the owner sends: their words; the address is what normalizeAddress makes of them. */
export const addressInput = z.object({ address: z.string().max(200) }).strict();

/** The address of a link on the public host: the origin, then the address. */
export const addressUrl = (publicOrigin: string, address: string) =>
  new URL(`/${address}`, publicOrigin).toString();

/** Link id → its current address, for those that have one. */
export async function currentAddresses(db: Db, shareLinkIds: string[]): Promise<Map<string, string>> {
  const addresses = new Map<string, string>();
  if (shareLinkIds.length === 0) return addresses;
  const rows = await db
    .select({ address: schema.shareAddresses.address, shareLinkId: schema.shareAddresses.shareLinkId })
    .from(schema.shareAddresses)
    .where(
      and(inArray(schema.shareAddresses.shareLinkId, shareLinkIds), isNull(schema.shareAddresses.releasedAt)),
    );
  for (const row of rows) addresses.set(row.shareLinkId, row.address);
  return addresses;
}

/** The link no longer has its address: it is held for the owner, and leads to the next one. */
export async function releaseAddress(db: Db, shareLinkId: string, at: Date): Promise<void> {
  await db
    .update(schema.shareAddresses)
    .set({ releasedAt: at })
    .where(and(eq(schema.shareAddresses.shareLinkId, shareLinkId), isNull(schema.shareAddresses.releasedAt)));
}

/**
 * Gives a link the address the owner typed, in a transaction. 400 when it is not one an address
 * can be (`address_invalid`, with the reason); 409 `address_taken` when somebody else has it, with
 * free ones to offer. The link's previous address is released, and leads to the new one.
 */
export async function setAddress(
  tx: Tx,
  link: { id: string; ownerId: string },
  typed: string,
  at: Date,
): Promise<string> {
  const address = normalizeAddress(typed);
  const problem = addressProblem(address);
  if (problem) throw new HttpError(400, "address_invalid", { reason: problem, address });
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
  await releaseAddress(tx, link.id, at);
  if (held) {
    // Its former link (another of the owner's, or anyone's after the hold) loses it
    await tx
      .update(schema.shareAddresses)
      .set({ ownerId: link.ownerId, shareLinkId: link.id, createdAt: at, releasedAt: null })
      .where(eq(schema.shareAddresses.address, address));
  } else {
    const inserted = await tx
      .insert(schema.shareAddresses)
      .values({ address, ownerId: link.ownerId, shareLinkId: link.id, createdAt: at })
      .onConflictDoNothing()
      .returning({ address: schema.shareAddresses.address });
    // Somebody took it between the lookup and now
    if (inserted.length === 0) {
      throw new HttpError(409, "address_taken", { address, suggestions: await freeAmong(tx, address, at) });
    }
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
  /** A former address of a link that has another now: the guests go there. */
  | { kind: "moved"; address: string };

/**
 * What an address on the public host opens: its link, or the link's new address while the old one
 * is held. Null for anything else, and the guard answers like for an unknown token.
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
  const current = (await currentAddresses(db, [row.link.id])).get(row.link.id);
  return current ? { kind: "moved", address: current } : null;
}
