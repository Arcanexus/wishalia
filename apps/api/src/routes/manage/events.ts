import { schema } from "@wishalia/db";
import {
  canEditEvent,
  canMoveEventDate,
  canRevealSecret,
  DEFAULT_REVEAL_DELAY_DAYS,
  memberRevealState,
} from "@wishalia/domain";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";

import { inEvent, membershipOf, type Membership, setListEvent } from "../../events.js";
import { recordHistory, type Tx } from "../../history.js";
import { first, HttpError, notFound, parse, userId } from "../../http.js";
import { imagesOf } from "../../images.js";
import { hashToken, isWellFormedToken, newToken } from "../../tokens.js";
import type { ManageDeps } from "./index.js";
import { ownedList } from "./lists.js";
import { ownerEvent, ownerItem } from "./serialize.js";

type EventRow = typeof schema.events.$inferSelect;

const eventFields = {
  name: z.string().trim().min(1).max(100),
  kind: z.enum(["birthday", "christmas", "other"]),
  date: z.iso.date(),
  revealDelayDays: z.number().int().min(0).max(365),
};
export const eventInput = z.object({
  ...eventFields,
  kind: eventFields.kind.default("other"),
  revealDelayDays: eventFields.revealDelayDays.default(DEFAULT_REVEAL_DELAY_DAYS),
  /** Made from a list (docs/events.md): that list is then for the new event. */
  listId: z.uuid().optional(),
});
// No default here: a field left out of a patch stays as it is
export const eventPatch = z.object(eventFields).partial().strict();
const eventParams = z.object({ eventId: z.uuid() });
const eventItemParams = z.object({ eventId: z.uuid(), itemId: z.uuid() });
/** The invitation's token goes in the body, never in a URL: no token in the access logs. */
export const invitationInput = z.object({ token: z.string().refine(isWellFormedToken) }).strict();

