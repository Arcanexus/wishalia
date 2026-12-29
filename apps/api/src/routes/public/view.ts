import { type Database, schema } from "@wishalia/db";
import {
  cameAlong,
  canSeeContributions,
  cents,
  fundingSummary,
  giftListOf,
  giverNameShown,
  isSecretLifted,
  isLive,
  stageOf,
  type SecretState,
  type ViewerRole,
} from "@wishalia/domain";
import { and, asc, eq, inArray, isNull, ne } from "drizzle-orm";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";

import { frozenBy } from "../../frozen.js";
import type { Tx } from "../../history.js";
import { HttpError } from "../../http.js";
import { imagesOf, listPictureOf, type Images } from "../../images.js";
import { eventLive, listLive } from "../../live.js";
import { inEvent, type Reveals, revealsOf } from "../../events.js";
import { continuationsOf, originsOf } from "../../origins.js";
import { itemSecret, revealState } from "../../secrets.js";
import type { ShareContext } from "./index.js";

type WishRow = typeof schema.wishes.$inferSelect;
type EventRow = typeof schema.events.$inferSelect;
type LinkRow = ShareContext["link"];

export function shareOf(request: FastifyRequest): ShareContext {
  if (!request.share) throw new HttpError(404, "link_not_found");
  return request.share;
}

/**
 * An item the link opens, or undefined: an item of its list, or of its event. Archived items and
 * archived lists are out of every view; `archived` lets an archived item (never a deleted one) be
 * found, so that a guest can still take back what they had pledged to it.
 */
export async function itemInView(
  tx: Tx,
  link: LinkRow,
  itemId: string,
  { archived = false }: { archived?: boolean } = {},
): Promise<WishRow | undefined> {
  const shown = (id: string) =>
    and(
      eq(schema.wishes.id, id),
      archived ? isNull(schema.wishes.deletedAt) : ne(schema.wishes.status, "archived"),
    );
  const [row] = await tx
    .select({ wish: schema.wishes, listEventId: schema.wishLists.eventId })
    .from(schema.wishes)
    .innerJoin(schema.wishLists, eq(schema.wishLists.id, schema.wishes.listId))
    // An archived list is out of a list link's view; an event link still finds its archived items
    .where(
      and(
        shown(itemId),
        archived && link.scope === "event" ? undefined : isNull(schema.wishLists.archivedAt),
      ),
    );
  const wish = row?.wish;
  if (!wish) return undefined;
  // A volume is seen through its series (docs/series.md): an archived series hides its volumes
  if (wish.parentId) {
    const [series] = await tx
      .select({ id: schema.wishes.id })
      .from(schema.wishes)
      .where(shown(wish.parentId));
    if (!series) return undefined;
  }
  if (link.scope === "list" && link.listId) return wish.listId === link.listId ? wish : undefined;
  if (link.scope === "event" && link.eventId) {
    // Every item of a list for the event is in it (docs/events.md)
    if (row.listEventId === link.eventId) return wish;
    // The event selects the series, and with it every volume
    const [selected] = await tx
      .select({ wishId: schema.eventWishes.wishId })
      .from(schema.eventWishes)
      .where(
        and(
          eq(schema.eventWishes.eventId, link.eventId),
          eq(schema.eventWishes.wishId, wish.parentId ?? wish.id),
        ),
      );
    return selected ? wish : undefined;
  }
  return undefined;
}

/**
 * The events an item is in, by date: those that selected it (a volume, its series) and the event
 * of its list (docs/events.md). Only events its owner is one of the people of.
 */
