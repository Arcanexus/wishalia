import { LIST_ICONS } from "@wishalia/domain";
import { z } from "zod";

import type { Config } from "../../config.js";
import { addressInput } from "../../addresses.js";
import { eventInput, eventPatch, invitationInput } from "../manage/events.js";
import { imagePatch } from "../manage/item-images.js";
import { itemPatch, quickAddInput, seriesInput, volumeOrderInput, volumesInput } from "../manage/items.js";
import { listInput, listPatch } from "../manage/lists.js";
import { copyInput, transferInput } from "../manage/transfer.js";

type Schema = Record<string, unknown>;

/** A request body, from the zod schema the route validates with: the description cannot drift. */
const body = (schema: z.ZodType): Schema => ({
  required: true,
  content: {
    "application/json": { schema: z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) },
  },
});

const ref = (name: string): Schema => ({ $ref: `#/components/schemas/${name}` });
const json = (schema: Schema, description = "OK"): Schema => ({
  description,
  content: { "application/json": { schema } },
});
const noContent = { description: "Done" };
const uuidParam = (name: string): Schema => ({
  name,
  in: "path",
  required: true,
  schema: { type: "string", format: "uuid" },
});

/** The readable address a DELETE is about (docs/addresses.md). */
const addressToRemove: Schema = {
  name: "address",
  in: "query",
  description: "The one to remove; left out, all of them.",
  schema: { type: "string" },
};

const nullable = (type: string, format?: string): Schema => ({
  type: [type, "null"],
  ...(format ? { format } : {}),
});

