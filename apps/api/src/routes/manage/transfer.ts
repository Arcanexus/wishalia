import { schema } from "@wishalia/db";
import { volumesToTransfer } from "@wishalia/domain";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";

import { insertCopies, prepareCopies, type ToCopy } from "../../copies.js";
import { frozenBy } from "../../frozen.js";
import type { Tx } from "../../history.js";
import { first, HttpError, notFound, parse, userId } from "../../http.js";
import { imagesOf, removeInBackground } from "../../images.js";
import { createList, newListInput } from "../../new-list.js";
import { continuationsOf } from "../../origins.js";
import type { ManageDeps } from "./index.js";
import { targetList, volumesOf } from "./items.js";
import { ownerItem } from "./serialize.js";

/** The most wishes that go to another list at once. */
export const MAX_TRANSFERRED = 200;

/** The list a wish is copied to (docs/move-copy.md): another one, or its own. */
export const copyInput = z.object({ listId: z.uuid() }).strict();

/** Wishes that go to a list, together: one the owner has, or a new one (docs/move-copy.md). */
export const transferInput = z
  .object({
    itemIds: z.array(z.uuid()).min(1).max(MAX_TRANSFERRED),
    /** move: they go on there, with what was given; copy: the same wishes again, nothing given. */
    how: z.enum(["move", "copy"]),
    listId: z.uuid().optional(),
    newList: newListInput.optional(),
  })
  .strict()
  .refine((input) => (input.listId === undefined) !== (input.newList === undefined), {
    path: ["listId"],
    message: "listId or newList, one of them",
  });

const itemParams = z.object({ itemId: z.uuid() });

type WishRow = typeof schema.wishes.$inferSelect;

/** Where wishes go: a list of the owner, or a new one. */
type Target = { listId: string } | { newList: z.output<typeof newListInput> };

/** What to do with the wishes asked for: those made again on the target list, those already there. */
interface Plan {
  asked: WishRow[];
  copies: ToCopy[];
}

/** Wishes of the owner that are not deleted, by id. */
async function wishesById(tx: Tx, ownerId: string, ids: string[]): Promise<Map<string, WishRow>> {
  if (ids.length === 0) return new Map();
  const rows = await tx
    .select({ wish: schema.wishes })
    .from(schema.wishes)
    .innerJoin(schema.wishLists, eq(schema.wishLists.id, schema.wishes.listId))
    .where(
      and(
        inArray(schema.wishes.id, ids),
        eq(schema.wishLists.ownerId, ownerId),
        isNull(schema.wishes.deletedAt),
      ),
    );
  return new Map(rows.map(({ wish }) => [wish.id, wish]));
}

/**
 * The wishes asked for, in their order, each once; 404 when one is not the owner's. A volume whose
 * series goes too goes with it. To transfer, a wish that already goes on elsewhere stands for the
 * one it goes on with: it may go further as often as its owner wants, and what was given to it
 * still counts once.
 */
async function askedWishes(
  tx: Tx,
  ownerId: string,
  itemIds: string[],
  how: "move" | "copy",
): Promise<WishRow[]> {
  const ids = [...new Set(itemIds)];
  const found = await wishesById(tx, ownerId, ids);
  if (found.size !== ids.length) throw notFound();
  if (how === "move") {
    const goesOn = await continuationsOf(tx, ids);
    const next = await wishesById(
      tx,
      ownerId,
      [...goesOn.values()].map((wish) => wish.id),
    );
    for (const [id, { id: nextId }] of goesOn) {
      const current = next.get(nextId);
      if (current) found.set(id, current);
    }
  }
  const asked = new Map([...found.values()].map((wish) => [wish.id, wish]));
  const inOrder = new Set(ids.flatMap((id) => found.get(id)?.id ?? []));
  return [...inOrder].flatMap((id) => {
    const wish = asked.get(id);
    return wish && !(wish.parentId && asked.has(wish.parentId)) ? [wish] : [];
  });
}

