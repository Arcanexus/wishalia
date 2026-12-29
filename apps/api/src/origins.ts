import { schema } from "@wishalia/db";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";

import type { Tx } from "./history.js";
import { HttpError } from "./http.js";

/**
 * Where wishes come from and go on (docs/move-copy.md). A wish transferred stays on its list,
 * frozen; the new one points at it and carries its gifts, and may itself be transferred. A chain
 * only grows forwards, so walking it always ends.
 */

type WishRow = typeof schema.wishes.$inferSelect;

/** A wish whose gifts count for another one: the one it was transferred from, with its list. */
export interface Origin {
  id: string;
  listId: string;
}

/**
 * Wish id → the wishes it goes on from, nearest first; none for most wishes. Costs no query when
 * none of them carries gifts.
 */
export async function originsOf(
  tx: Tx,
  wishes: readonly Pick<WishRow, "id" | "originId" | "carriesGifts">[],
): Promise<Map<string, Origin[]>> {
  const found = new Map<string, Origin[]>();
  /** Origin id → the wishes asked about that go on from it. */
  let next = new Map<string, string[]>();
  const follow = (
    into: Map<string, string[]>,
    wish: Pick<WishRow, "originId" | "carriesGifts">,
    to: string[],
  ) => {
    if (wish.carriesGifts && wish.originId) {
      into.set(wish.originId, [...(into.get(wish.originId) ?? []), ...to]);
    }
  };
  for (const wish of wishes) follow(next, wish, [wish.id]);
  while (next.size > 0) {
    const rows = await tx
      .select({
        id: schema.wishes.id,
        listId: schema.wishes.listId,
        originId: schema.wishes.originId,
        carriesGifts: schema.wishes.carriesGifts,
      })
      .from(schema.wishes)
      .where(inArray(schema.wishes.id, [...next.keys()]));
    const further = new Map<string, string[]>();
    for (const row of rows) {
      const holders = next.get(row.id) ?? [];
      for (const holder of holders) {
        found.set(holder, [...(found.get(holder) ?? []), { id: row.id, listId: row.listId }]);
      }
      follow(further, row, holders);
    }
    next = further;
  }
  return found;
}

/**
 * Wish id → the wish it goes on with now: the last one down the chain that is not deleted. A wish
 * that goes on nowhere, or only by wishes deleted since, is not in the answer.
 */
export async function continuationsOf(tx: Tx, wishIds: readonly string[]): Promise<Map<string, WishRow>> {
  const found = new Map<string, WishRow>();
  let next = new Map<string, string[]>([...new Set(wishIds)].map((id) => [id, [id]]));
  while (next.size > 0) {
    const rows = await tx
      .select()
      .from(schema.wishes)
      .where(and(inArray(schema.wishes.originId, [...next.keys()]), eq(schema.wishes.carriesGifts, true)));
    const further = new Map<string, string[]>();
    for (const row of rows) {
      const from = next.get(row.originId ?? "") ?? [];
      if (!row.deletedAt) for (const id of from) found.set(id, row);
      further.set(row.id, from);
    }
    next = further;
  }
  return found;
}

/**
 * In a query on wishes: those transferred, which only stay on their list for the record. The whole
 * chain, as continuationsOf walks it: a wish deleted in the middle does not bring back the first.
 * Walked backwards from the live ones, once for the query and not once for each wish.
 */
export const isTransferred = sql`${schema.wishes.id} IN (
  WITH RECURSIVE "gone_on" AS (
    SELECT "origin_id" FROM "wishes" WHERE "carries_gifts" AND "deleted_at" IS NULL
    UNION
    SELECT "previous"."origin_id" FROM "wishes" AS "previous"
      JOIN "gone_on" ON "previous"."id" = "gone_on"."origin_id" WHERE "previous"."carries_gifts"
  )
  SELECT "origin_id" FROM "gone_on")`;

/** Refuses (409) to change a wish that goes on in another list: it is changed there. */
export async function refuseTransferred(tx: Tx, wishIds: readonly string[]): Promise<void> {
  if ((await continuationsOf(tx, wishIds)).size > 0) throw new HttpError(409, "goes_on_elsewhere");
}

/** Another wish of the same owner, by its list, for a link to it. */
export interface WishLink {
  itemId: string;
  listId: string;
  listName: string;
}

/**
 * What a list's page says of its wishes: which wish each was copied from (copy) or goes on from
 * (continues), while that one still exists, and with which one it goes on now. Their owner's own
 * doing, never anything of what was given.
 */
export async function wishLinksOf(
  tx: Tx,
  wishes: readonly WishRow[],
): Promise<{
  origins: Map<string, WishLink & { how: "copy" | "continues" }>;
  continuations: Map<string, WishLink>;
}> {
  const next = await continuationsOf(
    tx,
    wishes.map((wish) => wish.id),
  );
  const originIds = wishes.flatMap((wish) => (wish.originId ? [wish.originId] : []));
  const ids = [...new Set([...originIds, ...[...next.values()].map((wish) => wish.id)])];
  const rows = ids.length
    ? await tx
        .select({ itemId: schema.wishes.id, listId: schema.wishLists.id, listName: schema.wishLists.name })
        .from(schema.wishes)
        .innerJoin(schema.wishLists, eq(schema.wishLists.id, schema.wishes.listId))
        .where(and(inArray(schema.wishes.id, ids), isNull(schema.wishes.deletedAt)))
    : [];
  const byId = new Map(rows.map((row) => [row.itemId, row]));
  const origins = new Map<string, WishLink & { how: "copy" | "continues" }>();
  const continuations = new Map<string, WishLink>();
  for (const wish of wishes) {
    const origin = byId.get(wish.originId ?? "");
    if (origin) origins.set(wish.id, { ...origin, how: wish.carriesGifts ? "continues" : "copy" });
    const continuation = byId.get(next.get(wish.id)?.id ?? "");
    if (continuation) continuations.set(wish.id, continuation);
  }
  return { origins, continuations };
}
