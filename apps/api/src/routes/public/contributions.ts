import { type Database, schema } from "@wishalia/db";
import {
  cents,
  giftEvent,
  giftListOf,
  goneGift,
  isLifted,
  isSecretLifted,
  refuseContribution,
} from "@wishalia/domain";
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";

import { revealsOf } from "../../events.js";
import { frozenBy, isFrozen } from "../../frozen.js";
import { recordHistory, type Tx } from "../../history.js";
import type { RateLimiter } from "../../rate-limit.js";
import { first, HttpError, notFound, parse } from "../../http.js";
import { hashToken, isWellFormedToken, newToken } from "../../tokens.js";
import { continuationsOf, originsOf } from "../../origins.js";
import { itemSecret, revealState } from "../../secrets.js";
import { eventsOfItem, itemInView, shareOf } from "./view.js";

/** The header that carries the withdraw key of a guest without an account. */
export const WITHDRAW_KEY_HEADER = "x-withdraw-key";

const contributionInput = z
  .object({
    eventId: z.uuid().optional(),
    amountCents: z.number().int().positive().max(100_000_000).optional(),
    units: z.number().int().positive().max(1000).optional(),
    guestName: z.string().trim().min(1).max(60).optional(),
    message: z.string().trim().max(500).optional(),
    anonymous: z.boolean().default(false),
  })
  .strict();
const itemParams = z.object({ itemId: z.uuid() });
const contributionParams = z.object({ contributionId: z.uuid() });
/** The gifts kept on a guest's device (at most 30), each with its withdraw key as the proof. */
const goneInput = z
  .object({
    gifts: z
      .array(z.object({ id: z.uuid(), key: z.string().max(100) }).strict())
      .max(30)
      .default([]),
  })
  .strict();

/** A wish of the owner, not deleted, on a list that is not archived: where a moved wish went. */
async function movedWish(tx: Tx, ownerId: string, wishId: string) {
  const [row] = await tx
    .select({ wish: schema.wishes })
    .from(schema.wishes)
    .innerJoin(schema.wishLists, eq(schema.wishLists.id, schema.wishes.listId))
    .where(
      and(
        eq(schema.wishes.id, wishId),
        eq(schema.wishLists.ownerId, ownerId),
        isNull(schema.wishes.deletedAt),
        isNull(schema.wishLists.archivedAt),
      ),
    );
  return row?.wish;
}

/** Refuses (409) a gift on a list whose event is over. */
async function refuseClosed(tx: Tx, listId: string, at: Date): Promise<void> {
  if (await isFrozen(tx, listId, at)) throw new HttpError(409, "event_closed");
}

/**
 * Contributions of the guests (spec §2.2): pledges and reservations, made through a share link,
 * with or without an account. Every one writes a sealed history entry in its own transaction. The
 * owner never contributes to their own items, and is never told of a contribution.
 */