export async function eventsOfItems(
  tx: Tx,
  items: readonly Pick<WishRow, "id" | "parentId" | "listId">[],
  lists: ReadonlyMap<string, Pick<ListRow, "id" | "ownerId" | "eventId">>,
): Promise<Map<string, EventRow[]>> {
  const found = new Map<string, EventRow[]>();
  if (items.length === 0) return found;
  const heads = [...new Set(items.map((item) => item.parentId ?? item.id))];
  const listEventIds = [
    ...new Set([...lists.values()].map((list) => list.eventId).filter((id) => id !== null)),
  ];
  const [selected, ofLists, members] = await Promise.all([
    tx
      .select({ wishId: schema.eventWishes.wishId, event: schema.events })
      .from(schema.eventWishes)
      .innerJoin(schema.events, eq(schema.events.id, schema.eventWishes.eventId))
      .where(inArray(schema.eventWishes.wishId, heads)),
    listEventIds.length > 0
      ? tx.select().from(schema.events).where(inArray(schema.events.id, listEventIds))
      : Promise.resolve([] as EventRow[]),
    tx
      .select({ eventId: schema.eventMembers.eventId, userId: schema.eventMembers.userId })
      .from(schema.eventMembers)
      .where(
        inArray(schema.eventMembers.userId, [...new Set([...lists.values()].map((list) => list.ownerId))]),
      ),
  ]);
  const isMember = new Set(members.map((row) => `${row.eventId}:${row.userId}`));
  const byHead = new Map<string, EventRow[]>();
  for (const row of selected) byHead.set(row.wishId, [...(byHead.get(row.wishId) ?? []), row.event]);
  const listEvents = new Map(ofLists.map((event) => [event.id, event]));
  for (const item of items) {
    const list = lists.get(item.listId);
    if (!list) continue;
    const events = new Map<string, EventRow>();
    for (const event of byHead.get(item.parentId ?? item.id) ?? []) events.set(event.id, event);
    const own = list.eventId ? listEvents.get(list.eventId) : undefined;
    if (own) events.set(own.id, own);
    found.set(
      item.id,
      [...events.values()]
        .filter((event) => isMember.has(`${event.id}:${list.ownerId}`))
        .sort((a, b) => a.date.localeCompare(b.date)),
    );
  }
  return found;
}

/** The events of one item, for the contribution picker of a list link. */
export async function eventsOfItem(tx: Tx, wish: WishRow, list: ListRow): Promise<EventRow[]> {
  return (await eventsOfItems(tx, [wish], new Map([[list.id, list]]))).get(wish.id) ?? [];
}

interface ContributionRow {
  id: string;
  wishId: string;
  eventId: string | null;
  contributorId: string | null;
  contributorName: string | null;
  guestName: string | null;
  amountCents: number | null;
  units: number | null;
  message: string | null;
  anonymous: boolean;
  event: EventRow | null;
  createdAt: Date;
  /** The list of the link it came through: the list it was made on (docs/move-copy.md). */
  linkListId: string | null;
  /** Given on the wish this one goes on from (docs/move-copy.md). */
  carried: boolean;
}

interface ViewData {
  title:
    | {
        kind: "list";
        id: string;
        name: string;
        theme: "neutral" | "christmas" | null;
        icon: string | null;
        imageKey: string | null;
      }
    | {
        kind: "event";
        event: EventRow;
      };
  ownerName: string;
  /** User id → display name: the owners of the lists shown (an event may hold several). */
  ownerNames: Map<string, string>;
  /** `${eventId}:${userId}` → when that person lifted their secret of that event. */
  reveals: Reveals;
  items: WishRow[];
  /** Item id → the events it is in. */
  itemEvents: Map<string, EventRow[]>;
  /** Item id → its active contributions, every event. */
  contributions: Map<string, ContributionRow[]>;
  /** List id → the list, for the secret of the contributions without an event. */
  lists: Map<string, ListRow>;
  /** Event id → the event, of those lists. */
  listEvents: Map<string, EventRow>;
}

type ListRow = typeof schema.wishLists.$inferSelect;

/**
 * Without the wishes transferred since (docs/move-copy.md): they are given where they went. A
 * frozen list still shows everything it held.
 */
async function withoutTransferred(db: Database, items: WishRow[], now: Date): Promise<WishRow[]> {
  const goesOn = await continuationsOf(
    db,
    items.map((item) => item.id),
  );
  if (goesOn.size === 0) return items;
  const rows = await db
    .select({ id: schema.wishLists.id, date: schema.events.date })
    .from(schema.wishLists)
    .innerJoin(schema.events, eq(schema.events.id, schema.wishLists.eventId))
    .where(inArray(schema.wishLists.id, [...new Set(items.map((item) => item.listId))]));
  const frozen = new Set(rows.filter((row) => frozenBy(row, now)).map((row) => row.id));
  const gone = (id: string | null, listId: string) => id !== null && goesOn.has(id) && !frozen.has(listId);
  return items.filter((item) => !gone(item.id, item.listId) && !gone(item.parentId, item.listId));
}