export const eventRoutes: FastifyPluginAsync<ManageDeps> = async (app, { db, now, images }) => {
  /** Everything an event's page needs about it, for one of its people. */
  async function describe(tx: Tx, me: string, memberships: Membership[]) {
    const ids = memberships.map((one) => one.event.id);
    if (ids.length === 0) return [];
    const [members, lists] = await Promise.all([
      tx
        .select({
          eventId: schema.eventMembers.eventId,
          userId: schema.eventMembers.userId,
          revealedAt: schema.eventMembers.revealedAt,
          displayName: schema.users.displayName,
        })
        .from(schema.eventMembers)
        .innerJoin(schema.users, eq(schema.users.id, schema.eventMembers.userId))
        .where(inArray(schema.eventMembers.eventId, ids))
        .orderBy(asc(schema.eventMembers.joinedAt)),
      tx
        .select({ id: schema.wishLists.id, name: schema.wishLists.name, eventId: schema.wishLists.eventId })
        .from(schema.wishLists)
        .where(
          and(
            inArray(schema.wishLists.eventId, ids),
            eq(schema.wishLists.ownerId, me),
            isNull(schema.wishLists.archivedAt),
          ),
        )
        .orderBy(asc(schema.wishLists.position)),
    ]);
    const at = now();
    return memberships.map(({ event, member, role }) => {
      const people = members.filter((one) => one.eventId === event.id);
      return ownerEvent(event, member, at, {
        role,
        dateFrozen: !canMoveEventDate(people),
        people: people.map((one) => ({
          displayName: one.displayName,
          organizer: one.userId === event.ownerId,
          me: one.userId === me,
        })),
        lists: lists.filter((list) => list.eventId === event.id).map(({ id, name }) => ({ id, name })),
      });
    });
  }
  const describeOne = async (tx: Tx, me: string, membership: Membership) =>
    first(await describe(tx, me, [membership]));

  /** The events this person organises or joined, by date. */
  app.get("/events", async (request) => {
    const me = userId(request);
    const rows = await db
      .select({ event: schema.events, member: schema.eventMembers })
      .from(schema.eventMembers)
      .innerJoin(schema.events, eq(schema.events.id, schema.eventMembers.eventId))
      .where(eq(schema.eventMembers.userId, me))
      .orderBy(asc(schema.events.date), asc(schema.events.createdAt));
    return describe(
      db,
      me,
      rows.map((row) => ({ ...row, role: row.event.ownerId === me ? "organizer" : "member" })),
    );
  });

  /** A new event, organised by its maker; made from a list, that list is for it at once. */
  app.post("/events", async (request, reply) => {
    const { listId, ...input } = parse(eventInput, request.body);
    const me = userId(request);
    const described = await db.transaction(async (tx) => {
      const [list] = listId ? await tx.select().from(schema.wishLists).where(ownedList(listId, me)) : [];
      if (listId && !list) throw notFound();
      const event = first(
        await tx
          .insert(schema.events)
          .values({ ...input, ownerId: me })
          .returning(),
      );
      const member = first(
        await tx.insert(schema.eventMembers).values({ eventId: event.id, userId: me }).returning(),
      );
      if (list) await setListEvent(tx, list, event.id, me);
      return describeOne(tx, me, { event, member, role: "organizer" });
    });
    return reply.status(201).send(described);
  });

  /**
   * The organiser changes what everyone shares. The date and the delay can change until someone
   * lifts their secret, never after.
   */
  app.patch("/events/:eventId", async (request) => {
    const { eventId } = parse(eventParams, request.params);
    const patch = parse(eventPatch, request.body);
    const me = userId(request);
    return db.transaction(async (tx) => {
      const membership = await membershipOf(tx, me, eventId);
      if (!canEditEvent(membership.role)) throw new HttpError(403, "organizer_only");
      if (patch.date !== undefined || patch.revealDelayDays !== undefined) {
        const members = await tx
          .select({ revealedAt: schema.eventMembers.revealedAt })
          .from(schema.eventMembers)
          .where(eq(schema.eventMembers.eventId, eventId));
        if (!canMoveEventDate(members)) throw new HttpError(409, "secret_already_lifted");
      }
      const event = first(
        await tx.update(schema.events).set(patch).where(eq(schema.events.id, eventId)).returning(),
      );
      return describeOne(tx, me, { ...membership, event });
    });
  });

  /**
   * This person's items in the event, in their lists' order: those of their lists for it, and
   * those they chose from their other lists. Never another person's (each one sees their own).
   */
  app.get("/events/:eventId/items", async (request) => {
    const { eventId } = parse(eventParams, request.params);
    const me = userId(request);
    await membershipOf(db, me, eventId);
    const rows = await db
      .select({ wish: schema.wishes, listEventId: schema.wishLists.eventId })
      .from(schema.wishes)
      .innerJoin(schema.wishLists, eq(schema.wishLists.id, schema.wishes.listId))
      .where(and(eq(schema.wishLists.ownerId, me), inEvent(eventId), isNull(schema.wishes.parentId)))
      .orderBy(asc(schema.wishLists.position), asc(schema.wishes.position), asc(schema.wishes.createdAt));
    const pictures = await imagesOf(
      db,
      images,
      rows.map((row) => row.wish),
    );
    return rows.map((row) => ({
      ...ownerItem(row.wish, pictures.get(row.wish.id) ?? null),
      /** In it through its list (taken out with the list), or chosen on its own. */
      throughList: row.listEventId === eventId,
    }));
  });

  app.put("/events/:eventId/items/:itemId", async (request, reply) => {
    const { eventId, itemId } = parse(eventItemParams, request.params);
    const me = userId(request);
    await db.transaction(async (tx) => {
      await membershipOf(tx, me, eventId);
      const [item] = await tx
        .select({
          id: schema.wishes.id,
          parentId: schema.wishes.parentId,
          listEventId: schema.wishLists.eventId,
        })
        .from(schema.wishes)
        .innerJoin(schema.wishLists, eq(schema.wishLists.id, schema.wishes.listId))
        .where(
          and(
            eq(schema.wishes.id, itemId),
            eq(schema.wishLists.ownerId, me),
            isNull(schema.wishes.deletedAt),
          ),
        );
      if (!item) throw notFound();
      // A series comes to an event whole, with every volume: never one volume alone (docs/series.md)
      if (item.parentId) throw new HttpError(409, "volume_of_series");
      // Already in it with its list
      if (item.listEventId === eventId) return;
      const added = await tx
        .insert(schema.eventWishes)
        .values({ eventId, wishId: itemId })
        .onConflictDoNothing()
        .returning();
      if (added.length > 0) {
        await recordHistory(tx, [
          { wishId: itemId, type: "added_to_event", actorId: me, payload: { eventId }, visibility: "owner" },
        ]);
      }
    });
    return reply.status(204).send();
  });

  app.delete("/events/:eventId/items/:itemId", async (request, reply) => {
    const { eventId, itemId } = parse(eventItemParams, request.params);
    const me = userId(request);
    await db.transaction(async (tx) => {
      await membershipOf(tx, me, eventId);
      const [item] = await tx
        .select({ listEventId: schema.wishLists.eventId })
        .from(schema.wishes)
        .innerJoin(schema.wishLists, eq(schema.wishLists.id, schema.wishes.listId))
        .where(and(eq(schema.wishes.id, itemId), eq(schema.wishLists.ownerId, me)));
      if (!item) throw notFound();
      // In it with its whole list: the list leaves the event, not one of its items
      if (item.listEventId === eventId) throw new HttpError(409, "in_through_list");
      const removed = await tx
        .delete(schema.eventWishes)
        .where(and(eq(schema.eventWishes.eventId, eventId), eq(schema.eventWishes.wishId, itemId)))
        .returning();
      if (removed.length === 0) throw notFound();
      await recordHistory(tx, [
        {
          wishId: itemId,
          type: "removed_from_event",
          actorId: me,
          payload: { eventId },
          visibility: "owner",
        },
      ]);
    });
    return reply.status(204).send();
  });

  /**
   * Lifts this person's secret of the event: from then on they see who gave what for their items,
   * never for the others'. Possible from the end of the event day plus the delay
   * (canRevealSecret), and final.
   */
  app.post("/events/:eventId/reveal", async (request) => {
    const { eventId } = parse(eventParams, request.params);
    const me = userId(request);
    return db.transaction(async (tx) => {
      const membership = await membershipOf(tx, me, eventId);
      const at = now();
      if (membership.member.revealedAt) return describeOne(tx, me, membership);
      const state = memberRevealState(membership.event, membership.member);
      if (!canRevealSecret(state, at)) {
        const described = await describeOne(tx, me, membership);
        throw new HttpError(409, "too_early", { availableAt: described.revealAvailableAt });
      }
      const member = first(
        await tx
          .update(schema.eventMembers)
          .set({ revealedAt: at })
          .where(and(eq(schema.eventMembers.eventId, eventId), eq(schema.eventMembers.userId, me)))
          .returning(),
      );
      return describeOne(tx, me, { ...membership, member });
    });
  });

  /**
   * A new invitation link (docs/events.md), for the organiser: a signed-in person who opens it
   * joins the event and may bring their lists. The token is in the answer, once; it replaces the
   * former link, which stops working.
   */
  app.post("/events/:eventId/invitation", async (request, reply) => {
    const { eventId } = parse(eventParams, request.params);
    const me = userId(request);
    const membership = await membershipOf(db, me, eventId);
    if (!canEditEvent(membership.role)) throw new HttpError(403, "organizer_only");
    const token = newToken();
    await db
      .update(schema.events)
      .set({ inviteTokenHash: hashToken(token) })
      .where(eq(schema.events.id, eventId));
    return reply.status(201).send({ token });
  });

  /** Nobody else may join any more; those who did stay. */
  app.delete("/events/:eventId/invitation", async (request, reply) => {
    const { eventId } = parse(eventParams, request.params);
    const me = userId(request);
    const membership = await membershipOf(db, me, eventId);
    if (!canEditEvent(membership.role)) throw new HttpError(403, "organizer_only");
    await db.update(schema.events).set({ inviteTokenHash: null }).where(eq(schema.events.id, eventId));
    return reply.status(204).send();
  });

  const invited = async (tx: Tx, token: string): Promise<EventRow> => {
    const [event] = await tx
      .select()
      .from(schema.events)
      .where(eq(schema.events.inviteTokenHash, hashToken(token)));
    // A link replaced or stopped answers like an unknown one
    if (!event) throw new HttpError(404, "invitation_not_found");
    return event;
  };

  /** What an invitation is for, before joining: the event and who organises it. */
  app.post("/events/invitation", async (request) => {
    const { token } = parse(invitationInput, request.body);
    const me = userId(request);
    const event = await invited(db, token);
    const [organizer] = await db
      .select({ displayName: schema.users.displayName })
      .from(schema.users)
      .where(eq(schema.users.id, event.ownerId));
    const [member] = await db
      .select({ userId: schema.eventMembers.userId })
      .from(schema.eventMembers)
      .where(and(eq(schema.eventMembers.eventId, event.id), eq(schema.eventMembers.userId, me)));
    return {
      id: event.id,
      name: event.name,
      kind: event.kind,
      date: event.date,
      organizer: { displayName: organizer?.displayName ?? "" },
      joined: member !== undefined,
    };
  });

  /** Joins the event of an invitation; joining twice changes nothing. */
  app.post("/events/join", async (request) => {
    const { token } = parse(invitationInput, request.body);
    const me = userId(request);
    return db.transaction(async (tx) => {
      const event = await invited(tx, token);
      await tx.insert(schema.eventMembers).values({ eventId: event.id, userId: me }).onConflictDoNothing();
      return describeOne(tx, me, await membershipOf(tx, me, event.id));
    });
  });
};
