import { schema } from "@wishalia/db";
import { isShareLinkActive, participationKey, participationsOf } from "@wishalia/domain";
import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { FastifyPluginAsync } from "fastify";

import { userId } from "../../http.js";
import { listPictureOf } from "../../images.js";
import type { ListDeps } from "./index.js";

/**
 * « Mes participations » (docs/participations.md): the gifts the signed-in person made on the lists
 * of others, with a way back to each list. The one route of /manage that names contributions, and
 * only the person's own, never one on their own lists (participationsOf of @wishalia/domain):
 * the owner of a list learns nothing here that the anti-spoil rule keeps from them.
 */
export const participationRoutes: FastifyPluginAsync<ListDeps> = async (
  app,
  { db, now, images, publicOrigin },
) => {
  app.get("/participations", async (request) => {
    const me = userId(request);
    const owner = alias(schema.users, "owner");
    const rows = await db
      .select({
        contributionId: schema.contributions.id,
        amountCents: schema.contributions.amountCents,
        units: schema.contributions.units,
        at: schema.contributions.createdAt,
        link: schema.shareLinks,
        eventName: schema.events.name,
        listId: schema.wishLists.id,
        listName: schema.wishLists.name,
        listOwnerId: schema.wishLists.ownerId,
        ownerName: owner.displayName,
        itemId: schema.wishes.id,
        itemTitle: schema.wishes.title,
      })
      .from(schema.contributions)
      .innerJoin(schema.wishes, eq(schema.wishes.id, schema.contributions.wishId))
      .innerJoin(schema.wishLists, eq(schema.wishLists.id, schema.wishes.listId))
      .innerJoin(owner, eq(owner.id, schema.wishLists.ownerId))
      .leftJoin(schema.shareLinks, eq(schema.shareLinks.id, schema.contributions.shareLinkId))
      .leftJoin(schema.events, eq(schema.events.id, schema.shareLinks.eventId))
      .where(
        and(
          eq(schema.contributions.contributorId, me),
          eq(schema.contributions.status, "active"),
          ne(schema.wishLists.ownerId, me),
          // What the guests no longer see is no longer a way in: archived or deleted
          isNull(schema.wishLists.archivedAt),
          isNull(schema.wishes.deletedAt),
          ne(schema.wishes.status, "archived"),
        ),
      );
    const at = now();
    const groups = participationsOf(
      me,
      rows.map(({ link, ...row }) => ({
        ...row,
        linkId: link?.id ?? null,
        linkActive: link !== null && isShareLinkActive(link, at),
        linkScope: link?.scope ?? "list",
      })),
    );
    const listIds = groups.flatMap((group) => (group.listId ? [group.listId] : []));
    const pictures = new Map(
      listIds.length === 0
        ? []
        : (
            await db
              .select({
                id: schema.wishLists.id,
                icon: schema.wishLists.icon,
                imageKey: schema.wishLists.imageKey,
              })
              .from(schema.wishLists)
              .where(inArray(schema.wishLists.id, listIds))
          ).map((row) => [row.id, listPictureOf(images, row)]),
    );
    return groups.map((group) => ({
      key: group.key,
      kind: group.kind,
      name: group.name,
      owners: group.owners,
      picture: group.listId ? (pictures.get(group.listId) ?? null) : null,
      /** The guests' page of the link, through the person's session (docs/participations.md). */
      url:
        group.open && group.linkId
          ? new URL(`/s/${participationKey(group.linkId)}`, publicOrigin).toString()
          : null,
      lastAt: group.lastAt.toISOString(),
      gifts: group.gifts.map((gift) => ({
        id: gift.id,
        itemId: gift.itemId,
        title: gift.title,
        listName: gift.listName,
        amountCents: gift.amountCents,
        units: gift.units,
      })),
    }));
  });
};
