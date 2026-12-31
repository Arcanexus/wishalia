/**
 * The data model (spec, section 2). Amounts are integers in cents. "Funded" is never stored: it is
 * computed from the contributions by @wishalia/domain.
 */
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigserial,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

/** « series »: a group of volumes (docs/series.md), each one an ordinary wish whose parent it is. */
export const wishKind = pgEnum("wish_kind", ["unique", "quantity", "pool", "series"]);
export const wishStatus = pgEnum("wish_status", ["open", "received", "archived"]);
export const seriesVolumeState = pgEnum("series_volume_state", ["owned", "wanted", "given"]);
export const eventKind = pgEnum("event_kind", ["birthday", "christmas", "other"]);
export const contributionStatus = pgEnum("contribution_status", ["active", "withdrawn"]);
export const shareScope = pgEnum("share_scope", ["list", "event"]);
export const historyVisibility = pgEnum("history_visibility", ["owner", "guests", "sealed"]);
export const listTheme = pgEnum("list_theme", ["neutral", "christmas"]);
export const listRevealMode = pgEnum("list_reveal_mode", ["received", "manual"]);
/** Who finds a list: private (share links only, the default) or public (the home page's search). */
export const listVisibility = pgEnum("list_visibility", ["private", "public"]);
/** Private: joined through its invitation link. Public: anyone signed in may join and leave it. */
export const eventVisibility = pgEnum("event_visibility", ["private", "public"]);
/** Where the completion of an item from its link stands (the worker's queue, docs/enrichment.md). */
export const enrichmentState = pgEnum("enrichment_state", ["pending", "running", "done", "failed"]);
/** The step a running completion is at: the page's words are written, its images are on their way. */
export const enrichmentStep = pgEnum("enrichment_step", ["images"]);
/** A person's theme (docs/branding.md): automatic (Christmas in December), neutral or Christmas. */
export const themeChoice = pgEnum("theme_choice", ["auto", "neutral", "christmas"]);
/** A person's mode: as their device, light or dark. */
export const modeChoice = pgEnum("mode_choice", ["device", "light", "dark"]);

/** An account. Owner of its lists, guest on the others: the role is per list or event. */
export const users = pgTable("users", {
  id: id(),
  // Nullable: an anonymised account keeps its row but loses its email
  email: text("email").unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  displayName: text("display_name").notNull(),
  image: text("image"),
  // Display settings, kept with the account so that they follow the person on every device
  theme: themeChoice("theme").notNull().default("auto"),
  mode: modeChoice("mode").notNull().default("device"),
  // The language chosen with the account (docs/i18n.md): a code of LOCALES in @wishalia/i18n, or
  // null to follow the browser. Text, not an enum: adding a language needs no migration
  locale: text("locale"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  // GDPR: a deleted account is anonymised (email and name cleared), never removed from the history
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});

// Tables of Better Auth (apps/api/src/auth.ts). Names and columns follow its core schema and its
// passkey plugin; the API maps them in the Drizzle adapter.

/** A signed-in device. The cookie holds the signed token; deleting the row signs the device out. */
export const authSessions = pgTable(
  "auth_sessions",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    token: text("token").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("auth_sessions_user_idx").on(table.userId)],
);

/** A way to sign in: the OIDC provider of the owner. No password is ever stored (column unused). */
export const authAccounts = pgTable(
  "auth_accounts",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    // Encrypted by Better Auth (account.encryptOAuthTokens)
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("auth_accounts_user_idx").on(table.userId),
    uniqueIndex("auth_accounts_provider_idx").on(table.providerId, table.accountId),
  ],
);

