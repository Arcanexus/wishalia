import { randomBytes } from "node:crypto";

import { passkey } from "@better-auth/passkey";
import type { Database } from "@wishalia/db";
import { schema } from "@wishalia/db";
import { parseLocale, resolveLocale, type Locale } from "@wishalia/i18n";
import { betterAuth, type BetterAuthPlugin } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { genericOAuth } from "better-auth/plugins/generic-oauth";
import { magicLink } from "better-auth/plugins/magic-link";
import { and, eq, gt } from "drizzle-orm";

import type { Config } from "../config.js";
import { magicLinkMail, type Mailer } from "./mailer.js";
import { mcpAddress, oauthPlugin } from "./oauth.js";

/** Where Better Auth answers, on the API and behind the management app (/auth/* is proxied). */
export const AUTH_BASE_PATH = "/auth";
/** Id of the OIDC provider of the owners, in its callback URL: /auth/callback/oidc. */
export const OIDC_PROVIDER_ID = "oidc";
export const SESSION_DAYS = 30;
const MAGIC_LINK_MINUTES = 15;

export interface AuthDeps {
  config: Config;
  db: Database;
  /** Unset: magic links are off (SMTP_URL missing), except in development where they are logged. */
  mailer?: Mailer | undefined;
  log?: (message: string) => void;
  /** The clock of the invitations. Tests move it. */
  now?: () => Date;
  /** Shared with the device markers; authSecret(config) when left out. */
  secret?: string;
}

/** What a sign-in answers when the address has no account and no invitation: `?error=…`. */
export const INVITATION_ONLY = "INVITATION_ONLY";

/**
 * Who may create an account by themselves: the owners listed in OWNER_EMAILS. Family members are
 * invited by an owner (docs/authentication.md), so a magic link to any other address signs nobody up.
 */
export function mayCreateAccount(config: Config, email: string | null | undefined): boolean {
  return !!email && config.OWNER_EMAILS.includes(email.trim().toLowerCase());
}

/** The invitation still open for an address, if an owner invited it. */
export async function openInvitation(db: Database, email: string, at: Date) {
  const { accountInvitations } = schema;
  const [row] = await db
    .select()
    .from(accountInvitations)
    .where(
      and(eq(accountInvitations.email, email.trim().toLowerCase()), gt(accountInvitations.expiresAt, at)),
    );
  return row;
}

/** Where the magic links go: SMTP, or the log in development. Undefined when emails are off. */
export function appMailer(
  config: Config,
  mailer: Mailer | undefined,
  log: (message: string) => void,
): Mailer | undefined {
  if (mailer || config.NODE_ENV !== "development") return mailer;
  return { send: async (mail) => log(`email for ${mail.to}:\n${mail.text}`) };
}

/**
 * The language of a person's emails (docs/i18n.md): the one kept with their account, then the
 * page's that asked for the email (the app sends it as Accept-Language), then DEFAULT_LOCALE.
 */
export async function mailLocale(
  db: Database,
  config: Config,
  email: string,
  acceptLanguage: string | null | undefined,
): Promise<Locale> {
  const [row] = await db
    .select({ locale: schema.users.locale })
    .from(schema.users)
    .where(eq(schema.users.email, email.trim().toLowerCase()))
    .limit(1);
  return resolveLocale({
    choice: parseLocale(row?.locale),
    acceptLanguage,
    fallback: config.DEFAULT_LOCALE,
  });
}

/**
 * The secret of the cookies and of the device markers: AUTH_SECRET, or a throwaway one outside
 * production (loadConfig requires it there). Computed once per process by buildApp.
 */
export function authSecret(config: Config): string {
  return config.AUTH_SECRET ?? randomBytes(32).toString("base64url");
}

/**
 * Better Auth, configured for the spec: OIDC for the owners, passkeys then magic links for the
 * family, no password at all. The session cookie is `__Secure-` in production and shared by the
 * two hosts through COOKIE_DOMAIN (a `__Host-` cookie cannot carry a Domain).
 */
