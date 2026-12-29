import { randomUUID } from "node:crypto";

import { type Database, schema } from "@wishalia/db";
import { copiedWish } from "@wishalia/domain";
import { asc, eq, inArray } from "drizzle-orm";
import type { FastifyBaseLogger } from "fastify";

import { recordHistory, type Tx } from "./history.js";
import type { Images } from "./images.js";

type WishRow = typeof schema.wishes.$inferSelect;
type ImageRow = typeof schema.wishImages.$inferSelect;

/** A wish to make again on a list: a copy, or the one that goes on there (docs/move-copy.md). */
export interface ToCopy {
  wish: WishRow;
  /** The volumes that come along, for a series. */
  volumes: WishRow[];
  /** What was given counts for the new one, instead of starting at nothing. */
  carries: boolean;
}

/** Their images' files, copied before the rows that name them. */
export interface PreparedCopies {
  /** Original id → the id its copy will have. */
  newIds: Map<string, string>;
  images: { image: ImageRow; wishId: string; key: string }[];
}

/** Copies the files of the images. One that cannot be copied is left out, not the wish itself. */
export async function prepareCopies(
  db: Database,
  images: Images | null,
  copies: readonly ToCopy[],
  log: FastifyBaseLogger,
): Promise<PreparedCopies> {
  const sources = copies.flatMap((copy) => [copy.wish, ...copy.volumes]);
  const newIds = new Map(sources.map((wish) => [wish.id, randomUUID() as string]));
  if (!images || sources.length === 0) return { newIds, images: [] };
  const rows = await db
    .select()
    .from(schema.wishImages)
    .where(
      inArray(
        schema.wishImages.wishId,
        sources.map((wish) => wish.id),
      ),
    )
    .orderBy(asc(schema.wishImages.position));
  const copied = await Promise.all(
    rows.map(async (image) => {
      const wishId = newIds.get(image.wishId) ?? "";
      const key = `wishes/${wishId}/${randomUUID()}`;
      try {
        await images.storage.copy(image.key, key);
        return [{ image, wishId, key }];
      } catch (error) {
        log.warn({ err: error, key: image.key }, "image not copied");
        return [];
      }
    }),
  );
  return { newIds, images: copied.flat() };
}

/**
 * Writes the copies on a list, in the caller's transaction, with their history on both sides. Gives the new wishes, in the order given.
 */
export async function insertCopies(
  tx: Tx,
  copies: readonly ToCopy[],
  prepared: PreparedCopies,
  target: { ownerId: string; listId: string; positionOf: (wishId: string) => number; at: Date },
): Promise<WishRow[]> {
  if (copies.length === 0) return [];
  const { ownerId, listId, positionOf, at } = target;
  const idOf = (wishId: string) => prepared.newIds.get(wishId) ?? "";
  const rows = copies.flatMap(({ wish, volumes, carries }) =>
    [wish, ...volumes].map((source) => ({
      ...copiedWish(source),
      id: idOf(source.id),
      listId,
      // What goes on is wished again, received or not. In a copy, a volume keeps where it stands in
      // its series (received: already on the shelf)
      status: source === wish || carries ? ("open" as const) : source.status,
      parentId: source === wish ? null : idOf(wish.id),
      position: source === wish ? positionOf(wish.id) : source.position,
      originId: source.id,
      carriesGifts: carries,
      createdAt: at,
      updatedAt: at,
    })),
  );
  await tx.insert(schema.wishes).values(rows);
  if (prepared.images.length > 0) {
    const saved = await tx
      .insert(schema.wishImages)
      .values(
        prepared.images.map(({ image, wishId, key }) => ({
          wishId,
          source: image.source,
          key,
          contentType: image.contentType,
          bytes: image.bytes,
          width: image.width,
          height: image.height,
          position: image.position,
        })),
      )
      .returning({ id: schema.wishImages.id, key: schema.wishImages.key });
    const byKey = new Map(saved.map((row) => [row.key, row.id]));
    const imageIds = new Map(prepared.images.map(({ image, key }) => [image.id, byKey.get(key)]));
    // Each copy shows the copy of the image its original shows
    for (const source of copies.flatMap((copy) => [copy.wish, ...copy.volumes])) {
      const shown = source.imageId ? imageIds.get(source.imageId) : undefined;
      if (shown) {
        await tx
          .update(schema.wishes)
          .set({ imageId: shown })
          .where(eq(schema.wishes.id, idOf(source.id)));
      }
    }
  }
  const visibility = "owner" as const;
  await recordHistory(
    tx,
    copies.flatMap(({ wish, volumes, carries }) => [
      ...[wish, ...volumes].map((source) => ({
        wishId: idOf(source.id),
        type: "created" as const,
        actorId: ownerId,
        payload: {
          title: source.title,
          url: source.url,
          ...(carries ? { continues: source.id } : { copyOf: source.id }),
        },
        visibility,
      })),
      // A copy is told on what was copied; what goes on, on each wish that stays behind
      ...(carries ? [wish, ...volumes] : [wish]).map((source) => ({
        wishId: source.id,
        type: carries ? ("transferred" as const) : ("copied" as const),
        actorId: ownerId,
        payload: { to: idOf(source.id), listId },
        visibility,
      })),
    ]),
  );
  const ids = copies.map((copy) => idOf(copy.wish.id));
  const written = await tx.select().from(schema.wishes).where(inArray(schema.wishes.id, ids));
  const byId = new Map(written.map((row) => [row.id, row]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}