export const contributionRoutes: FastifyPluginAsync<{
  db: Database;
  now: () => Date;
  /** Counts the gifts made through open links, per link and address. */
  openLinkLimiter: RateLimiter;
}> = async (app, { db, now, openLinkLimiter }) => {
  app.post("/items/:itemId/contributions", async (request, reply) => {
    const { link, open, viewerOf, sessionUser } = shareOf(request);
    if (open) {
      const limit = openLinkLimiter.hit(`${link.id}:${request.ip}`, now());
      if (!limit.allowed) {
        reply.header("retry-after", limit.resetSeconds);
        throw new HttpError(429, "rate_limited");
      }
    }
    const { itemId } = parse(itemParams, request.params);
    const input = parse(contributionInput, request.body);
    if (!sessionUser && !input.guestName) {
      throw new HttpError(400, "invalid_request", {
        issues: [{ path: "guestName", message: "a name is required without an account" }],
      });
    }
    const at = now();
    const withdrawKey = newToken();

    const contribution = await db.transaction(async (tx) => {
      const wish = await itemInView(tx, link, itemId);
      if (!wish) throw notFound();
      const list = first(
        await tx.select().from(schema.wishLists).where(eq(schema.wishLists.id, wish.listId)),
      );
      // The owner never gives to their own items, even on an event link showing others' lists
      if (viewerOf(list.ownerId) === "owner") throw new HttpError(403, "owner_cannot_contribute");
      // One contribution at a time per item: the last copy is never reserved twice
      const locked = first(
        await tx.select().from(schema.wishes).where(eq(schema.wishes.id, wish.id)).for("update"),
      );

      // An event link pins its event; a list link takes one of the item's events, its list's by
      // default, or none (giftEvent, docs/events.md)
      const events = await eventsOfItem(tx, wish, list);
      // Once the event of the list is over, the list is frozen (docs/frozen-lists.md): nothing more
      // is given there, even through another event
      await refuseClosed(tx, list.id, at);
      const ofList = list.eventId ? events.find((one) => one.id === list.eventId) : undefined;
      const choice = giftEvent({
        pinned: link.scope === "event" ? link.eventId : null,
        requested: input.eventId,
        itemEvents: events.map((one) => one.id),
        listEvent: ofList ? { id: ofList.id, open: true } : null,
      });
      if ("refused" in choice) throw notFound();
      const event = choice.eventId ? events.find((one) => one.id === choice.eventId) : undefined;
      if (choice.eventId && !event) throw notFound();
      if (event && frozenBy(event, at)) throw new HttpError(409, "event_closed");
      if (!event) {
        // Without an event, the list keeps the secret: once lifted by hand, it takes nothing more
        if (list.revealMode === "manual" && isLifted(itemSecret(wish, list), at)) {
          throw new HttpError(409, "list_closed");
        }
      }

      // Transferred since the page was read: it is given where it went (docs/move-copy.md)
      const sentOn = await continuationsOf(tx, [wish.id, ...(wish.parentId ? [wish.parentId] : [])]);
      if (sentOn.size > 0) throw new HttpError(409, "item_closed");
      // What was given on a list it was transferred from counts too
      const before = (await originsOf(tx, [locked])).get(wish.id) ?? [];
      const given = [wish.id, ...before.map((origin) => origin.id)];
      const active = await tx
        .select({
          eventId: schema.contributions.eventId,
          amountCents: schema.contributions.amountCents,
          units: schema.contributions.units,
        })
        .from(schema.contributions)
        .where(and(inArray(schema.contributions.wishId, given), eq(schema.contributions.status, "active")));
      const funding = {
        kind: locked.kind,
        repeatable: locked.repeatable,
        status: locked.status,
        targetCents: locked.targetCents === null ? null : cents(locked.targetCents),
        quantity: locked.quantity,
        priceCents: locked.priceCents === null ? null : cents(locked.priceCents),
      };
      // An amount on a unique gift is a share of its price (refused when it takes none)
      const byAmount =
        locked.kind === "pool" || (locked.kind === "unique" && input.amountCents !== undefined);
      const units = byAmount ? undefined : (input.units ?? (locked.kind === "unique" ? 1 : undefined));
      const refusal = refuseContribution(
        funding,
        active.map((row) => ({
          eventId: row.eventId,
          status: "active" as const,
          amountCents: row.amountCents === null ? null : cents(row.amountCents),
          units: row.units,
        })),
        {
          eventId: event?.id ?? null,
          amountCents: byAmount ? (input.amountCents ?? null) : null,
          units: units ?? null,
        },
      );
      if (refusal) throw new HttpError(409, refusal);

      const row = first(
        await tx
          .insert(schema.contributions)
          .values({
            wishId: wish.id,
            eventId: event?.id ?? null,
            contributorId: sessionUser?.id ?? null,
            guestName: sessionUser ? null : (input.guestName ?? null),
            shareLinkId: link.id,
            amountCents: byAmount ? (input.amountCents ?? null) : null,
            units: byAmount ? null : (units ?? null),
            message: input.message || null,
            anonymous: input.anonymous,
            withdrawKeyHash: hashToken(withdrawKey),
            createdAt: at,
          })
          .returning(),
      );
      await recordHistory(tx, [
        {
          wishId: wish.id,
          type: byAmount ? "contribution_added" : "reserved",
          actorId: sessionUser?.id ?? null,
          payload: {
            contributionId: row.id,
            eventId: row.eventId,
            amountCents: row.amountCents,
            units: row.units,
            name: row.anonymous ? null : (sessionUser?.displayName ?? row.guestName),
            // The word for the owner (« À lire après l'occasion »): read once the secret is lifted
            message: row.message,
          },
          // Shown to the guests, and to the owner once the secret of the event is lifted
          visibility: "sealed",
        },
      ]);
      return row;
    });

    return reply.status(201).send({
      contribution: {
        id: contribution.id,
        itemId: contribution.wishId,
        eventId: contribution.eventId,
        amountCents: contribution.amountCents,
        units: contribution.units,
        message: contribution.message,
        anonymous: contribution.anonymous,
      },
      // Given once: a guest without an account keeps it on their device to withdraw later
      withdrawKey,
    });
  });

  /**
   * Withdraws a contribution: its author only, by their session or by the withdraw key. Anyone
   * else gets the 404 of a missing one. Withdrawing twice changes nothing.
   */
  app.delete("/contributions/:contributionId", async (request, reply) => {
    const { link, sessionUser } = shareOf(request);
    const { contributionId } = parse(contributionParams, request.params);
    const key = request.headers[WITHDRAW_KEY_HEADER];
    const at = now();
    await db.transaction(async (tx) => {
      const [contribution] = await tx
        .select()
        .from(schema.contributions)
        .where(eq(schema.contributions.id, contributionId))
        .for("update");
      if (!contribution) throw notFound();
      const byKey =
        isWellFormedToken(key) &&
        contribution.withdrawKeyHash !== null &&
        contribution.withdrawKeyHash === hashToken(key);
      const bySession = sessionUser !== null && contribution.contributorId === sessionUser.id;
      if (!byKey && !bySession) throw notFound();
      const [made] = contribution.shareLinkId
        ? await tx
            .select({ listId: schema.shareLinks.listId })
            .from(schema.shareLinks)
            .where(eq(schema.shareLinks.id, contribution.shareLinkId))
        : [];
      // An archived item too: the guest may take back what they had pledged to it. And one moved
      // to another list (docs/move-copy.md), from the list they gave on: their gift went with it
      // Or one that goes on in another list, deleted or archived since where it was given
      const goesOn = (await continuationsOf(tx, [contribution.wishId])).get(contribution.wishId);
      const wish =
        (await itemInView(tx, link, contribution.wishId, { archived: true })) ??
        (link.scope === "list" && made?.listId && made.listId === link.listId
          ? await movedWish(tx, link.ownerId, contribution.wishId)
          : undefined) ??
        (contribution.shareLinkId === link.id ? goesOn : undefined);
      if (!wish) throw notFound();
      if (contribution.status === "withdrawn") return;
      if (contribution.eventId === null) {
        // Without an event, the item and the list it was made on keep the secret: once lifted,
        // nothing changes
        if (wish.status === "received" || goesOn?.status === "received")
          throw new HttpError(409, "item_closed");
        const list = first(
          await tx
            .select()
            .from(schema.wishLists)
            .where(eq(schema.wishLists.id, giftListOf(made?.listId, wish.listId))),
        );
        // The event the list is for covers it too, once lifted (docs/events.md)
        const listEvents = list.eventId
          ? await tx.select().from(schema.events).where(eq(schema.events.id, list.eventId))
          : [];
        const secret = itemSecret(wish, list, {
          givenAt: contribution.createdAt,
          events: new Map(listEvents.map((event) => [event.id, event])),
          reveals: await revealsOf(
            tx,
            listEvents.map((event) => event.id),
            [list.ownerId],
          ),
        });
        if (isLifted(secret, at)) throw new HttpError(409, "list_closed");
      } else {
        const [event] = await tx
          .select()
          .from(schema.events)
          .where(eq(schema.events.id, contribution.eventId));
        // The secret of the item's owner: each person of an event lifts their own
        const [list] = await tx
          .select({ ownerId: schema.wishLists.ownerId })
          .from(schema.wishLists)
          .where(eq(schema.wishLists.id, wish.listId));
        const ownerId = list?.ownerId ?? "";
        const reveals = event ? await revealsOf(tx, [event.id], [ownerId]) : new Map();
        if (event && isSecretLifted(revealState(event, ownerId, reveals), at)) {
          throw new HttpError(409, "event_closed");
        }
      }

      await tx
        .update(schema.contributions)
        .set({ status: "withdrawn", withdrawnAt: at })
        .where(eq(schema.contributions.id, contribution.id));
      await recordHistory(tx, [
        {
          wishId: contribution.wishId,
          type: "contribution_withdrawn",
          actorId: sessionUser?.id ?? null,
          payload: { contributionId: contribution.id, eventId: contribution.eventId },
          visibility: "sealed",
        },
      ]);
    });
    return reply.status(204).send();
  });

  /**
   * The person's own gifts whose item left the owner's lists (docs/archive-delete.md): archived
   * (the gift is kept and may be taken back) or deleted (the gift was cancelled), so that the page
   * tells them not to buy it. Their gifts only: the ones of their account, and the ones their
   * device proves by the withdraw key. Nothing about anyone else's gifts.
   */
  app.post("/gifts/gone", async (request) => {
    const { link, sessionUser } = shareOf(request);
    const { gifts } = parse(goneInput, request.body);
    const keys = new Map(
      gifts.filter((gift) => isWellFormedToken(gift.key)).map((gift) => [gift.id, hashToken(gift.key)]),
    );
    const mine = or(
      keys.size > 0 ? inArray(schema.contributions.id, [...keys.keys()]) : undefined,
      sessionUser ? eq(schema.contributions.contributorId, sessionUser.id) : undefined,
    );
    if (!mine) return [];
    const rows = await db
      .select({
        contribution: schema.contributions,
        wish: schema.wishes,
        list: schema.wishLists,
        eventDate: schema.events.date,
        madeOn: schema.shareLinks.listId,
      })
      .from(schema.contributions)
      .innerJoin(schema.wishes, eq(schema.wishes.id, schema.contributions.wishId))
      .innerJoin(schema.wishLists, eq(schema.wishLists.id, schema.wishes.listId))
      .leftJoin(schema.events, eq(schema.events.id, schema.wishLists.eventId))
      .leftJoin(schema.shareLinks, eq(schema.shareLinks.id, schema.contributions.shareLinkId))
      .where(and(mine, eq(schema.wishLists.ownerId, link.ownerId)));
    const at = now();
    const goesOn = await continuationsOf(
      db,
      rows.map((row) => row.wish.id),
    );
    return rows.flatMap(({ contribution, wish, list, eventDate, madeOn }) => {
      const proven =
        (sessionUser !== null && contribution.contributorId === sessionUser.id) ||
        (contribution.withdrawKeyHash !== null && keys.get(contribution.id) === contribution.withdrawKeyHash);
      if (!proven) return [];
      const state = goneGift(
        {
          // An item of an archived list is out of the guests' view too
          status: list.archivedAt && !wish.deletedAt ? "archived" : wish.status,
          deletedAt: wish.deletedAt,
          contribution,
          // Given on this link's list, and gone to another one of the owner since
          // (a frozen list still shows it, with the gift)
          movedAway:
            link.scope === "list" &&
            madeOn === link.listId &&
            (wish.listId !== link.listId ||
              (goesOn.has(wish.id) && !frozenBy(eventDate === null ? null : { date: eventDate }, at))),
          continued: goesOn.has(wish.id),
        },
        at,
      );
      if (!state) return [];
      return [
        {
          id: contribution.id,
          itemId: wish.id,
          title: wish.title,
          state,
          eventId: contribution.eventId,
          amountCents: contribution.amountCents === null ? null : cents(contribution.amountCents),
          units: contribution.units,
        },
      ];
    });
  });
};