/** Short-lived secrets: magic links (stored hashed), OAuth state. */
export const authVerifications = pgTable(
  "auth_verifications",
  {
    id: id(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("auth_verifications_identifier_idx").on(table.identifier)],
);

/** A WebAuthn credential (passkey). Only the public key is stored. */
export const authPasskeys = pgTable(
  "auth_passkeys",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name"),
    publicKey: text("public_key").notNull(),
    credentialID: text("credential_id").notNull().unique(),
    counter: integer("counter").notNull(),
    deviceType: text("device_type").notNull(),
    backedUp: boolean("backed_up").notNull(),
    transports: text("transports"),
    aaguid: text("aaguid"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (table) => [index("auth_passkeys_user_idx").on(table.userId)],
);

// Tables of Better Auth's OAuth provider plugin, for the assistants that connect to /mcp
// (docs/mcp.md). The property names are the plugin's field names: the adapter maps them.

/** An application that asked to connect (dynamic registration): what it says of itself, unverified. */
export const oauthClients = pgTable("oauth_clients", {
  id: id(),
  clientId: text("client_id").notNull().unique(),
  // Encrypted by the plugin; null for a public client (PKCE only)
  clientSecret: text("client_secret"),
  clientDiscoveryId: text("client_discovery_id"),
  disabled: boolean("disabled").default(false),
  skipConsent: boolean("skip_consent"),
  enableEndSession: boolean("enable_end_session"),
  subjectType: text("subject_type"),
  scopes: text("scopes").array(),
  clientCredentialsScopes: text("client_credentials_scopes").array(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }),
  name: text("name"),
  uri: text("uri"),
  icon: text("icon"),
  contacts: text("contacts").array(),
  tos: text("tos"),
  policy: text("policy"),
  softwareId: text("software_id"),
  softwareVersion: text("software_version"),
  softwareStatement: text("software_statement"),
  redirectUris: text("redirect_uris").array().notNull(),
  postLogoutRedirectUris: text("post_logout_redirect_uris").array(),
  backchannelLogoutUri: text("backchannel_logout_uri"),
  backchannelLogoutSessionRequired: boolean("backchannel_logout_session_required"),
  tokenEndpointAuthMethod: text("token_endpoint_auth_method"),
  applicationType: text("application_type"),
  jwks: text("jwks"),
  jwksUri: text("jwks_uri"),
  grantTypes: text("grant_types").array(),
  responseTypes: text("response_types").array(),
  requirePKCE: boolean("require_pkce"),
  dpopBoundAccessTokens: boolean("dpop_bound_access_tokens").default(false),
  referenceId: text("reference_id"),
  metadata: jsonb("metadata"),
});

/** What a token opens: only the address of /mcp, written when the API starts. */
export const oauthResources = pgTable("oauth_resources", {
  id: id(),
  identifier: text("identifier").notNull().unique(),
  name: text("name").notNull(),
  accessTokenTtl: integer("access_token_ttl"),
  refreshTokenTtl: integer("refresh_token_ttl"),
  signingAlgorithm: text("signing_algorithm"),
  signingKeyId: text("signing_key_id"),
  allowedScopes: text("allowed_scopes").array(),
  customClaims: jsonb("custom_claims"),
  dpopBoundAccessTokensRequired: boolean("dpop_bound_access_tokens_required").default(false),
  disabled: boolean("disabled").default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }),
  policyVersion: integer("policy_version").default(1),
  metadata: jsonb("metadata"),
});