export function createAuth({
  config,
  db,
  mailer,
  log = () => {},
  now = () => new Date(),
  secret = authSecret(config),
}: AuthDeps) {
  const secure = config.APP_ORIGIN.startsWith("https://");
  const rpID = config.COOKIE_DOMAIN?.replace(/^\./, "") ?? new URL(config.APP_ORIGIN).hostname;

  const sendMagicLink = appMailer(config, mailer, log);

  const plugins: BetterAuthPlugin[] = [
    passkey({
      rpID,
      rpName: config.APP_NAME,
      origin: [config.APP_ORIGIN, config.PUBLIC_ORIGIN],
      // Kept on the device (discoverable): signing in asks for no email, only the fingerprint, face or PIN
      authenticatorSelection: { residentKey: "required", userVerification: "preferred" },
    }),
  ];
  if (sendMagicLink) {
    plugins.push(
      magicLink({
        expiresIn: MAGIC_LINK_MINUTES * 60,
        allowedAttempts: 1,
        storeToken: "hashed",
        // Sign-up stays on: the user.create hook below lets the owners and the invited in, nobody else
        sendMagicLink: async ({ email, url, metadata }, ctx) => {
          // Asked by the API itself, for who opened their invitation: that was their email already.
          // A function never comes through HTTP, whose bodies are JSON
          if (typeof metadata?.capture === "function") {
            (metadata.capture as (url: string) => void)(url);
            return;
          }
          const headers = ctx?.headers ?? ctx?.request?.headers;
          const locale = await mailLocale(db, config, email, headers?.get("accept-language"));
          await sendMagicLink.send(magicLinkMail(config.APP_NAME, email, url, locale));
        },
      }),
    );
  }
  if (config.OIDC_ISSUER && config.OIDC_CLIENT_ID && config.OIDC_CLIENT_SECRET) {
    plugins.push(
      genericOAuth({
        config: [
          {
            providerId: OIDC_PROVIDER_ID,
            discoveryUrl: `${config.OIDC_ISSUER.replace(/\/$/, "")}/.well-known/openid-configuration`,
            clientId: config.OIDC_CLIENT_ID,
            clientSecret: config.OIDC_CLIENT_SECRET,
            scopes: ["openid", "email", "profile"],
            pkce: true,
          },
        ],
      }),
    );
  }

  // Assistants connecting to /mcp (docs/mcp.md), when it is on
  const resource = mcpAddress(config);
  if (resource) plugins.push(oauthPlugin(resource));

  return betterAuth({
    appName: config.APP_NAME,
    baseURL: config.APP_ORIGIN,
    basePath: AUTH_BASE_PATH,
    secret,
    trustedOrigins: [config.APP_ORIGIN, config.PUBLIC_ORIGIN],
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        user: schema.users,
        session: schema.authSessions,
        account: schema.authAccounts,
        verification: schema.authVerifications,
        passkey: schema.authPasskeys,
        oauthClient: schema.oauthClients,
        oauthResource: schema.oauthResources,
        oauthClientResource: schema.oauthClientResources,
        oauthClientAssertion: schema.oauthClientAssertions,
        oauthAccessToken: schema.oauthAccessTokens,
        oauthRefreshToken: schema.oauthRefreshTokens,
        oauthConsent: schema.oauthConsents,
      },
    }),
    user: { fields: { name: "displayName" } },
    // No password, ever (spec §9)
    emailAndPassword: { enabled: false },
    account: {
      encryptOAuthTokens: true,
      accountLinking: { enabled: true, trustedProviders: [OIDC_PROVIDER_ID] },
    },
    // freshAge: adding a passkey needs a sign-in of less than a day, so a stolen old session cannot
    session: { expiresIn: SESSION_DAYS * 24 * 3600, updateAge: 24 * 3600, freshAge: 24 * 3600 },
    rateLimit: { enabled: config.NODE_ENV !== "test", window: 60, max: 30 },
    advanced: {
      // Better Auth skips its origin and CSRF checks under test by default: always on here, so that
      // the tests check what production runs
      disableOriginCheck: false,
      cookiePrefix: "wishalia",
      useSecureCookies: secure,
      ...(config.COOKIE_DOMAIN
        ? { crossSubDomainCookies: { enabled: true, domain: config.COOKIE_DOMAIN } }
        : {}),
      database: { generateId: "uuid" },
      // The frontends proxy /auth/* and set it from the client address; the API is not reachable otherwise
      ipAddress: { ipAddressHeaders: ["x-forwarded-for"] },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            const email = user.email.trim().toLowerCase();
            const invited = await openInvitation(db, email, now());
            if (!invited && !mayCreateAccount(config, email)) {
              // With a code, the sign-in goes back to its page, which says it plainly
              throw new APIError("FORBIDDEN", { code: INVITATION_ONLY, message: "invitation only" });
            }
            return { data: { ...user, email, name: user.name?.trim() || (invited?.name ?? "") } };
          },
          // The invitation has served, however the person came in: its address is kept no longer
          after: async (user) => {
            await db.delete(schema.accountInvitations).where(eq(schema.accountInvitations.email, user.email));
          },
        },
      },
    },
    plugins,
  });
}

export type Auth = ReturnType<typeof createAuth>;

/**
 * The address that signs in who holds this mailbox, without sending it: their invitation came to it.
 * Good once and for a few minutes, like any magic link.
 */
export async function signInUrl(
  auth: Auth,
  { email, name, headers }: { email: string; name: string; headers: Headers },
): Promise<string> {
  let url: string | undefined;
  // The plugins are a list, so the type does not know their endpoints
  const api = auth.api as unknown as {
    signInMagicLink: (input: { headers: Headers; body: object }) => Promise<unknown>;
  };
  await api.signInMagicLink({
    headers,
    body: { email, name, callbackURL: "/", metadata: { capture: (link: string) => (url = link) } },
  });
  if (!url) throw new Error("no sign-in link");
  return url;
}