async function loadView(db: Database, link: LinkRow, now: Date): Promise<ViewData> {
  const [owner] = await db
    .select({ displayName: schema.users.displayName })
    .from(schema.users)
    .where(eq(schema.users.id, link.ownerId));
  if (!owner) throw new HttpError(404, "link_not_found");

  let title: ViewData["title"];
  let items: WishRow[];
  let titleList: ListRow | null = null;
  if (link.scope === "list" && link.listId) {
    const [list] = await db
      .select()
      .from(schema.wishLists)
      .where(and(eq(schema.wishLists.id, link.listId), isNull(schema.wishLists.archivedAt)));
    if (!list) throw new HttpError(404, "link_not_found");
    title = {
      kind: "list",
      id: list.id,
      name: list.name,
      theme: list.theme,
      icon: list.icon,
      imageKey: list.imageKey,
    };
    items = await db
      .select()
      .from(schema.wishes)
      .where(and(eq(schema.wishes.listId, list.id), ne(schema.wishes.status, "archived")))
      .orderBy(asc(schema.wishes.position), asc(schema.wishes.createdAt));
    // The volumes of an archived series leave with it
    const shown = new Set(items.map((item) => item.id));
    items = items.filter((item) => item.parentId === null || shown.has(item.parentId));
    titleList = list;
  } else if (link.scope === "event" && link.eventId) {
    const [event] = await db.select().from(schema.events).where(eq(schema.events.id, link.eventId));
    if (!event) throw new HttpError(404, "link_not_found");
    title = { kind: "event", event };
    // Everyone's: the lists for the event and the items chosen for it, person by person, then in
    // each one's order (docs/events.md); a series selected brings its volumes
    const rows = await db
      .select({ wish: schema.wishes })
      .from(schema.wishes)
      .innerJoin(schema.wishLists, eq(schema.wishLists.id, schema.wishes.listId))
      .innerJoin(
        schema.eventMembers,
        and(
          eq(schema.eventMembers.eventId, event.id),
          eq(schema.eventMembers.userId, schema.wishLists.ownerId),
        ),
      )
      .where(inEvent(event.id))
      .orderBy(
        asc(schema.eventMembers.joinedAt),
        asc(schema.wishLists.position),
        asc(schema.wishes.position),
        asc(schema.wishes.createdAt),
      );
    items = rows.map((row) => row.wish);
    const shown = new Set(items.map((item) => item.id));
    items = items.filter((item) => item.parentId === null || shown.has(item.parentId));
  } else {
    throw new HttpError(404, "link_not_found");
  }

  items = await withoutTransferred(db, items, now);

  const ids = items.map((item) => item.id);
  const listIds = [...new Set(items.map((item) => item.listId))];
  const lists = new Map<string, ListRow>();
  // The list of a list link, even empty: its event says when it ends
  if (titleList) lists.set(titleList.id, titleList);
  if (listIds.length > 0) {
    for (const row of await db.select().from(schema.wishLists).where(inArray(schema.wishLists.id, listIds))) {
      lists.set(row.id, row);
    }
  }
  const contributions = new Map<string, ContributionRow[]>();
  const itemEvents = await eventsOfItems(db, items, lists);
  const ownerIds = [...new Set([...lists.values()].map((list) => list.ownerId))];
  const ownerNames = new Map<string, string>([[link.ownerId, owner.displayName]]);
  const missing = ownerIds.filter((id) => !ownerNames.has(id));
  if (missing.length > 0) {
    const rows = await db
      .select({ id: schema.users.id, displayName: schema.users.displayName })
      .from(schema.users)
      .where(inArray(schema.users.id, missing));
    for (const row of rows) ownerNames.set(row.id, row.displayName);
  }
  const eventIds = new Set<string>();
  if (title.kind === "event") eventIds.add(title.event.id);
  for (const events of itemEvents.values()) for (const event of events) eventIds.add(event.id);
  if (ids.length > 0) {
    // What was given before a wish was transferred counts for it too
    const origins = await originsOf(db, items);
    /** Origin id → the items shown that go on from it, and the list it stays on. */
    const readers = new Map<string, { itemId: string; listId: string }[]>();
    for (const [itemId, before] of origins) {
      for (const { id, listId } of before) readers.set(id, [...(readers.get(id) ?? []), { itemId, listId }]);
    }
    const shown = new Set(ids);
    const rows = await db
      .select({
        id: schema.contributions.id,
        wishId: schema.contributions.wishId,
        eventId: schema.contributions.eventId,
        contributorId: schema.contributions.contributorId,
        contributorName: schema.users.displayName,
        guestName: schema.contributions.guestName,
        amountCents: schema.contributions.amountCents,
        units: schema.contributions.units,
        message: schema.contributions.message,
        anonymous: schema.contributions.anonymous,
        event: schema.events,
        createdAt: schema.contributions.createdAt,
        linkListId: schema.shareLinks.listId,
      })
      .from(schema.contributions)
      .leftJoin(schema.events, eq(schema.events.id, schema.contributions.eventId))
      .leftJoin(schema.shareLinks, eq(schema.shareLinks.id, schema.contributions.shareLinkId))
      .leftJoin(schema.users, eq(schema.users.id, schema.contributions.contributorId))
      .where(
        and(
          inArray(schema.contributions.wishId, [...new Set([...ids, ...readers.keys()])]),
          eq(schema.contributions.status, "active"),
        ),
      )
      .orderBy(asc(schema.contributions.createdAt));
    const give = (itemId: string, row: ContributionRow) =>
      contributions.set(itemId, [...(contributions.get(itemId) ?? []), row]);
    /** The lists the gifts that came along were made on: they keep their secret. */
    const madeOn = new Set<string>();
    for (const row of rows) {
      if (shown.has(row.wishId)) give(row.wishId, { ...row, carried: false });
      if (row.linkListId) madeOn.add(row.linkListId);
      for (const { itemId, listId } of readers.get(row.wishId) ?? []) {
        // Through an event's link, made on the list the wish was on
        give(itemId, { ...row, linkListId: row.linkListId ?? listId, carried: true });
        madeOn.add(row.linkListId ?? listId);
      }
      if (row.eventId) eventIds.add(row.eventId);
    }
    const giftLists = [...madeOn].filter((id) => !lists.has(id));
    if (giftLists.length > 0) {
      for (const row of await db
        .select()
        .from(schema.wishLists)
        .where(inArray(schema.wishLists.id, giftLists))) {
        lists.set(row.id, row);
      }
    }
  }
  // The events of all those lists: their secret also covers the gifts made without an event before
  // it was lifted (docs/events.md)
  const listEventIds = [...new Set([...lists.values()].flatMap((list) => list.eventId ?? []))];
  const listEvents = new Map<string, EventRow>();
  if (listEventIds.length > 0) {
    for (const event of await db
      .select()
      .from(schema.events)
      .where(inArray(schema.events.id, listEventIds))) {
      listEvents.set(event.id, event);
      eventIds.add(event.id);
    }
  }
  const reveals = await revealsOf(db, [...eventIds], ownerIds);
  return {
    title,
    ownerName: owner.displayName,
    ownerNames,
    reveals,
    items,
    itemEvents,
    contributions,
    lists,
    listEvents,
  };
}