/** Which application may ask for which resource. The plugin wants the table; with one resource, it stays empty. */
export const oauthClientResources = pgTable(
  "oauth_client_resources",
  {
    id: id(),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClients.clientId, { onDelete: "cascade" }),
    resourceId: text("resource_id")
      .notNull()
      .references(() => oauthResources.identifier, { onDelete: "cascade" }),
    metadata: jsonb("metadata"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (table) => [
    uniqueIndex("oauth_client_resources_pair_idx").on(table.clientId, table.resourceId),
    index("oauth_client_resources_resource_idx").on(table.resourceId),
  ],
);

/** Signed client assertions already used. The plugin wants the table; they are refused, it stays empty. */
export const oauthClientAssertions = pgTable("oauth_client_assertions", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

/** What both kinds of token hold: who gave it, to which application, for what. */
const oauthTokenColumns = () => ({
  id: id(),
  /** SHA-256 of the token, like every secret given to someone. */
  token: text("token").notNull().unique(),
  clientId: text("client_id")
    .notNull()
    .references(() => oauthClients.clientId, { onDelete: "cascade" }),
  sessionId: uuid("session_id").references(() => authSessions.id, { onDelete: "set null" }),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  referenceId: text("reference_id"),
  authorizationCodeId: text("authorization_code_id"),
  resources: text("resources").array(),
  requestedUserInfoClaims: text("requested_user_info_claims").array(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
  revoked: timestamp("revoked", { withTimezone: true }),
  confirmation: jsonb("confirmation"),
  scopes: text("scopes").array().notNull(),
});

/** Renews an access token, and is replaced each time; an old one used again revokes them all. */
export const oauthRefreshTokens = pgTable(
  "oauth_refresh_tokens",
  {
    ...oauthTokenColumns(),
    rotatedAt: timestamp("rotated_at", { withTimezone: true }),
    rotationReplayResponse: text("rotation_replay_response"),
    rotationReplayExpiresAt: timestamp("rotation_replay_expires_at", { withTimezone: true }),
    authTime: timestamp("auth_time", { withTimezone: true }),
  },
  (table) => [
    index("oauth_refresh_tokens_client_idx").on(table.clientId, table.userId),
    index("oauth_refresh_tokens_user_idx").on(table.userId),
    index("oauth_refresh_tokens_session_idx").on(table.sessionId),
    index("oauth_refresh_tokens_code_idx").on(table.authorizationCodeId),
  ],
);

/** What an application calls /mcp with, for an hour. */
export const oauthAccessTokens = pgTable(
  "oauth_access_tokens",
  {
    ...oauthTokenColumns(),
    refreshId: uuid("refresh_id").references(() => oauthRefreshTokens.id, { onDelete: "cascade" }),
  },
  (table) => [
    index("oauth_access_tokens_client_idx").on(table.clientId, table.userId),
    index("oauth_access_tokens_user_idx").on(table.userId),
    index("oauth_access_tokens_session_idx").on(table.sessionId),
    index("oauth_access_tokens_code_idx").on(table.authorizationCodeId),
    index("oauth_access_tokens_refresh_idx").on(table.refreshId),
  ],
);

/** A person's yes to an application: the « Applications connectées » of their settings. */
export const oauthConsents = pgTable(
  "oauth_consents",
  {
    id: id(),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClients.clientId, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    referenceId: text("reference_id"),
    resources: text("resources").array(),
    requestedUserInfoClaims: text("requested_user_info_claims").array(),
    scopes: text("scopes").array().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("oauth_consents_client_idx").on(table.clientId),
    index("oauth_consents_user_idx").on(table.userId),
  ],
);

/** A durable list ("Books", "Home"). */
export const wishLists = pgTable(
  "wish_lists",
  {
    id: id(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id),
    name: text("name").notNull(),
    position: integer("position").notNull().default(0),
    /**
     * A theme the owner forces on everyone who opens the list; null lets each person's choice
     * apply. The light or dark mode always stays personal (docs/branding.md).
     */
    theme: listTheme("theme"),
    /**
     * How the secret of the contributions made without an event lifts: when the owner marks the
     * item received (default), or when they lift the secret of the list themselves.
     */
    revealMode: listRevealMode("reveal_mode").notNull().default("received"),
    /** When the owner lifted the secret of the list (manual mode), null while it is kept. */
    revealedAt: timestamp("revealed_at", { withTimezone: true }),
    /**
     * Private (default): seen only through a share link. Public: the home page's search finds it,
     * and anyone may take part through its open link.
     */
    visibility: listVisibility("visibility").notNull().default("private"),
    /**
     * The icon shown next to its name (docs/list-pictures.md), one of LIST_ICONS of
     * @wishalia/domain; null shows the default one.
     */
    icon: text("icon"),
    /** The image the owner sent instead, its key in the bucket or volume; it wins over the icon. */
    imageKey: text("image_key"),
    /**
     * The event the list is for (docs/events.md): its date is the list's end date, and its items
     * are all in it. An event may hold the lists of several people. Null for a list of no event.
     */
    eventId: uuid("event_id").references((): AnyPgColumn => events.id, { onDelete: "set null" }),
    /**
     * Since when it is for that event: a gift made without an event shows with the event's gifts
     * only if the list was already for it when its secret was lifted.
     */
    eventSince: timestamp("event_since", { withTimezone: true }),
    createdAt: createdAt(),
    /** Archived: hidden from the guests and from the owner's lists, restorable. */
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    /**
     * Deleted for good (docs/archive-delete.md): archived too, out of every screen and API, never
     * restored. The row stays because the history of its items is append-only.
     */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [
    index("wish_lists_owner_idx").on(table.ownerId, table.position),
    index("wish_lists_event_idx").on(table.eventId),
    index("wish_lists_public_idx")
      .on(table.createdAt)
      .where(sql`${table.visibility} = 'public' AND ${table.archivedAt} IS NULL`),
  ],
);

/** An ordered group of items: volumes of a book, comic or manga series, box sets. */
export const series = pgTable("series", {
  id: id(),
  ownerId: uuid("owner_id")
    .notNull()
    .references(() => users.id),
  name: text("name").notNull(),
  kind: text("kind").notNull().default("books"),
  /** Null while the series is still running. */
  totalVolumes: integer("total_volumes"),
  /** ISBN, Open Library, Google Books ids. */
  externalIds: jsonb("external_ids").$type<Record<string, string>>().notNull().default({}),
  createdAt: createdAt(),
});

/** An item of a list. */
export const wishes = pgTable(
  "wishes",
  {
    id: id(),
    listId: uuid("list_id")
      .notNull()
      .references(() => wishLists.id),
    kind: wishKind("kind").notNull().default("unique"),
    /** Never "received": can be given at every event. */
    repeatable: boolean("repeatable").notNull().default(false),
    title: text("title").notNull(),
    /** The raw URL first, cleaned and enriched by the worker. */
    url: text("url"),
    notes: text("notes"),
    /** The image shown, one of its wish_images; null without one. */
    imageId: uuid("image_id").references((): AnyPgColumn => wishImages.id, { onDelete: "set null" }),
    /** The frame the owner chose in it, as fractions of the image: null shows it whole. */
    imageCrop: jsonb("image_crop").$type<{ x: number; y: number; width: number; height: number }>(),
    priceCents: integer("price_cents"),
    /** What the worker last wrote from the page: while the item still has it, a new read may change it. */
    foundTitle: text("found_title"),
    foundPriceCents: integer("found_price_cents"),
    /** Pool only. */
    targetCents: integer("target_cents"),
    /** Quantity only. */
    quantity: integer("quantity"),
    /**
     * The series this wish is a volume of (docs/series.md): a wish of the same list, of kind
     * « series ». Null for a wish of its own. A series has no parent.
     */
    parentId: uuid("parent_id").references((): AnyPgColumn => wishes.id),
    /**
     * The wish this one comes from (docs/move-copy.md): the original of a copy, or the wish it
     * goes on from, transferred here, which stays on its list as it was.
     */
    originId: uuid("origin_id").references((): AnyPgColumn => wishes.id),
    /** It goes on from its origin: what was given to the origin counts for it too. */
    carriesGifts: boolean("carries_gifts").notNull().default(false),
    seriesId: uuid("series_id").references(() => series.id),
    seriesNumber: integer("series_number"),
    seriesState: seriesVolumeState("series_state"),
    status: wishStatus("status").notNull().default("open"),
    position: integer("position").notNull().default(0),
    /** Null without a link to complete from; the worker takes the pending ones. */
    enrichment: enrichmentState("enrichment"),
    enrichmentAttempts: integer("enrichment_attempts").notNull().default(0),
    /** While running: "images" once the title and price are written, null before. */
    enrichmentStep: enrichmentStep("enrichment_step"),
    /** When the worker last took it: a run older than its timeout is taken again. */
    enrichmentAt: timestamp("enrichment_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /**
     * Deleted for good (docs/archive-delete.md): its status is "archived" too, it is out of every
     * screen and API, its link, notes, images and events are gone. The row stays because its
     * history is append-only; its title stays so that a guest who meant to give it is told.
     */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [
    index("wishes_list_idx").on(table.listId, table.position),
    index("wishes_enrichment_idx").on(table.enrichment, table.createdAt),
    index("wishes_series_idx").on(table.seriesId, table.seriesNumber),
    index("wishes_parent_idx").on(table.parentId, table.position),
    index("wishes_origin_idx")
      .on(table.originId)
      .where(sql`${table.originId} IS NOT NULL`),
    check("wishes_origin", sql`NOT ${table.carriesGifts} OR ${table.originId} IS NOT NULL`),
    check("wishes_parent_self", sql`${table.parentId} IS NULL OR ${table.parentId} <> ${table.id}`),
    check(
      "wishes_pool_target",
      sql`${table.kind} <> 'pool' OR ${table.targetCents} IS NULL OR ${table.targetCents} > 0`,
    ),
    check(
      "wishes_quantity",
      sql`${table.kind} <> 'quantity' OR (${table.quantity} IS NOT NULL AND ${table.quantity} > 0)`,
    ),
    check("wishes_amounts", sql`(${table.priceCents} IS NULL OR ${table.priceCents} >= 0)`),
    check("wishes_series", sql`(${table.seriesId} IS NULL) = (${table.seriesNumber} IS NULL)`),
  ],
);

/**
 * A dated occasion. It selects items and holds lists, it does not own them. It may be shared by
 * several people (docs/events.md): its owner organises it (name, type, date, delay), the others
 * joined it through its invitation link; each one brings their own lists and items.
 */
export const events = pgTable(
  "events",
  {
    id: id(),
    /** Who organises it: the one who made it. */
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id),
    name: text("name").notNull(),
    kind: eventKind("kind").notNull().default("other"),
    date: date("date", { mode: "string" }).notNull(),
    revealDelayDays: integer("reveal_delay_days").notNull().default(0),
    /**
     * SHA-256 of the invitation link's token: a signed-in person who opens it joins the event.
     * Null without one; a new link replaces the old one.
     */
    inviteTokenHash: text("invite_token_hash"),
    /** Public: it has an open link (the home page's search gives it), and anyone may join it. */
    visibility: eventVisibility("visibility").notNull().default("private"),
    createdAt: createdAt(),
  },
  (table) => [
    index("events_owner_idx").on(table.ownerId, table.date),
    uniqueIndex("events_invite_idx").on(table.inviteTokenHash),
    check("events_reveal_delay", sql`${table.revealDelayDays} >= 0`),
  ],
);

/**
 * The people of an event, its organiser included. Each one keeps their own secret: lifting it shows
 * them who gave what for their items, never for the others' (anti-spoil, per person).
 */
export const eventMembers = pgTable(
  "event_members",
  {
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    /** When this person lifted the secret of the event for their items, null while it is kept. */
    revealedAt: timestamp("revealed_at", { withTimezone: true }),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
    /**
     * When this person left the event, null while they are in it. Their row stays: their secret
     * then lifts by hand only, never by itself (docs/events.md).
     */
    leftAt: timestamp("left_at", { withTimezone: true }),
  },
  (table) => [
    primaryKey({ columns: [table.eventId, table.userId] }),
    index("event_members_user_idx").on(table.userId),
  ],
);

/** Link between an event and an item. */
export const eventWishes = pgTable(
  "event_wishes",
  {
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    wishId: uuid("wish_id")
      .notNull()
      .references(() => wishes.id),
    position: integer("position").notNull().default(0),
    addedAt: createdAt(),
  },
  (table) => [primaryKey({ columns: [table.eventId, table.wishId] })],
);

/**
 * A personal access token of the REST API v1, made by an owner for a script or home automation.
 * Only the SHA-256 hash of the token is stored; it always expires, and can be read-only.
 */
export const apiTokens = pgTable(
  "api_tokens",
  {
    id: id(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id),
    /** What it is for ("Home Assistant"). */
    name: text("name").notNull(),
    tokenHash: text("token_hash").notNull(),
    /** The first characters of the token, to recognise it in the list ("wsh_Ab3d"). */
    prefix: text("prefix").notNull(),
    readOnly: boolean("read_only").notNull().default(false),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("api_tokens_token_idx").on(table.tokenHash),
    index("api_tokens_owner_idx").on(table.ownerId, table.createdAt),
  ],
);

/**
 * A relative invited to have an account (docs/authentication.md, « Inviting a relative »), by one
 * of the owners. Its link, sent by email only, is kept as a SHA-256 hash. The row goes when the
 * account is made, so that no address stays here longer than needed.
 */
export const accountInvitations = pgTable(
  "account_invitations",
  {
    id: id(),
    /** In lower case, as the accounts' are. */
    email: text("email").notNull(),
    /** How the inviter calls them, the name their account starts with. */
    name: text("name").notNull(),
    tokenHash: text("token_hash").notNull(),
    inviterId: uuid("inviter_id")
      .notNull()
      .references(() => users.id),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("account_invitations_email_idx").on(table.email),
    uniqueIndex("account_invitations_token_idx").on(table.tokenHash),
  ],
);

/** A share link. Only the SHA-256 hash of its token is stored: a database leak opens no list. */
export const shareLinks = pgTable(
  "share_links",
  {
    id: id(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id),
    tokenHash: text("token_hash").notNull(),
    scope: shareScope("scope").notNull(),
    listId: uuid("list_id").references(() => wishLists.id),
    eventId: uuid("event_id").references(() => events.id),
    /** Who it was made for ("Grandma", "The cousins"): links are per guest or group. */
    audience: text("audience").notNull(),
    /**
     * The open link of a public list or event, for anyone: its token in clear, since the owner made
     * it public (the home page's search gives it). Made when it turns public, revoked when it turns
     * private. Null for a link per guest or group, of which only the hash is kept.
     */
    openToken: text("open_token"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("share_links_token_idx").on(table.tokenHash),
    check(
      "share_links_open_list",
      sql`${table.openToken} IS NULL OR (${table.scope} = 'list' AND ${table.listId} IS NOT NULL) OR (${table.scope} = 'event' AND ${table.eventId} IS NOT NULL)`,
    ),
    check(
      "share_links_target",
      sql`(${table.scope} = 'list' AND ${table.listId} IS NOT NULL AND ${table.eventId} IS NULL) OR (${table.scope} = 'event' AND ${table.eventId} IS NOT NULL AND ${table.listId} IS NULL)`,
    ),
  ],
);

/**
 * A readable address of a share link (docs/addresses.md): « /noel-de-lea » on the public host opens
 * what the link opens. One current address per link; an address given up stays its owner's for
 * ADDRESS_HOLD_DAYS (@wishalia/domain), leading to the link's new address, then anyone may take it.
 * Unlike the token, it is kept in clear: it is meant to be read, typed and printed.
 */
export const shareAddresses = pgTable(
  "share_addresses",
  {
    /** Normalised: lowercase letters, digits and single hyphens (addressProblem of the domain). */
    address: text("address").primaryKey(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id),
    shareLinkId: uuid("share_link_id")
      .notNull()
      .references(() => shareLinks.id),
    createdAt: createdAt(),
    /** When it stopped being the link's address (changed, removed, link revoked); null while it is. */
    releasedAt: timestamp("released_at", { withTimezone: true }),
    /** The address that took its place, where its guests go while it is held; null when removed. */
    replacedBy: text("replaced_by"),
  },
  (table) => [
    index("share_addresses_link_idx").on(table.shareLinkId),
    check(
      "share_addresses_form",
      sql`${table.address} ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(${table.address}) BETWEEN 4 AND 40`,
    ),
  ],
);

/** A guest's contribution to an item, within an event. A pledge: the money is settled outside. */
export const contributions = pgTable(
  "contributions",
  {
    id: id(),
    wishId: uuid("wish_id")
      .notNull()
      .references(() => wishes.id),
    /** Null without an event: a list is not always tied to one. The item then keeps the secret. */
    eventId: uuid("event_id").references(() => events.id),
    /** Null for a guest without an account, who then gives a name. */
    contributorId: uuid("contributor_id").references(() => users.id),
    guestName: text("guest_name"),
    shareLinkId: uuid("share_link_id").references(() => shareLinks.id),
    /** Pool: the amount pledged. */
    amountCents: integer("amount_cents"),
    /** Unique and quantity: the copies reserved. */
    units: integer("units"),
    status: contributionStatus("status").notNull().default("active"),
    message: text("message"),
    anonymous: boolean("anonymous").notNull().default(false),
    /**
     * SHA-256 of the key that lets a guest without an account withdraw their contribution. The key
     * itself is given once, when the contribution is made, and kept on their device.
     */
    withdrawKeyHash: text("withdraw_key_hash"),
    createdAt: createdAt(),
    withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }),
  },
  (table) => [
    index("contributions_wish_idx").on(table.wishId, table.eventId),
    check("contributions_who", sql`${table.contributorId} IS NOT NULL OR ${table.guestName} IS NOT NULL`),
    check(
      "contributions_what",
      sql`(${table.amountCents} IS NOT NULL AND ${table.amountCents} > 0) OR (${table.units} IS NOT NULL AND ${table.units} > 0)`,
    ),
  ],
);

/**
 * The append-only history of the items. A trigger (migration 0001) rejects any UPDATE or DELETE:
 * the only change allowed is the anonymisation of a deleted account, done on `users`.
 */
export const itemEvents = pgTable(
  "item_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    wishId: uuid("wish_id")
      .notNull()
      .references(() => wishes.id),
    type: text("type").notNull(),
    actorId: uuid("actor_id").references(() => users.id),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    visibility: historyVisibility("visibility").notNull(),
  },
  (table) => [index("item_events_wish_idx").on(table.wishId, table.at)],
);

/** Where an image of an item comes from: its link's page (the worker) or the owner. */
export const imageSource = pgEnum("image_source", ["page", "upload"]);

/**
 * The images of an item (spec §6, docs/images.md): the ones the worker took from the page of its
 * link (3 or 4 to choose from) and the ones the owner sent. The files are in the S3 bucket under
 * `key`; imgproxy makes the thumbnails. The item shows one of them (wishes.image_id).
 */
export const wishImages = pgTable(
  "wish_images",
  {
    id: id(),
    wishId: uuid("wish_id")
      .notNull()
      .references(() => wishes.id),
    source: imageSource("source").notNull(),
    /** The object in the bucket, never given to a browser (they get signed imgproxy paths). */
    key: text("key").notNull().unique(),
    contentType: text("content_type").notNull(),
    bytes: integer("bytes").notNull(),
    width: integer("width"),
    height: integer("height"),
    /** Order of the proposals, as the page gave them. */
    position: integer("position").notNull().default(0),
    createdAt: createdAt(),
  },
  (table) => [index("wish_images_wish_idx").on(table.wishId, table.position)],
);

/** History entry types (spec, section 7). */
export const ITEM_EVENT_TYPES = [
  "created",
  "updated",
  "price_changed",
  "moved",
  "added_to_event",
  "removed_from_event",
  "contribution_added",
  "contribution_updated",
  "contribution_withdrawn",
  "reserved",
  "received",
  "archived",
  "deleted",
  "enriched",
  "image_changed",
  "refresh_requested",
  /** Put into a series (payload: the series), or taken out of one (docs/series.md). */
  "grouped",
  "ungrouped",
  /** Copied to a list (docs/move-copy.md): on the original, payload the copy and its list. */
  "copied",
  /** Goes on in another list, and stays frozen on its own (docs/move-copy.md): payload like copied. */
  "transferred",
] as const;
export type ItemEventType = (typeof ITEM_EVENT_TYPES)[number];
