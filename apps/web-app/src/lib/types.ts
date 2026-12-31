import type { LocaleChoice } from "@wishalia/i18n";

/** What the management app reads from /manage (docs/api.md). Never any contribution data. */

export interface Me {
  id: string;
  displayName: string;
  email: string;
  theme: "auto" | "neutral" | "christmas";
  mode: "device" | "light" | "dark";
  /** The language chosen with the account; « auto » follows the browser (docs/i18n.md). */
  locale: LocaleChoice;
  /**
   * What this server offers them: images need its S3 bucket and imgproxy, only an owner invites,
   * assistants need the API's host.
   */
  features?: { images: boolean; invitations?: boolean; mcp?: boolean };
  /** The guests' host, shown before an easy-to-type address (docs/addresses.md). */
  publicOrigin?: string;
}

/** A relative invited to have an account, not there yet (docs/authentication.md). */
export interface AccountInvitation {
  id: string;
  email: string;
  name: string;
  createdAt: string;
  expiresAt: string;
  expired: boolean;
}

export interface List {
  id: string;
  name: string;
  position: number;
  /** The icon shown next to its name (docs/list-pictures.md); null shows the default one. */
  icon: string | null;
  /** The image the owner sent, shown instead of the icon (signed squares under /img). */
  image: ImageSources | null;
  theme: "neutral" | "christmas" | null;
  revealMode: "received" | "manual";
  secretLifted: boolean;
  /** Private: share links only. Public: the home page's search finds it, anyone may take part. */
  visibility: "private" | "public";
  /** The open link of a public list, null while private. */
  openUrl: string | null;
  /** Its first easy-to-type address (docs/addresses.md), « livres-de-lea », and that address whole. */
  openAddress: string | null;
  openAddressUrl: string | null;
  /** All its easy-to-type addresses, the first included. */
  openAddresses: ReadableAddress[];
  itemCount: number;
  /** The event the list is for (docs/events.md): its day is the list's end date. */
  event: { id: string; name: string; kind: EventKind; date: string } | null;
  endDate: string | null;
  /** Its event is over: nothing of it changes any more (docs/frozen-lists.md). */
  frozen: boolean;
  createdAt: string;
  archivedAt: string | null;
}

/**
 * A list of someone else's where the person gave, signed in (docs/participations.md): only their
 * own gifts, never anybody else's.
 */
export interface Participation {
  key: string;
  /** « event » when the link opens an event: the lists of several people. */
  kind: "list" | "event";
  name: string;
  owners: string[];
  /** The list's picture; null for an event. */
  picture: { icon: string | null; image: ImageSources | null } | null;
  /** The guests' page of the link; null once the link no longer opens. */
  url: string | null;
  lastAt: string;
  gifts: {
    id: string;
    itemId: string;
    title: string;
    listName: string;
    amountCents: number | null;
    units: number | null;
  }[];
}

/** Another wish this one is linked to, with the list it is on (docs/move-copy.md). */
export interface ItemLink {
  itemId: string;
  listId: string;
  listName: string;
}

export type ItemStatus = "open" | "received" | "archived";

export interface Item {
  id: string;
  listId: string;
  /** On an event's page: in it with its whole list (docs/events.md), or chosen on its own. */
  throughList?: boolean;
  /** « series » groups volumes (docs/series.md): wishes whose parentId it is. */
  kind: "unique" | "quantity" | "pool" | "series";
  /** The series this wish is a volume of, null for a wish of its own. */
  parentId: string | null;
  /** Given again at every occasion: never received. */
  repeatable: boolean;
  title: string;
  url: string | null;
  notes: string | null;
  /** The image shown, framed, in three sizes (signed paths under /img); null without one. */
  image?: ImageSources | null;
  imageCrop?: Crop | null;
  priceCents: number | null;
  /** A pool's target. */
  targetCents: number | null;
  /** How many copies are wanted. */
  quantity: number | null;
  status: ItemStatus;
  position: number;
  /** The completion from the link (title, price): "pending" while the worker has it to do. */
  enrichment?: "pending" | "done" | "failed" | null;
  /** While pending: "images" once the title and price are written and the images are on their way. */
  enrichmentStep?: "images" | null;
  /** On its list: the wish it was copied from, or whose gifts and history it goes on with. */
  origin?: (ItemLink & { how: "copy" | "continues" }) | null;
  /** On a frozen list: where it goes on, once transferred. */
  continuedIn?: ItemLink | null;
  createdAt: string;
}

/** Signed thumbnail paths: small 192 px, medium 480 px (both framed), large whole. */
export interface ImageSources {
  small: string;
  medium: string;
  large: string;
  /** The item's other images, whole: only on an item's image shown (opened big). */
  gallery?: string[];
}