/**
 * The funding of an item, or null when the viewer may not see it. The single rule decides, for
 * every secret that covers the item: its events, and the item itself for the contributions made
 * without an event (lifted when the owner marks it received). One kept secret hides the whole
 * funding, since totals and states would give it away.
 */
function publicFunding(
  wish: WishRow,
  lists: Map<string, ListRow>,
  events: EventRow[],
  contributions: ContributionRow[],
  context: {
    viewer: ViewerRole;
    sessionUserId: string | null;
    now: Date;
    open: boolean;
    eventId?: string;
    reveals: Reveals;
    listEvents: Map<string, EventRow>;
  },
) {
  const { viewer, sessionUserId, now, open, eventId, reveals, listEvents } = context;
  // The item's owner's own secrets (docs/events.md): a list that cannot be found keeps them all
  const ownerId = lists.get(wish.listId)?.ownerId ?? "";
  // Every secret that covers this item: its events, the events of its contributions, and the item
  // itself for the contributions without an event, or when it is in no event at all
  const relevant = new Map<string, SecretState>();
  for (const event of events) relevant.set(event.id, revealState(event, ownerId, reveals));
  for (const contribution of contributions) {
    if (contribution.event)
      relevant.set(contribution.event.id, revealState(contribution.event, ownerId, reveals));
  }
  // A list that cannot be found keeps the secret
  const listSecret = (listId: string, givenAt?: Date): SecretState => {
    const list = lists.get(listId);
    const gift = givenAt && { givenAt, events: listEvents, reveals };
    return list
      ? itemSecret(wish, list, gift)
      : { mode: "manual", itemReceived: false, listRevealedAt: null };
  };
  if (events.length === 0) relevant.set("item", listSecret(wish.listId));
  // A gift without an event keeps the secret of the list it was made on (docs/move-copy.md), as of
  // the day it was made
  for (const contribution of contributions) {
    if (contribution.eventId !== null) continue;
    const made = giftListOf(contribution.linkListId, wish.listId);
    relevant.set(`gift:${contribution.id}`, listSecret(made, contribution.createdAt));
  }
  const visible = [...relevant.values()].every((state) => canSeeContributions(viewer, state, now));
  if (!visible) return null;

  const funding = contributions.map((contribution) => ({
    eventId: contribution.eventId,
    status: "active" as const,
    amountCents: contribution.amountCents === null ? null : cents(contribution.amountCents),
    units: contribution.units,
  }));
  const wishFunding = {
    kind: wish.kind,
    repeatable: wish.repeatable,
    targetCents: wish.targetCents === null ? null : cents(wish.targetCents),
    quantity: wish.quantity,
    priceCents: wish.priceCents === null ? null : cents(wish.priceCents),
  };
  return {
    ...fundingSummary(wishFunding, funding, eventId),
    // Names only, none for an anonymous contribution, and only one's own on an open link: amounts
    // and messages stay with their author
    contributors: contributions.map((contribution) => {
      const mine = sessionUserId !== null && contribution.contributorId === sessionUserId;
      return {
        name: giverNameShown({
          openLink: open,
          anonymous: contribution.anonymous,
          mine,
          name: contribution.contributorName ?? contribution.guestName,
          cameAlong: cameAlong(contribution.linkListId, wish.listId),
        }),
        mine,
      };
    }),
    mine: contributions
      // One that came along is taken back where it was given, not here
      .filter(
        (contribution) =>
          !contribution.carried && sessionUserId !== null && contribution.contributorId === sessionUserId,
      )
      .map((contribution) => ({
        id: contribution.id,
        eventId: contribution.eventId,
        amountCents: contribution.amountCents,
        units: contribution.units,
        message: contribution.message,
        anonymous: contribution.anonymous,
      })),
  };
}