const schemas: Record<string, Schema> = {
  Error: {
    type: "object",
    required: ["error"],
    properties: {
      error: { type: "string", examples: ["not_found"] },
      issues: {
        type: "array",
        items: { type: "object", properties: { path: { type: "string" }, message: { type: "string" } } },
      },
    },
  },
  Me: {
    type: "object",
    properties: {
      id: { type: "string", format: "uuid" },
      displayName: { type: "string" },
      email: { type: "string" },
    },
  },
  List: {
    type: "object",
    properties: {
      id: { type: "string", format: "uuid" },
      name: { type: "string" },
      position: { type: "integer" },
      icon: {
        enum: [...LIST_ICONS, null],
        description: "The icon shown next to its name; null shows the default one (gift).",
      },
      image: {
        oneOf: [ref("ImageSources"), { type: "null" }],
        description: "The image the owner sent, shown instead of the icon; null without one.",
      },
      theme: { enum: ["neutral", "christmas", null] },
      revealMode: { enum: ["received", "manual"] },
      secretLifted: { type: "boolean" },
      visibility: {
        enum: ["private", "public"],
        description:
          "Private: share links only. Public: the home page's search finds it, anyone may take part.",
      },
      openUrl: { ...nullable("string"), description: "The open link of a public list; null when private." },
      openAddress: {
        ...nullable("string"),
        description: "Its first readable address (« livres-de-lea »); null without one.",
      },
      openAddressUrl: {
        ...nullable("string"),
        description: "The open link by its first readable address, on the public host.",
      },
      openAddresses: {
        type: "array",
        items: {
          type: "object",
          required: ["address", "url"],
          properties: { address: { type: "string" }, url: { type: "string", format: "uri" } },
        },
        description:
          "All its readable addresses, whole too. A list has 5 at most, those of its share links included.",
      },
      itemCount: { type: "integer", description: "Open items." },
      event: {
        oneOf: [
          {
            type: "object",
            properties: {
              id: { type: "string", format: "uuid" },
              name: { type: "string" },
              kind: { enum: ["birthday", "christmas", "other"] },
              date: { type: "string", format: "date" },
            },
          },
          { type: "null" },
        ],
        description: "The event the list is for: every item of the list is in it. Null for none.",
      },
      endDate: { ...nullable("string", "date"), description: "The day of its event, null without one." },
      frozen: {
        type: "boolean",
        description:
          "Its event is over: nothing in it changes any more (409 list_frozen), but whether an item was received, its archiving and its deletion.",
      },
      createdAt: { type: "string", format: "date-time" },
      archivedAt: nullable("string", "date-time"),
    },
  },
  Item: {
    type: "object",
    description: "An item as its owner sees it: never any contribution data.",
    properties: {
      id: { type: "string", format: "uuid" },
      listId: { type: "string", format: "uuid" },
      kind: {
        enum: ["unique", "quantity", "pool", "series"],
        description: "series: a group of volumes (docs/series.md), given one by one; it has no price or link",
      },
      parentId: {
        ...nullable("string", "uuid"),
        description: "The series this item is a volume of; null for an item of its own",
      },
      repeatable: { type: "boolean" },
      title: { type: "string" },
      url: nullable("string"),
      notes: nullable("string"),
      image: {
        oneOf: [ref("ItemImage"), { type: "null" }],
        description: "The image shown, framed, in three sizes, and the others; null without one.",
      },
      imageCrop: { oneOf: [ref("Crop"), { type: "null" }] },
      priceCents: nullable("integer"),
      targetCents: nullable("integer"),
      quantity: nullable("integer"),
      seriesId: nullable("string", "uuid"),
      seriesNumber: nullable("integer"),
      seriesState: { enum: ["owned", "wanted", "given", null] },
      status: { enum: ["open", "received", "archived"] },
      position: { type: "integer" },
      enrichment: {
        enum: ["pending", "done", "failed", null],
        description: "The completion from the link: pending while the worker has it to do.",
      },
      enrichmentStep: {
        enum: ["images", null],
        description: "While pending: images once the title and price are written and the images load.",
      },
      createdAt: { type: "string", format: "date-time" },
      updatedAt: { type: "string", format: "date-time" },
    },
  },
  ListItem: {
    allOf: [
      ref("Item"),
      {
        type: "object",
        properties: {
          origin: {
            oneOf: [ref("ItemLink"), { type: "null" }],
            description: "The item it was copied from (how: copy) or goes on from (how: continues).",
          },
          continuedIn: {
            oneOf: [ref("ItemLink"), { type: "null" }],
            description:
              "The item it goes on with in another list. This one no longer changes (409 goes_on_elsewhere).",
          },
        },
      },
    ],
  },
  ItemLink: {
    type: "object",
    properties: {
      itemId: { type: "string", format: "uuid" },
      listId: { type: "string", format: "uuid" },
      listName: { type: "string" },
      how: { enum: ["copy", "continues"], description: "On an origin only." },
    },
  },
  ImageSources: {
    type: "object",
    description:
      "Signed thumbnail paths (WebP), to read on the management app's host: " +
      "small 192 px and medium 480 px squares, large up to 1200 px, whole.",
    properties: {
      small: { type: "string", examples: ["/img/<signature>/rs:fill:192:192:0/<source>.webp"] },
      medium: { type: "string" },
      large: { type: "string" },
    },
  },
  ItemImage: {
    allOf: [
      ref("ImageSources"),
      {
        type: "object",
        properties: {
          gallery: {
            type: "array",
            maxItems: 7,
            items: { type: "string" },
            description: "The item's other images, whole (large size), in the order of its page.",
          },
        },
      },
    ],
  },
  Crop: {
    type: "object",
    description: "A frame, as fractions (0 to 1) of the image's width and height.",
    properties: {
      x: { type: "number" },
      y: { type: "number" },
      width: { type: "number" },
      height: { type: "number" },
    },
  },
  ItemImages: {
    type: "object",
    properties: {
      imageId: nullable("string", "uuid"),
      crop: { oneOf: [ref("Crop"), { type: "null" }] },
      images: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string", format: "uuid" },
            source: { enum: ["page", "upload"] },
            width: nullable("integer"),
            height: nullable("integer"),
            sources: ref("ImageSources"),
          },
        },
      },
    },
  },
  HistoryEntry: {
    type: "object",
    description: "Contributions only appear once their secret is lifted.",
    properties: {
      id: { type: "integer" },
      type: { type: "string" },
      at: { type: "string", format: "date-time" },
      actorId: nullable("string", "uuid"),
      payload: { type: "object" },
    },
  },
  EventPreview: {
    type: "object",
    properties: {
      id: { type: "string", format: "uuid" },
      name: { type: "string" },
      kind: { enum: ["birthday", "christmas", "other"] },
      date: { type: "string", format: "date" },
      visibility: { enum: ["private", "public"] },
      organizer: { type: "object", properties: { displayName: { type: "string" } } },
      joined: { type: "boolean" },
      over: { type: "boolean", description: "Its day is over: nobody joins it any more." },
    },
  },
  Event: {
    type: "object",
    properties: {
      id: { type: "string", format: "uuid" },
      name: { type: "string" },
      kind: { enum: ["birthday", "christmas", "other"] },
      date: { type: "string", format: "date" },
      revealDelayDays: { type: "integer" },
      over: {
        type: "boolean",
        description: "Its day is over: its lists are frozen, and it takes no other (409 event_over).",
      },
      revealAvailableAt: {
        type: "string",
        format: "date-time",
        description: "From when the token's owner may lift their secret by hand: the end of the event day.",
      },
      autoRevealOn: {
        ...nullable("string", "date"),
        description: "The day at whose midnight the secret lifts by itself; null for someone who left.",
      },
      canReveal: { type: "boolean" },
      secretLifted: { type: "boolean", description: "Whether the token's owner's own secret is lifted." },
      visibility: {
        enum: ["private", "public"],
        description:
          "private: joined through its invitation link; public: anyone signed in may join and leave.",
      },
      openUrl: { ...nullable("string", "uri"), description: "The open link of a public event." },
      openAddress: nullable("string"),
      openAddressUrl: nullable("string", "uri"),
      openAddresses: {
        type: "array",
        items: {
          type: "object",
          required: ["address", "url"],
          properties: { address: { type: "string" }, url: { type: "string", format: "uri" } },
        },
        description: "All its readable addresses, whole too: 5 at most for an event, share links included.",
      },
      left: { type: "boolean", description: "The token's owner left it: they may still lift their secret." },
      role: {
        enum: ["organizer", "member"],
        description: "organizer: changes the event and invites; member: joined it, may leave it.",
      },
      dateFrozen: {
        type: "boolean",
        description: "Its day is over, or someone's secret is lifted: the date and delay stay.",
      },
      people: {
        type: "array",
        items: {
          type: "object",
          properties: {
            displayName: { type: "string" },
            organizer: { type: "boolean" },
            me: { type: "boolean" },
          },
        },
      },
      lists: {
        type: "array",
        description: "The token owner's lists for this event (never the others').",
        items: {
          type: "object",
          properties: { id: { type: "string", format: "uuid" }, name: { type: "string" } },
        },
      },
    },
  },
};

