import { schema } from "@wishalia/db";
import {
  canEditEvent,
  canJoinEvent,
  canLeaveEvent,
  canMoveEventDate,
  canRevealSecret,
  liftsSecretAtOnce,
} from "@wishalia/domain";
import { and, asc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";

import {
  ADDRESS_CHANGES_PER_MINUTE,
  addressInput,
  addressQuery,
  removeAddress,
  setAddress,
} from "../../addresses.js";
import {
  inEvent,
  leaveEvent,
  membershipOf,
  type Membership,
  openEventLinkOf,
  openEventUrlsOf,
  setEventVisibility,
  setListEvent,
} from "../../events.js";
import { frozenBy, refuseFrozen, refuseOver } from "../../frozen.js";
import { recordHistory, type Tx } from "../../history.js";
import { first, HttpError, notFound, parse, userId } from "../../http.js";
import { imagesOf } from "../../images.js";
import { createEvent, eventFields, newEventFields } from "../../new-list.js";
import { continuationsOf, refuseTransferred } from "../../origins.js";
import { createRateLimiter } from "../../rate-limit.js";
import { eventSecret, timeZone } from "../../secrets.js";
import { hashToken, isWellFormedToken, newToken } from "../../tokens.js";
import type { ListDeps } from "./index.js";
import { ownedList } from "./lists.js";
import { ownerEvent, ownerItem } from "./serialize.js";

type EventRow = typeof schema.events.$inferSelect;

export const eventInput = z.object({
  ...newEventFields,
  /** Made from a list (docs/events.md): that list is then for the new event. */
  listId: z.uuid().optional(),
});
// No default here: a field left out of a patch stays as it is
export const eventPatch = z
  .object({ ...eventFields, visibility: z.enum(["private", "public"]) })
  .partial()
  .strict();
const eventParams = z.object({ eventId: z.uuid() });
const eventItemParams = z.object({ eventId: z.uuid(), itemId: z.uuid() });
/** The invitation's token goes in the body, never in a URL: no token in the access logs. */
export const invitationInput = z.object({ token: z.string().refine(isWellFormedToken) }).strict();

export const eventRoutes: FastifyPluginAsync<ListDeps> = async (app, { db, now, images, publicOrigin }) => {
  const addressLimiter = createRateLimiter(ADDRESS_CHANGES_PER_MINUTE);
  /** Everything an event's page needs about it, for one of its people. */
  async function describe(tx: Tx, me: string, memberships: Membership[]) {
    const ids = memberships.map((one) => one.event.id);
    if (ids.length === 0) return [];
    const publicIds = memberships
      .filter((one) => one.event.visibility === "public")
      .map((one) => one.event.id);
    const [members, lists, opens] = await Promise.all([
      tx
        .select({
          eventId: schema.eventMembers.eventId,
          userId: schema.eventMembers.userId,
          revealedAt: schema.eventMembers.revealedAt,
          leftAt: schema.eventMembers.leftAt,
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
      openEventUrlsOf(tx, publicOrigin, publicIds),
    ]);
    const at = now();
    return memberships.map(({ event, member, role }) => {
      const all = members.filter((one) => one.eventId === event.id);
      // Who left is no longer one of its people; their secret still freezes the date
      const people = all.filter((one) => !one.leftAt);
      return ownerEvent(event, member, at, {
        role,
        dateFrozen: frozenBy(event, at) || !canMoveEventDate(event, all, at, timeZone()),
        open: opens.get(event.id) ?? null,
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

  /** The events this person organises or joined, by date; those they left too, to lift their secret. */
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
      // The list leaves no event that is over, and joins none (docs/frozen-lists.md)
      if (list) {
        await refuseFrozen(tx, list.id, now());
        refuseOver(input, now());
      }
      const membership = await createEvent(tx, me, input);
      if (list) await setListEvent(tx, list, membership.event.id, me, now());
      return describeOne(tx, me, membership);
    });
    return reply.status(201).send(described);
  });

  /**
   * The organiser changes what everyone shares: the name, the type, whether it is public, and the
   * date and the delay until someone's secret is lifted (by hand or by itself), never after, and
   * never so that the change itself lifts it.
   */
  app.patch("/events/:eventId", async (request) => {
    const { eventId } = parse(eventParams, request.params);
    const patch = parse(eventPatch, request.body);
    const me = userId(request);
    return db.transaction(async (tx) => {
      const membership = await membershipOf(tx, me, eventId);
      if (!canEditEvent(membership.role)) throw new HttpError(403, "organizer_only");
      const at = now();
      if (patch.date !== undefined || patch.revealDelayDays !== undefined) {
        const members = await tx
          .select({ revealedAt: schema.eventMembers.revealedAt, leftAt: schema.eventMembers.leftAt })
          .from(schema.eventMembers)
          .where(eq(schema.eventMembers.eventId, eventId));
        if (!canMoveEventDate(membership.event, members, at, timeZone())) {
          throw new HttpError(409, "secret_already_lifted");
        }
        // Its lists are frozen for good: another day would open them again
        if (patch.date !== undefined && patch.date !== membership.event.date) {
          refuseOver(membership.event, at);
        }
        const { date, revealDelayDays } = membership.event;
        const next = {
          date: patch.date ?? date,
          revealDelayDays: patch.revealDelayDays ?? revealDelayDays,
        };
        if (liftsSecretAtOnce(membership.event, next, at, timeZone())) {
          throw new HttpError(409, "would_lift_secret");
        }
      }
      // Turned public, it would get a new link (docs/frozen-lists.md)
      if (patch.visibility === "public" && membership.event.visibility !== "public") {
        refuseOver(membership.event, at);
      }
      const event = first(
        await tx.update(schema.events).set(patch).where(eq(schema.events.id, eventId)).returning(),
      );
      if (patch.visibility !== undefined) await setEventVisibility(tx, event, patch.visibility, at);
      return describeOne(tx, me, { ...membership, event });
    });
  });

  /**
   * The readable address of a public event's open link (docs/addresses.md), like a public list's:
   * « /noel-en-famille » on the public host. The organiser's, while the event is public.
   */
  app.put("/events/:eventId/address", async (request) => {
    const { eventId } = parse(eventParams, request.params);
    const input = parse(addressInput, request.body);
    const me = userId(request);
    const at = now();
    if (!addressLimiter.hit(me, at).allowed) throw new HttpError(429, "rate_limited");
    return db.transaction(async (tx) => {
      const membership = await membershipOf(tx, me, eventId);
      if (!canEditEvent(membership.role)) throw new HttpError(403, "organizer_only");
      refuseOver(membership.event, at);
      const [open] = await tx
        .select({ id: schema.shareLinks.id })
        .from(schema.shareLinks)
        .where(openEventLinkOf(eventId));
      if (membership.event.visibility !== "public" || !open) throw new HttpError(409, "event_not_public");
      await setAddress(tx, { id: open.id, ownerId: me, listId: null, eventId }, input, at);
      return describeOne(tx, me, membership);
    });
  });

  /** Without the address named, or without any: the open link keeps working by its long address. */
  app.delete("/events/:eventId/address", async (request) => {
    const { eventId } = parse(eventParams, request.params);
    const { address } = parse(addressQuery, request.query);
    const me = userId(request);
    return db.transaction(async (tx) => {
      const membership = await membershipOf(tx, me, eventId);
      if (!canEditEvent(membership.role)) throw new HttpError(403, "organizer_only");
      const open = await tx
        .select({ id: schema.shareLinks.id })
        .from(schema.shareLinks)
        .where(and(eq(schema.shareLinks.eventId, eventId), isNotNull(schema.shareLinks.openToken)));
      await removeAddress(
        tx,
        open.map((row) => row.id),
        address,
        now(),
      );
      return describeOne(tx, me, membership);
    });
  });

  /**
   * Leaves the event (docs/events.md): anyone but its organiser, public or private. Their lists
   * leave with them; their secret stays kept, and lifts by hand only, never by itself.
   */
  app.post("/events/:eventId/leave", async (request) => {
    const { eventId } = parse(eventParams, request.params);
    const me = userId(request);
    return db.transaction(async (tx) => {
      const membership = await membershipOf(tx, me, eventId);
      if (!canLeaveEvent(membership.role)) throw new HttpError(403, "organizer_cannot_leave");
      // Over, it keeps its lists as they are
      refuseOver(membership.event, now());
      await leaveEvent(tx, eventId, me, now());
      return describeOne(tx, me, await membershipOf(tx, me, eventId, { left: true }));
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
    const found = await db
      .select({ wish: schema.wishes, listEventId: schema.wishLists.eventId, date: schema.events.date })
      .from(schema.wishes)
      .innerJoin(schema.wishLists, eq(schema.wishLists.id, schema.wishes.listId))
      .leftJoin(schema.events, eq(schema.events.id, schema.wishLists.eventId))
      .where(and(eq(schema.wishLists.ownerId, me), inEvent(eventId), isNull(schema.wishes.parentId)))
      .orderBy(asc(schema.wishLists.position), asc(schema.wishes.position), asc(schema.wishes.createdAt));
    // Those transferred out of a list that still changes are where they went (docs/move-copy.md)
    const at = now();
    const goesOn = await continuationsOf(
      db,
      found.map((row) => row.wish.id),
    );
    const rows = found.filter(
      ({ wish, date }) => !goesOn.has(wish.id) || frozenBy(date === null ? null : { date }, at),
    );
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
      const { event } = await membershipOf(tx, me, eventId);
      refuseOver(event, now());
      const [item] = await tx
        .select({
          id: schema.wishes.id,
          listId: schema.wishes.listId,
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
      await refuseFrozen(tx, item.listId, now());
      await refuseTransferred(tx, [item.id]);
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
      const { event } = await membershipOf(tx, me, eventId);
      refuseOver(event, now());
      const [item] = await tx
        .select({ listId: schema.wishes.listId, listEventId: schema.wishLists.eventId })
        .from(schema.wishes)
        .innerJoin(schema.wishLists, eq(schema.wishLists.id, schema.wishes.listId))
        .where(and(eq(schema.wishes.id, itemId), eq(schema.wishLists.ownerId, me)));
      if (!item) throw notFound();
      // In it with its whole list: the list leaves the event, not one of its items
      if (item.listEventId === eventId) throw new HttpError(409, "in_through_list");
      await refuseFrozen(tx, item.listId, now());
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
   * never for the others'. Possible from the end of the event day (canRevealSecret), and final.
   * Without it, the secret lifts by itself at midnight at the end of the delay.
   */
  app.post("/events/:eventId/reveal", async (request) => {
    const { eventId } = parse(eventParams, request.params);
    const me = userId(request);
    return db.transaction(async (tx) => {
      // Who left lifts theirs by hand: it never lifts by itself for them
      const membership = await membershipOf(tx, me, eventId, { left: true });
      const at = now();
      if (membership.member.revealedAt) return describeOne(tx, me, membership);
      const state = eventSecret(membership.event, membership.member);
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
    refuseOver(membership.event, now());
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

  /** What an event is, before joining it: its day, who organises it, whether this person is in. */
  async function preview(tx: Tx, event: EventRow, me: string) {
    const [organizer] = await tx
      .select({ displayName: schema.users.displayName })
      .from(schema.users)
      .where(eq(schema.users.id, event.ownerId));
    const [member] = await tx
      .select({ leftAt: schema.eventMembers.leftAt })
      .from(schema.eventMembers)
      .where(and(eq(schema.eventMembers.eventId, event.id), eq(schema.eventMembers.userId, me)));
    return {
      id: event.id,
      name: event.name,
      kind: event.kind,
      date: event.date,
      visibility: event.visibility,
      organizer: { displayName: organizer?.displayName ?? "" },
      joined: member !== undefined && !member.leftAt,
      /** Its day is over: nobody joins it any more. */
      over: frozenBy(event, now()),
    };
  }

  /** Joins, or comes back after leaving: the secret then lifts by itself again. Twice changes nothing. */
  async function join(tx: Tx, event: EventRow, me: string) {
    const eventId = event.id;
    if (!(await preview(tx, event, me)).joined) refuseOver(event, now());
    await tx
      .insert(schema.eventMembers)
      .values({ eventId, userId: me })
      .onConflictDoUpdate({
        target: [schema.eventMembers.eventId, schema.eventMembers.userId],
        set: { leftAt: null },
      });
    return describeOne(tx, me, await membershipOf(tx, me, eventId));
  }

  /** A public event anyone signed in may join (canJoinEvent); a private one answers 404. */
  const joinable = async (tx: Tx, eventId: string): Promise<EventRow> => {
    const [event] = await tx.select().from(schema.events).where(eq(schema.events.id, eventId));
    if (!event || !canJoinEvent(event.visibility, false)) throw notFound();
    return event;
  };

  /** What an invitation is for, before joining: the event and who organises it. */
  app.post("/events/invitation", async (request) => {
    const { token } = parse(invitationInput, request.body);
    return preview(db, await invited(db, token), userId(request));
  });

  /** Joins the event of an invitation, private or public. */
  app.post("/events/join", async (request) => {
    const { token } = parse(invitationInput, request.body);
    const me = userId(request);
    return db.transaction(async (tx) => join(tx, await invited(tx, token), me));
  });

  /** A public event, before joining it, from its open link or the home page's search. */
  app.get("/events/:eventId/join", async (request) => {
    const { eventId } = parse(eventParams, request.params);
    return preview(db, await joinable(db, eventId), userId(request));
  });

  /** Joins a public event, without any invitation (docs/events.md). */
  app.post("/events/:eventId/join", async (request) => {
    const { eventId } = parse(eventParams, request.params);
    const me = userId(request);
    return db.transaction(async (tx) => join(tx, await joinable(tx, eventId), me));
  });
};