/** A frame, as fractions (0 to 1) of the image's width and height. */
export interface Crop {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The images of an item to choose from: the owner's own, then the page's proposals. */
export interface ItemImages {
  imageId: string | null;
  crop: Crop | null;
  images: {
    id: string;
    source: "page" | "upload";
    width: number | null;
    height: number | null;
    sources: ImageSources;
    /** For a series, the volume an image belongs to (docs/series.md); null for its own. */
    volume?: { id: string; title: string } | null;
  }[];
}

/** The quick add's answer: the item, and the open items that already have its link. */
export type AddedItem = Item & { duplicateOf: string[] };

/** What the quick add action answers (lib/server/items.ts). */
export type AddResult =
  | { item: { id: string; title: string; listId: string }; duplicate: boolean }
  | { error: string; input: string };

export type EventKind = "birthday" | "christmas" | "other";

export interface WishEvent {
  id: string;
  name: string;
  kind: EventKind;
  /** A calendar day, YYYY-MM-DD. */
  date: string;
  revealDelayDays: number;
  /** From when this person may lift the secret by hand: the end of the event day. */
  revealAvailableAt: string;
  /** The day at whose midnight the secret lifts by itself (YYYY-MM-DD); null for who left. */
  autoRevealOn: string | null;
  canReveal: boolean;
  /** This person's own secret: each person of an event lifts their own (docs/events.md). */
  secretLifted: boolean;
  /** organizer: changes it and invites; member: joined it, may leave it. */
  role: "organizer" | "member";
  /** Private: joined through its invitation link. Public: anyone signed in may join and leave. */
  visibility: "private" | "public";
  /** The open link of a public event, its first readable address and that address whole. */
  openUrl: string | null;
  openAddress: string | null;
  openAddressUrl: string | null;
  /** All its easy-to-type addresses, the first included. */
  openAddresses: ReadableAddress[];
  /** This person left it: they only lift their secret, by hand. */
  left: boolean;
  /** Someone lifted their secret: the date and the delay stay as they are. */
  dateFrozen: boolean;
  /** Its day is over: its lists are frozen (docs/frozen-lists.md). */
  over: boolean;
  people: { displayName: string; organizer: boolean; me: boolean }[];
  /** This person's lists for it, never the others'. */
  lists: { id: string; name: string }[];
}

/** What an invitation link, or a public event, is for, before joining. */
export interface Invitation {
  id: string;
  name: string;
  kind: EventKind;
  date: string;
  visibility: "private" | "public";
  organizer: { displayName: string };
  joined: boolean;
  /** Its day is over: nobody joins it any more. */
  over: boolean;
}

export interface HistoryEntry {
  id: number;
  type: string;
  at: string;
  actorId: string | null;
  payload: Record<string, unknown>;
  /** The wish it goes on with, when the entry comes from there (docs/move-copy.md). */
  from?: { itemId: string; listId: string };
}

/** Who gave what to an item of an event, once its secret is lifted. */
export interface Gift {
  /** The event it was given for, null for none. */
  eventId: string | null;
  name: string | null;
  amountCents: number | null;
  units: number | null;
  /** The word the guest left for the owner. */
  message: string | null;
}

export interface ShareLink {
  id: string;
  scope: "list" | "event";
  listId: string | null;
  eventId: string | null;
  /** Who the link is for: « Mamie », « Les cousins ». */
  audience: string;
  expiresAt: string | null;
  revokedAt: string | null;
  active: boolean;
  createdAt: string;
  /** Its first easy-to-type address (docs/addresses.md), « noel-de-lea », and that address whole. */
  address: string | null;
  addressUrl: string | null;
  /** All of them, the first included. */
  addresses: ReadableAddress[];
}

/** A link just made: its address is given once, never listed again. */
export type CreatedShareLink = ShareLink & { token: string; url: string };

export interface ApiToken {
  id: string;
  name: string;
  /** Its first characters, to recognise it: wsh_Ab3d. */
  prefix: string;
  readOnly: boolean;
  expiresAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  active: boolean;
  createdAt: string;
}

/** An application the person allowed to their lists (docs/mcp.md). */
export interface ConnectedApp {
  id: string;
  /** What it says of itself: never verified. */
  name: string | null;
  /** The site it comes from, null for one on a device. */
  site: string | null;
  readOnly: boolean;
  connectedAt: string;
  lastUsedAt: string | null;
}

/** A passkey of the signed-in person, as the settings show it: never its key or credential id. */
export interface Passkey {
  id: string;
  name: string | null;
  createdAt: string | null;
  /** Synced by the phone or computer's password manager (iCloud, Google...), so on all its devices. */
  synced: boolean;
}

/** What the edit form sends back, to fill it in again when something is wrong. */
export interface EditValues {
  title: string;
  url: string;
  price: string;
  notes: string;
  kind: string;
  quantity: string;
  target: string;
  repeatable: boolean;
  listId: string;
}

/** What the fields of a new list send back, to fill them in again when something is wrong. */
export interface NewListValues {
  name: string;
  /** « » for no event, an event's id, or « new » for one made with the list. */
  eventId: string;
  event: { name: string; kind: string; date: string; revealDelayDays: string };
}

/** An easy-to-type address of a link (docs/addresses.md), and that address whole. */
export interface ReadableAddress {
  address: string;
  url: string;
}

/** What a form about an easy-to-type address answered, under `address` in the page's form. */
export interface AddressAnswer {
  /** The link, list or event it is about. */
  id?: string;
  error?: string;
  typed?: string;
  /** The address it was to take the place of; null for one more. */
  replaces?: string | null;
  suggestions?: string[];
  saved?: string;
  removed?: boolean;
}