const list = (name: string) => ({ type: "array", items: ref(name) });

/**
 * The OpenAPI 3.1 description of the REST API v1, served at /v1/openapi.json. The request bodies
 * come from the zod schemas of the routes themselves.
 */
export function openApiDocument(config: Config) {
  return {
    openapi: "3.1.0",
    info: {
      title: `${config.APP_NAME} API`,
      version: "1",
      description:
        "Lists, items and events of the owner of the token, for scripts and home automation. " +
        "Never any contribution data (anti-spoil). Errors are JSON: { error, issues? }.",
    },
    servers: [{ url: `${config.API_ORIGIN ?? "http://localhost:3000"}/v1` }],
    security: [{ token: [] }],
    components: {
      securitySchemes: {
        token: {
          type: "http",
          scheme: "bearer",
          description:
            "A personal access token (wsh_...), made in the management app. Read-only tokens only read. " +
            `${config.API_RATE_LIMIT} requests per minute and per token (429 beyond, with Retry-After).`,
        },
      },
      schemas,
    },
    paths: {
      "/me": { get: { summary: "The owner of the token", responses: { 200: json(ref("Me")) } } },
      "/lists": {
        get: {
          summary: "The lists, in their order; with archived=true, the archived ones (to restore or delete)",
          parameters: [
            {
              name: "archived",
              in: "query",
              required: false,
              schema: { enum: ["true", "false"] },
            },
          ],
          responses: { 200: json(list("List")) },
        },
        post: {
          summary: "Create a list",
          requestBody: body(listInput),
          responses: { 201: json(ref("List"), "Created") },
        },
      },
      "/lists/{listId}": {
        parameters: [uuidParam("listId")],
        patch: {
          summary: "Edit a list; archived: true hides it from the guests, archived: false restores it",
          requestBody: body(listPatch),
          responses: { 200: json(ref("List")) },
        },
        delete: {
          summary:
            "Delete a list for good, with its items: they leave every screen, event and link, and cannot be restored",
          responses: { 204: noContent, 404: json(ref("Error"), "Unknown or already deleted") },
        },
      },
      "/lists/{listId}/image": {
        parameters: [uuidParam("listId")],
        put: {
          summary:
            "Send the list's own image (JPEG, PNG, WebP, GIF, AVIF or HEIC; 10 MB at most), shown instead of its icon",
          requestBody: {
            required: true,
            content: { "image/*": { schema: { type: "string", format: "binary" } } },
          },
          responses: {
            200: json(ref("List")),
            413: json(ref("Error"), "Over 10 MB"),
            415: json(ref("Error"), "Not an accepted image"),
            503: json(ref("Error"), "Images are off on this server"),
          },
        },
        delete: {
          summary: "Remove the list's own image: its icon shows again",
          responses: {
            200: json(ref("List")),
            404: json(ref("Error"), "No image sent for this list"),
            503: json(ref("Error"), "Images are off on this server"),
          },
        },
      },
      "/lists/{listId}/address": {
        parameters: [uuidParam("listId")],
        put: {
          summary:
            "Give a public list's open link a readable address (« /livres-de-lea » on the public host). " +
            "What is sent is normalised: lowercase, no accents, hyphens between words, 4 to 40 characters. " +
            "replaces names the address it takes the place of, which leads to the new one for 30 days; " +
            "null adds one, up to 5 for the list; left out, it takes the place of the first one",
          requestBody: body(addressInput),
          responses: {
            200: json(ref("List")),
            400: json(ref("Error"), "Not an address: reason is too_short, too_long, invalid or reserved"),
            409: json(
              ref("Error"),
              "Taken (address_taken, with suggestions), one too many (too_many_addresses), " +
                "or the list is private (list_not_public)",
            ),
            429: json(ref("Error"), "Too many tries in a minute"),
          },
        },
        delete: {
          summary:
            "Remove the readable address named, or all of them: the open link keeps working by its long address",
          parameters: [addressToRemove],
          responses: { 200: json(ref("List")), 404: json(ref("Error"), "Not an address of this list") },
        },
      },
      "/lists/{listId}/items": {
        parameters: [uuidParam("listId")],
        get: { summary: "The items of a list", responses: { 200: json(list("ListItem")) } },
      },
      "/lists/{listId}/reveal": {
        parameters: [uuidParam("listId")],
        post: {
          summary: "Lift the secret of the contributions without an event (manual mode)",
          responses: { 200: json(ref("List")), 409: json(ref("Error"), "Not in manual mode") },
        },
      },
      "/lists/{listId}/refresh": {
        parameters: [uuidParam("listId")],
        post: {
          summary:
            "Read the links of the list's open items again (title, price, images), spaced site by site. " +
            "What the owner typed or sent is kept",
          responses: {
            200: json(
              { type: "object", properties: { queued: { type: "integer" } } },
              "How many were queued",
            ),
            429: json(ref("Error"), "Asked too often"),
          },
        },
      },
      "/lists/{listId}/series": {
        parameters: [uuidParam("listId")],
        post: {
          summary:
            "Group items of the list into a new series, where the first of them stood; its name is the one given, or the words their titles share",
          requestBody: body(seriesInput),
          responses: {
            201: json(ref("Item"), "The series"),
            404: json(ref("Error"), "An item is not in this list"),
            409: json(ref("Error"), "A series cannot go into a series"),
          },
        },
      },
      "/items/{itemId}/volumes": {
        parameters: [uuidParam("itemId")],
        post: {
          summary: "Put items of the series' list into it, as its last volumes",
          requestBody: body(volumesInput),
          responses: {
            200: json({ type: "object", properties: { added: { type: "integer" } } }, "How many went in"),
            409: json(ref("Error"), "A series, or an item of another list"),
          },
        },
      },
      "/items/{itemId}/order": {
        parameters: [uuidParam("itemId")],
        put: {
          summary: "Put a series' open volumes in a new order",
          requestBody: body(volumeOrderInput),
          responses: { 204: noContent, 409: json(ref("Error"), "The series changed meanwhile") },
        },
      },
      "/items/{itemId}/ungroup": {
        parameters: [uuidParam("itemId")],
        post: {
          summary: "Undo a series: its volumes become items of their own again, where it stood",
          responses: { 204: noContent, 404: json(ref("Error"), "Not a series") },
        },
      },
      "/items/{itemId}/copy": {
        parameters: [uuidParam("itemId")],
        post: {
          summary:
            "Copy an item to a list (the same one or another): its words, link, images and volumes, nothing given to it. To transfer it with everything, PATCH its listId",
          requestBody: body(copyInput),
          responses: { 201: json(ref("Item"), "The copy"), 404: json(ref("Error"), "No such item or list") },
        },
      },
      "/items/transfer": {
        post: {
          summary:
            "Send items to a list, one of the owner's or a new one, all of them or none. move: they go on there with everything given to them, and the originals stay on their list, frozen. copy: the same items again, nothing given",
          requestBody: body(transferInput),
          responses: {
            201: json(
              {
                type: "object",
                properties: { listId: { type: "string", format: "uuid" }, items: list("Item") },
              },
              "The items, on that list",
            ),
            404: json(ref("Error"), "An item, a list or an event is missing"),
            409: json(
              ref("Error"),
              "list_frozen or event_over (the target), not_open (an archived item), nothing_to_transfer (a series that already went on elsewhere), changed_meanwhile",
            ),
          },
        },
      },
      "/items": {
        post: {
          summary: "Quick add: a URL and/or text; with parentId, the last volume of that series",
          requestBody: body(quickAddInput),
          responses: { 201: json(ref("Item"), "Created, with duplicateOf") },
        },
      },
      "/items/{itemId}": {
        parameters: [uuidParam("itemId")],
        get: { summary: "An item", responses: { 200: json(ref("Item")) } },
        patch: {
          summary:
            "Edit an item; status archived hides it from the guests, open restores it; another listId transfers it with everything given to it: the answer is the item that goes on there, with its own id",
          requestBody: body(itemPatch),
          responses: { 200: json(ref("Item")) },
        },
        delete: {
          summary:
            "Delete an item for good: it leaves its list, its events and every link, its images go, and it cannot be restored",
          responses: { 204: noContent, 404: json(ref("Error"), "Unknown or already deleted") },
        },
      },
      "/items/{itemId}/refresh": {
        parameters: [uuidParam("itemId")],
        post: {
          summary: "Read the item's link again (title, price, images). What the owner typed or sent is kept",
          responses: {
            200: json(ref("Item"), "Queued, enrichment pending"),
            409: json(ref("Error"), "No link"),
            429: json(ref("Error"), "Asked too often"),
          },
        },
      },
      "/items/{itemId}/history": {
        parameters: [uuidParam("itemId")],
        get: { summary: "The history of an item", responses: { 200: json(list("HistoryEntry")) } },
      },
      "/items/{itemId}/images": {
        parameters: [uuidParam("itemId")],
        get: {
          summary: "The images to choose from: the owner's own, then the page's proposals",
          responses: { 200: json(ref("ItemImages")) },
        },
      },
      "/items/{itemId}/image": {
        parameters: [uuidParam("itemId")],
        put: {
          summary: "Send an image (JPEG, PNG, WebP, GIF, AVIF or HEIC; 10 MB at most), shown at once",
          requestBody: {
            required: true,
            content: { "image/*": { schema: { type: "string", format: "binary" } } },
          },
          responses: {
            200: json(ref("Item")),
            413: json(ref("Error"), "Over 10 MB"),
            415: json(ref("Error"), "Not an accepted image"),
            503: json(ref("Error"), "Images are off on this server"),
          },
        },
        patch: {
          summary: "Choose the image shown (or none) and its frame",
          requestBody: body(imagePatch),
          responses: { 200: json(ref("Item")) },
        },
      },
      "/items/{itemId}/image/upload": {
        parameters: [uuidParam("itemId")],
        delete: {
          summary:
            "Remove the image the owner sent: the page's first image is shown instead, and the link is read again",
          responses: {
            200: json(ref("Item")),
            404: json(ref("Error"), "No image sent for this item"),
            503: json(ref("Error"), "Images are off on this server"),
          },
        },
      },
      "/events": {
        get: {
          summary: "The events the token's owner organises or joined, by date",
          responses: { 200: json(list("Event")) },
        },
        post: {
          summary: "Create an event; with listId, that list is for it at once",
          requestBody: body(eventInput),
          responses: { 201: json(ref("Event"), "Created") },
        },
      },
      "/events/{eventId}": {
        parameters: [uuidParam("eventId")],
        patch: {
          summary: "Edit an event (its organiser only)",
          requestBody: body(eventPatch),
          responses: {
            200: json(ref("Event")),
            403: json(ref("Error"), "Not its organiser"),
            409: json(ref("Error"), "A secret is lifted, or this date or delay would lift it at once"),
          },
        },
      },
      "/events/{eventId}/items": {
        parameters: [uuidParam("eventId")],
        get: {
          summary: "The token owner's items in an event: those of their lists for it, and those chosen",
          responses: { 200: json(list("Item")) },
        },
      },
      "/events/{eventId}/items/{itemId}": {
        parameters: [uuidParam("eventId"), uuidParam("itemId")],
        put: { summary: "Add an item to an event", responses: { 204: noContent } },
        delete: { summary: "Remove an item from an event", responses: { 204: noContent } },
      },
      "/events/{eventId}/reveal": {
        parameters: [uuidParam("eventId")],
        post: {
          summary: "Lift the token owner's own secret of an event",
          responses: { 200: json(ref("Event")), 409: json(ref("Error"), "Too early") },
        },
      },
      "/events/{eventId}/address": {
        parameters: [uuidParam("eventId")],
        put: {
          summary: "A readable address for a public event's open link (organiser only), like a list's",
          requestBody: body(addressInput),
          responses: {
            200: json(ref("Event")),
            400: json(ref("Error"), "Not an address"),
            409: json(ref("Error"), "Taken, one too many, or the event is not public"),
          },
        },
        delete: {
          summary: "Remove the readable address named, or all of them",
          parameters: [addressToRemove],
          responses: { 200: json(ref("Event")), 404: json(ref("Error"), "Not an address of this event") },
        },
      },
      "/events/{eventId}/leave": {
        parameters: [uuidParam("eventId")],
        post: {
          summary: "Leave an event: its secret then lifts by hand only",
          responses: { 200: json(ref("Event")), 403: json(ref("Error"), "Its organiser") },
        },
      },
      "/events/{eventId}/join": {
        parameters: [uuidParam("eventId")],
        get: {
          summary: "A public event, before joining it",
          responses: { 200: json(ref("EventPreview")), 404: json(ref("Error"), "Not a public event") },
        },
        post: {
          summary: "Join a public event, or come back to it",
          responses: {
            200: json(ref("Event")),
            404: json(ref("Error"), "Not a public event"),
            409: json(ref("Error"), "event_over"),
          },
        },
      },
      "/events/{eventId}/invitation": {
        parameters: [uuidParam("eventId")],
        post: {
          summary: "A new invitation link's token (organiser only); it replaces the former one",
          responses: {
            201: json({ type: "object", properties: { token: { type: "string" } } }, "Created"),
            403: json(ref("Error"), "Not its organiser"),
            409: json(ref("Error"), "event_over"),
          },
        },
        delete: {
          summary: "Stop the invitation link (organiser only)",
          responses: { 204: noContent, 403: json(ref("Error"), "Not its organiser") },
        },
      },
      "/events/invitation": {
        post: {
          summary: "What an invitation is for: the event and its organiser",
          requestBody: body(invitationInput),
          responses: {
            200: json(ref("EventPreview")),
            404: json(ref("Error"), "Unknown or replaced invitation"),
          },
        },
      },
      "/events/join": {
        post: {
          summary: "Join the event of an invitation",
          requestBody: body(invitationInput),
          responses: {
            200: json(ref("Event")),
            404: json(ref("Error"), "Unknown or replaced invitation"),
            409: json(ref("Error"), "event_over"),
          },
        },
      },
    },
  };
}