/**
 * The events a wish was chosen for go on with it, but those already over: its gifts of that day
 * stay with the one kept for the record.
 */
async function takeEventsAlong(tx: Tx, newIds: ReadonlyMap<string, string>, at: Date): Promise<void> {
  if (newIds.size === 0) return;
  const chosen = await tx
    .select({
      eventId: schema.eventWishes.eventId,
      wishId: schema.eventWishes.wishId,
      date: schema.events.date,
    })
    .from(schema.eventWishes)
    .innerJoin(schema.events, eq(schema.events.id, schema.eventWishes.eventId))
    .where(inArray(schema.eventWishes.wishId, [...newIds.keys()]));
  for (const { eventId, wishId, date } of chosen) {
    const next = newIds.get(wishId);
    if (!next || frozenBy({ date }, at)) continue;
    await tx
      .update(schema.eventWishes)
      .set({ wishId: next })
      .where(and(eq(schema.eventWishes.eventId, eventId), eq(schema.eventWishes.wishId, wishId)));
  }
}

/**
 * Copying wishes, and transferring them (docs/move-copy.md, docs/frozen-lists.md): one or several,
 * to a list the owner has or to a new one. No answer ever depends on what was given.
 */
export function createTransfers({ db, now, images }: Pick<ManageDeps, "db" | "now" | "images">) {
  /** Runs the plan: the files first, then every row in one transaction, or nothing at all. */
  async function send(request: FastifyRequest, ownerId: string, plan: Plan, target: Target) {
    const at = now();
    const prepared = await prepareCopies(db, images, plan.copies, request.log);
    try {
      return await db.transaction(async (tx) => {
        const list =
          "listId" in target
            ? { id: await targetList(tx, ownerId, target.listId, request.locale, at) }
            : (await createList(tx, ownerId, target.newList, at)).list;
        // Still there, and none of them sent on meanwhile: their rows wait for one another
        const sources = plan.copies.flatMap((copy) => [copy.wish, ...copy.volumes]);
        if (sources.length > 0) {
          const locked = await tx
            .select({ id: schema.wishes.id, deletedAt: schema.wishes.deletedAt })
            .from(schema.wishes)
            .where(
              inArray(
                schema.wishes.id,
                sources.map((wish) => wish.id),
              ),
            )
            .orderBy(schema.wishes.id)
            .for("update");
          if (locked.some((row) => row.deletedAt)) throw notFound();
          const carried = plan.copies.filter((copy) => copy.carries);
          const continued = await continuationsOf(
            tx,
            carried.flatMap((copy) => [copy.wish.id, ...copy.volumes.map((volume) => volume.id)]),
          );
          if (continued.size > 0) throw new HttpError(409, "changed_meanwhile");
        }

        // First in the list, in the order they were asked for
        const [top] = await tx
          .select({ position: sql<number | null>`min(${schema.wishes.position})` })
          .from(schema.wishes)
          .where(and(eq(schema.wishes.listId, list.id), isNull(schema.wishes.parentId)));
        const start = top?.position == null ? 0 : Number(top.position) - plan.asked.length;
        const places = new Map(plan.asked.map((wish, index) => [wish.id, start + index]));
        const positionOf = (wishId: string) => places.get(wishId) ?? 0;

        const copied = await insertCopies(tx, plan.copies, prepared, {
          ownerId,
          listId: list.id,
          positionOf,
          at,
        });
        await takeEventsAlong(
          tx,
          new Map(
            plan.copies
              .filter((copy) => copy.carries)
              .map((copy) => [copy.wish.id, prepared.newIds.get(copy.wish.id) ?? ""]),
          ),
          at,
        );
        const newOf = new Map(plan.copies.map((copy) => [copy.wish.id, prepared.newIds.get(copy.wish.id)]));
        const byId = new Map([...plan.asked, ...copied].map((wish) => [wish.id, wish]));
        return {
          listId: list.id,
          items: plan.asked.flatMap((wish) => byId.get(newOf.get(wish.id) ?? wish.id) ?? []),
        };
      });
    } catch (error) {
      // Nothing was written: the files copied for it go
      void removeInBackground(
        images,
        prepared.images.map((image) => image.key),
        request.log,
      );
      throw error;
    }
  }

  const described = async (rows: WishRow[]) => {
    const pictures = await imagesOf(db, images, rows);
    return rows.map((row) => ownerItem(row, pictures.get(row.id) ?? null));
  };

  /** A copy with every volume, received ones too: what describes the wish, nothing given. */
  const copyOf = async (tx: Tx, wish: WishRow): Promise<ToCopy> => ({
    wish,
    volumes: wish.kind === "series" ? await volumesOf(tx, [wish.id]) : [],
    carries: false,
  });

  /**
   * Transfers wishes to a list, all of them or none. Each one goes on there, with what was given
   * to it, and stays where it was, frozen, for the record; one already on that list stays as it
   * is. Any wish but an archived one, received or given in full too: refusing would tell of a gift.
   */
  async function move(request: FastifyRequest, ownerId: string, itemIds: string[], target: Target) {
    const asked = await askedWishes(db, ownerId, itemIds, "move");
    // Refused before any file is copied
    if ("listId" in target) await targetList(db, ownerId, target.listId, request.locale, now());
    const leaving = asked.filter((wish) => !("listId" in target) || wish.listId !== target.listId);
    const volumes = await volumesOf(
      db,
      leaving.filter((wish) => wish.kind === "series").map((wish) => wish.id),
    );
    const continued = await continuationsOf(
      db,
      volumes.map((volume) => volume.id),
    );
    const copies = leaving.map((wish): ToCopy => {
      if (wish.status === "archived") throw new HttpError(409, "not_open", { itemId: wish.id });
      const own = volumes.filter((volume) => volume.parentId === wish.id);
      const along = volumesToTransfer(own, new Set(continued.keys()));
      if (own.length > 0 && along.length === 0) {
        throw new HttpError(409, "nothing_to_transfer", { itemId: wish.id });
      }
      return { wish, volumes: along, carries: true };
    });
    const sent = await send(request, ownerId, { asked, copies }, target);
    return { listId: sent.listId, items: await described(sent.items) };
  }

  /** Copies wishes to a list, theirs or another: never what was given to them. */
  async function copy(request: FastifyRequest, ownerId: string, itemIds: string[], target: Target) {
    const asked = await askedWishes(db, ownerId, itemIds, "copy");
    if ("listId" in target) await targetList(db, ownerId, target.listId, request.locale, now());
    const copies: ToCopy[] = [];
    for (const wish of asked) copies.push(await copyOf(db, wish));
    const sent = await send(request, ownerId, { asked, copies }, target);
    return { listId: sent.listId, items: await described(sent.items) };
  }

  return { move, copy };
}

export const transferRoutes: FastifyPluginAsync<ManageDeps> = async (app, deps) => {
  const transfers = createTransfers(deps);

  /**
   * Copies a wish to a list (docs/move-copy.md), the same one or another: what describes it (words,
   * link, price, kind, its images, a series' volumes), never what was given to it. The copy comes
   * first in the list and is in no event. The answer is the same whatever was given (anti-spoil).
   */
  app.post("/items/:itemId/copy", async (request, reply) => {
    const { itemId } = parse(itemParams, request.params);
    const { listId } = parse(copyInput, request.body);
    const { items } = await transfers.copy(request, userId(request), [itemId], { listId });
    return reply.status(201).send(first(items));
  });

  /** Sends wishes to a list, there or new, all of them or none: transferred, or copied. */
  app.post("/items/transfer", async (request, reply) => {
    const { itemIds, how, listId, newList } = parse(transferInput, request.body);
    const target = listId ? { listId } : { newList: newList ?? { name: "" } };
    const act = how === "copy" ? transfers.copy : transfers.move;
    return reply.status(201).send(await act(request, userId(request), itemIds, target));
  });
};
