import { type Database, schema } from "@wishalia/db";
import { cents, fundingSummary, volumesToTransfer } from "@wishalia/domain";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";

import { insertCopies, prepareCopies, type ToCopy } from "../../copies.js";
import { frozenBy } from "../../frozen.js";
import { type HistoryEntry, recordHistory, type Tx } from "../../history.js";
import { HttpError, notFound, parse, userId } from "../../http.js";
import { imagesOf, removeInBackground } from "../../images.js";
import { createList, newListInput } from "../../new-list.js";
import { continuationsOf } from "../../origins.js";
import { historiesOf } from "./histories.js";
import type { ManageDeps } from "./index.js";
import { ownedItem, targetList, volumesOf } from "./items.js";
import { ownerItem } from "./serialize.js";

/** The most wishes that go to another list at once. */
export const MAX_TRANSFERRED = 200;

/** The list a wish is copied to (docs/move-copy.md): another one, or its own. */
export const copyInput = z.object({ listId: z.uuid() }).strict();

/** Wishes that go to a list, together: one the owner has, or a new one (docs/move-copy.md). */
export const transferInput = z
  .object({
    itemIds: z.array(z.uuid()).min(1).max(MAX_TRANSFERRED),
    /** move: with everything given to them; copy: the same wishes again, nothing given. */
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

/** A wish asked for, and whether the list it is on is frozen. */
interface Asked {
  wish: WishRow;
  frozen: boolean;
}

/** What to do with the wishes asked for: those made again on the target list, those that move. */
interface Plan {
  asked: WishRow[];
  copies: ToCopy[];
  moved: WishRow[];
}

/** Wishes of the owner that are not deleted, by id, each with whether its list is frozen. */
async function wishesById(tx: Tx, ownerId: string, ids: string[], at: Date): Promise<Map<string, Asked>> {
  if (ids.length === 0) return new Map();
  const rows = await tx
    .select({ wish: schema.wishes, date: schema.events.date })
    .from(schema.wishes)
    .innerJoin(schema.wishLists, eq(schema.wishLists.id, schema.wishes.listId))
    .leftJoin(schema.events, eq(schema.events.id, schema.wishLists.eventId))
    .where(
      and(
        inArray(schema.wishes.id, ids),
        eq(schema.wishLists.ownerId, ownerId),
        isNull(schema.wishes.deletedAt),
      ),
    );
  return new Map(
    rows.map(({ wish, date }) => [wish.id, { wish, frozen: frozenBy(date === null ? null : { date }, at) }]),
  );
}

/**
 * The wishes asked for, in their order, each once; 404 when one is not the owner's. A volume whose
 * series goes too goes with it. To move, a wish of a frozen list that already goes on elsewhere
 * stands for the one it goes on with: it may go further as often as its owner wants, and what was
 * given to it still counts once.
 */
async function askedWishes(
  tx: Tx,
  ownerId: string,
  itemIds: string[],
  how: "move" | "copy",
  at: Date,
): Promise<Asked[]> {
  const ids = [...new Set(itemIds)];
  const found = await wishesById(tx, ownerId, ids, at);
  if (found.size !== ids.length) throw notFound();
  if (how === "move") {
    const goesOn = await continuationsOf(tx, ids);
    const next = await wishesById(
      tx,
      ownerId,
      [...goesOn.values()].map((wish) => wish.id),
      at,
    );
    for (const [id, { id: nextId }] of goesOn) {
      const current = next.get(nextId);
      if (current) found.set(id, current);
    }
  }
  const asked = new Map([...found.values()].map((one) => [one.wish.id, one]));
  const inOrder = new Set(ids.flatMap((id) => found.get(id)?.wish.id ?? []));
  return [...inOrder].flatMap((id) => {
    const one = asked.get(id);
    return one && !(one.wish.parentId && asked.has(one.wish.parentId)) ? [one] : [];
  });
}

/** The volumes whose gifts, as far as their owner may see them, are all there. */
async function knownComplete(
  db: Database,
  ownerId: string,
  volumes: readonly WishRow[],
  at: Date,
): Promise<Set<string>> {
  if (volumes.length === 0) return new Set();
  // Through the single rule (canSeeHistoryEntry): a gift still secret says nothing here
  const histories = await historiesOf(
    db,
    ownerId,
    volumes.map((volume) => volume.id),
    { at, sealed: true },
  );
  return new Set(
    volumes
      .filter((volume) => {
        const entries = histories.get(volume.id) ?? [];
        const gone = new Set(
          entries
            .filter((entry) => entry.type === "contribution_withdrawn")
            .map((entry) => entry.payload.contributionId),
        );
        const given = entries.filter(
          (entry) =>
            (entry.type === "reserved" || entry.type === "contribution_added") &&
            !gone.has(entry.payload.contributionId),
        );
        const amount = (value: unknown) => (typeof value === "number" ? cents(value) : null);
        const summary = fundingSummary(
          {
            kind: volume.kind,
            repeatable: volume.repeatable,
            targetCents: amount(volume.targetCents),
            quantity: volume.quantity,
            priceCents: amount(volume.priceCents),
          },
          given.map((entry) => ({
            eventId: typeof entry.payload.eventId === "string" ? entry.payload.eventId : null,
            status: "active" as const,
            amountCents: amount(entry.payload.amountCents),
            units: typeof entry.payload.units === "number" ? entry.payload.units : null,
          })),
        );
        // Given again at every occasion: never done with
        return !volume.repeatable && summary.state === "complete";
      })
      .map((volume) => volume.id),
  );
}

/** Moves a wish of a list that still changes, with everything it has: its row goes, as it is. */
async function moveWish(
  tx: Tx,
  wish: WishRow,
  target: { ownerId: string; listId: string; position: number; at: Date },
) {
  const { ownerId, listId, position, at } = target;
  const volumes = wish.kind === "series" ? await volumesOf(tx, [wish.id]) : [];
  await tx
    .update(schema.wishes)
    .set({ listId, position, parentId: null, updatedAt: at })
    .where(eq(schema.wishes.id, wish.id));
  if (volumes.length > 0) {
    await tx
      .update(schema.wishes)
      .set({ listId, updatedAt: at })
      .where(
        inArray(
          schema.wishes.id,
          volumes.map((volume) => volume.id),
        ),
      );
  }
  const visibility = "owner" as const;
  const entries: HistoryEntry[] = [wish, ...volumes].map((row) => ({
    wishId: row.id,
    type: "moved",
    actorId: ownerId,
    payload: { from: wish.listId, to: listId },
    visibility,
  }));
  if (wish.parentId) {
    // Gone alone to another list: out of its series
    const payload = { seriesId: wish.parentId };
    entries.unshift({ wishId: wish.id, type: "ungrouped", actorId: ownerId, payload, visibility });
  }
  await recordHistory(tx, entries);
}

/**
 * Copying wishes, and sending them to another list (docs/move-copy.md, docs/frozen-lists.md): one
 * or several, to a list the owner has or to a new one. No answer ever depends on what was given.
 */
export const transferRoutes: FastifyPluginAsync<ManageDeps> = async (app, { db, now, images }) => {
  /** Runs the plan: the files first, then every row in one transaction, or nothing at all. */
  async function send(
    request: FastifyRequest,
    ownerId: string,
    plan: Plan,
    target: { listId: string } | { newList: z.output<typeof newListInput> },
  ) {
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
        const moved = plan.moved.filter((wish) => wish.listId !== list.id);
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
        for (const wish of moved) {
          await ownedItem(tx, ownerId, wish.id);
          await moveWish(tx, wish, { ownerId, listId: list.id, position: positionOf(wish.id), at });
        }
        const movedIds = plan.moved.map((wish) => wish.id);
        const kept = movedIds.length
          ? await tx.select().from(schema.wishes).where(inArray(schema.wishes.id, movedIds))
          : [];
        const newOf = new Map(plan.copies.map((copy) => [copy.wish.id, prepared.newIds.get(copy.wish.id)]));
        const byId = new Map([...copied, ...kept].map((wish) => [wish.id, wish]));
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
   * Copies a wish to a list (docs/move-copy.md), the same one or another: what describes it (words,
   * link, price, kind, its images, a series' volumes), never what was given to it. The copy comes
   * first in the list and is in no event. The answer is the same whatever was given (anti-spoil).
   */
  app.post("/items/:itemId/copy", async (request, reply) => {
    const { itemId } = parse(itemParams, request.params);
    const { listId } = parse(copyInput, request.body);
    const ownerId = userId(request);
    const wish = await ownedItem(db, ownerId, itemId);
    await targetList(db, ownerId, listId, request.locale, now());
    const plan = { asked: [wish], copies: [await copyOf(db, wish)], moved: [] };
    const { items } = await send(request, ownerId, plan, { listId });
    const [copy] = await described(items);
    return reply.status(201).send(copy);
  });

  /**
   * Sends wishes to a list, all of them or none (docs/move-copy.md). Moved from a list that still
   * changes, they leave it. From a frozen list (docs/frozen-lists.md), they stay there as they are
   * and go on in the other list, with what was already given: only the wishes still open, and
   * for a series its volumes still to be received. Asked again, the wish goes further from where it
   * is now.
   */
  app.post("/items/transfer", async (request, reply) => {
    const { itemIds, how, listId, newList } = parse(transferInput, request.body);
    const ownerId = userId(request);
    const at = now();
    const asked = await askedWishes(db, ownerId, itemIds, how, at);
    // Refused before any file is copied
    if (listId) await targetList(db, ownerId, listId, request.locale, at);

    const plan: Plan = { asked: asked.map(({ wish }) => wish), copies: [], moved: [] };
    if (how === "copy") {
      for (const { wish } of asked) plan.copies.push(await copyOf(db, wish));
    } else {
      plan.moved = asked.filter(({ frozen }) => !frozen).map(({ wish }) => wish);
      const kept = asked.filter(({ frozen }) => frozen).map(({ wish }) => wish);
      const volumes = await volumesOf(
        db,
        kept.filter((wish) => wish.kind === "series").map((wish) => wish.id),
      );
      const continued = new Set(
        (
          await continuationsOf(
            db,
            volumes.map((volume) => volume.id),
          )
        ).keys(),
      );
      // The REST API v1 never says anything of what was given, nor lets it show (CLAUDE.md, rule 2)
      const complete =
        request.scope === "v1" ? new Set<string>() : await knownComplete(db, ownerId, volumes, at);
      for (const wish of kept) {
        // Its owner's own doing decides, never what was given: saying no would tell (anti-spoil)
        if (wish.status !== "open") throw new HttpError(409, "not_open", { itemId: wish.id });
        const own = volumes.filter((volume) => volume.parentId === wish.id);
        const along = volumesToTransfer(own, { continued, complete });
        if (own.length > 0 && along.length === 0) {
          throw new HttpError(409, "nothing_to_transfer", { itemId: wish.id });
        }
        plan.copies.push({ wish, volumes: along, carries: true });
      }
    }
    const sent = await send(
      request,
      ownerId,
      plan,
      listId ? { listId } : { newList: newList ?? { name: "" } },
    );
    return reply.status(201).send({ listId: sent.listId, items: await described(sent.items) });
  });
};