/** An event as the guests see it: it takes gifts until its day is over (docs/frozen-lists.md). */
const publicEvent = (event: EventRow, now: Date) => ({
  id: event.id,
  name: event.name,
  kind: event.kind,
  date: event.date,
  open: !frozenBy(event, now),
  /** A public event: anyone signed in may join it, from the management app. */
  joinable: event.visibility === "public",
});

/**
 * What a guest sees through their link. The order is the owner's, never the funding state: the
 * public view sorts complete items last itself, so that the owner's view gives nothing away.
 */
/** The steps the guests see: only those still on their way, never why a link failed. */
function liveStage(wish: WishRow): "reading" | "images" | null {
  const stage = stageOf(wish.enrichment, wish.enrichmentStep);
  return isLive(stage) ? (stage as "reading" | "images") : null;
}

export const viewRoutes: FastifyPluginAsync<{
  db: Database;
  now: () => Date;
  images: Images | null;
}> = async (app, { db, now, images }) => {
  /** What changed, in a few bytes: the page asks it while items are completed (docs/live-updates.md). */
  app.get("/live", async (request, reply) => {
    const { link } = shareOf(request);
    reply.header("cache-control", "private, no-store");
    if (link.scope === "list" && link.listId) {
      const [list] = await db
        .select({ id: schema.wishLists.id })
        .from(schema.wishLists)
        .where(and(eq(schema.wishLists.id, link.listId), isNull(schema.wishLists.archivedAt)));
      if (!list) throw new HttpError(404, "link_not_found");
      return listLive(db, list.id);
    }
    if (link.scope === "event" && link.eventId) return eventLive(db, link.eventId);
    throw new HttpError(404, "link_not_found");
  });

  app.get("/view", async (request) => {
    const { link, open, viewer: linkViewer, viewerOf, sessionUser } = shareOf(request);
    const at = now();
    const data = await loadView(db, link, at);
    const pictures = await imagesOf(db, images, data.items);
    const eventId = data.title.kind === "event" ? data.title.event.id : undefined;
    const events = new Map<string, EventRow>();
    if (data.title.kind === "event") events.set(data.title.event.id, data.title.event);
    else for (const list of data.itemEvents.values()) for (const event of list) events.set(event.id, event);
    // Whose lists are shown: on an event link, everyone's who brought one (docs/events.md)
    const shownLists = [...new Set(data.items.map((item) => item.listId))]
      .map((id) => data.lists.get(id))
      .filter((list): list is ListRow => list !== undefined);
    const ownerIds = [...new Set(shownLists.map((list) => list.ownerId))];
    if (ownerIds.length === 0) ownerIds.push(link.ownerId);
    // On an event link, the page is the owner's only when every list shown is theirs: someone
    // looking at the family's event sees the others' gifts, never their own
    const viewer =
      link.scope === "event"
        ? ownerIds.every((id) => viewerOf(id) === "owner")
          ? "owner"
          : (ownerIds.map(viewerOf).find((role) => role !== "owner") ?? linkViewer)
        : linkViewer;
    const ownerOf = (wish: WishRow) => data.lists.get(wish.listId)?.ownerId ?? link.ownerId;
    /** The lists shown whose event is over: nothing more is given there (docs/frozen-lists.md). */
    const frozen = new Set(
      shownLists
        .filter((list) => list.eventId && frozenBy(data.listEvents.get(list.eventId), at))
        .map((list) => list.id),
    );
    const listEvent = data.title.kind === "list" ? data.lists.get(data.title.id)?.eventId : null;

    const fundings = new Map(
      data.items.map((wish) => [
        wish.id,
        publicFunding(
          wish,
          data.lists,
          data.itemEvents.get(wish.id) ?? [],
          data.contributions.get(wish.id) ?? [],
          {
            viewer: viewerOf(ownerOf(wish)),
            sessionUserId: sessionUser?.id ?? null,
            now: at,
            open,
            reveals: data.reveals,
            listEvents: data.listEvents,
            ...(eventId ? { eventId } : {}),
          },
        ),
      ]),
    );
    // A wish hidden though the secret of its events is lifted has a gift still secret: alone among
    // others shown, it would give that gift away. The owner then sees nothing of any of theirs
    const givenAway = data.items.some((wish) => {
      const ownerId = ownerOf(wish);
      const itemEvents = data.itemEvents.get(wish.id) ?? [];
      return (
        viewerOf(ownerId) === "owner" &&
        fundings.get(wish.id) === null &&
        itemEvents.length > 0 &&
        itemEvents.every((event) => isSecretLifted(revealState(event, ownerId, data.reveals), at))
      );
    });

    return {
      audience: link.audience,
      // The open link of a public list: the page greets everyone, and names nobody else
      open,
      scope: link.scope,
      viewer,
      owner: { displayName: data.ownerName },
      me: sessionUser ? { displayName: sessionUser.displayName } : null,
      list:
        data.title.kind === "list"
          ? {
              id: data.title.id,
              name: data.title.name,
              theme: data.title.theme,
              // Its icon or the owner's image (docs/list-pictures.md), signed thumbnails only
              ...listPictureOf(images, data.title),
              // The event it is for: its day is the list's end date (docs/events.md)
              eventId: listEvent ?? null,
            }
          : null,
      event: data.title.kind === "event" ? publicEvent(data.title.event, at) : null,
      events: [...events.values()].map((event) => publicEvent(event, at)),
      // On an event link, the lists shown and whose they are, so that the page groups the items
      lists:
        link.scope === "event"
          ? shownLists.map((list) => ({
              id: list.id,
              name: list.name,
              ownerName: data.ownerNames.get(list.ownerId) ?? "",
              mine: viewerOf(list.ownerId) === "owner",
              ...listPictureOf(images, list),
            }))
          : [],
      items: data.items.map((wish) => {
        const itemEvents = data.itemEvents.get(wish.id) ?? [];
        const itemViewer = viewerOf(ownerOf(wish));
        return {
          id: wish.id,
          listId: wish.listId,
          kind: wish.kind,
          // The series it is a volume of (docs/series.md): the page shows it inside its card
          parentId: wish.parentId,
          repeatable: wish.repeatable,
          title: wish.title,
          url: wish.url,
          notes: wish.notes,
          // Signed thumbnails only: the guests never learn where the files are
          image: pictures.get(wish.id) ?? null,
          // Being completed from its link: the page follows it live (docs/live-updates.md)
          stage: liveStage(wish),
          priceCents: wish.priceCents,
          targetCents: wish.targetCents,
          quantity: wish.quantity,
          status: wish.status,
          // The viewer's own item, on an event link that shows others' too: nothing to give, nothing seen
          own: itemViewer === "owner",
          /** On a list whose event is over: it takes no more gifts. */
          closed: frozen.has(wish.listId),
          eventIds: itemEvents.map((event) => event.id),
          funding: givenAway && itemViewer === "owner" ? null : (fundings.get(wish.id) ?? null),
        };
      }),
    };
  });
};
