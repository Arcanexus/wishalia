import { type Database, schema } from "@wishalia/db";
import { oauthProvider } from "@better-auth/oauth-provider";
import { and, eq, isNull, lt, notExists, or } from "drizzle-orm";

import type { Config } from "../config.js";
import { hashToken } from "../tokens.js";

/**
 * Signing in an assistant (Claude, ChatGPT...) to /mcp with OAuth 2.1, so that nobody copies a key
 * (docs/mcp.md). Better Auth's provider plugin holds the protocol; this file holds what Wishalia
 * allows with it: one resource (/mcp), two rights, short access tokens, and nothing else.
 */

/** Seeing the lists, wishes and events. */
export const READ_SCOPE = "wishes:read";
/** Adding, editing, moving and archiving them. */
export const WRITE_SCOPE = "wishes:write";
/** Staying connected beyond an hour, until the person disconnects the application. */
const OFFLINE_SCOPE = "offline_access";
export const OAUTH_SCOPES = [READ_SCOPE, WRITE_SCOPE, OFFLINE_SCOPE];

/** What an access token starts with: secret scanners tell it from a personal access token (wsh_). */
export const ACCESS_TOKEN_PREFIX = "wso_";
const REFRESH_TOKEN_PREFIX = "wsr_";
const ACCESS_TOKEN_SECONDS = 3600;
/** An application left unused this long asks the person again. */
const REFRESH_TOKEN_SECONDS = 30 * 24 * 3600;
/** A lost answer may be asked again this long, without passing for a stolen token. */
const REFRESH_REUSE_SECONDS = 30;
/** An application that registered and that nobody ever allowed is forgotten. */
const UNUSED_CLIENT_MS = 7 * 24 * 3600 * 1000;

/** The pages of the management app: sign-in on the way to the consent, then the consent. */
const LOGIN_PAGE = "/autoriser/connexion";
export const CONSENT_PAGE = "/autoriser";

/** The address of the MCP server, on the API's own host; null when it is off. */
export function mcpAddress(config: Config): string | null {
  return config.API_ORIGIN && config.MCP_ENABLED ? new URL("/mcp", config.API_ORIGIN).toString() : null;
}

/** Who issues the tokens, as OAuth names it: Better Auth, behind the management app. */
export const oauthIssuer = (config: Config) => new URL("/auth", config.APP_ORIGIN).toString();

/** The provider plugin. Its tokens are opaque and stored hashed: disconnecting takes effect at once. */
export function oauthPlugin(resource: string) {
  return oauthProvider({
    // /oauth/register counts by itself (oauthRoutes); the plugin limits the other routes per address
    rateLimit: { register: false },
    loginPage: LOGIN_PAGE,
    consentPage: CONSENT_PAGE,
    scopes: OAUTH_SCOPES,
    grantTypes: ["authorization_code", "refresh_token"],
    resources: [{ identifier: resource, name: "Wishalia MCP" }],
    // One resource only: every application may ask for it
    enforcePerClientResources: false,
    // Assistants register by themselves (RFC 7591); the person's consent is what opens anything
    allowDynamicClientRegistration: true,
    allowUnauthenticatedClientRegistration: true,
    // Command line and desktop applications often leave application_type out
    clientRegistrationDefaultApplicationType: "infer",
    accessTokenExpiresIn: ACCESS_TOKEN_SECONDS,
    refreshTokenExpiresIn: REFRESH_TOKEN_SECONDS,
    refreshTokenReuseInterval: REFRESH_REUSE_SECONDS,
    disableJwtPlugin: true,
    storeTokens: { hash: async (token) => hashToken(token) },
    prefix: { opaqueAccessToken: ACCESS_TOKEN_PREFIX, refreshToken: REFRESH_TOKEN_PREFIX },
  });
}

/**
 * The description of the authorization server (RFC 8414), written here rather than by the plugin:
 * applications register and get their tokens on the API's host, and only what is open is listed.
 */
export function authorizationServerMetadata(config: Config, apiOrigin: string) {
  const issuer = oauthIssuer(config);
  const endpointAuth = ["none", "client_secret_basic", "client_secret_post"];
  return {
    issuer,
    authorization_endpoint: `${issuer}/oauth2/authorize`,
    token_endpoint: `${apiOrigin}/oauth/token`,
    registration_endpoint: `${apiOrigin}/oauth/register`,
    revocation_endpoint: `${apiOrigin}/oauth/revoke`,
    scopes_supported: OAUTH_SCOPES,
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    token_endpoint_auth_methods_supported: endpointAuth,
    revocation_endpoint_auth_methods_supported: endpointAuth,
    code_challenge_methods_supported: ["S256"],
    authorization_response_iss_parameter_supported: true,
  };
}

/** The description of /mcp as a protected resource (RFC 9728): where to ask for a token. */
export function protectedResourceMetadata(config: Config, resource: string) {
  return {
    resource,
    authorization_servers: [oauthIssuer(config)],
    scopes_supported: [READ_SCOPE, WRITE_SCOPE],
    bearer_methods_supported: ["header"],
    resource_name: config.APP_NAME,
  };
}

/** The live access token of a request to /mcp, made for this resource, or undefined. */
export async function findAccessToken(db: Database, token: string, resource: string, at: Date) {
  if (!token.startsWith(ACCESS_TOKEN_PREFIX)) return undefined;
  const { oauthAccessTokens } = schema;
  const [row] = await db
    .select()
    .from(oauthAccessTokens)
    .where(eq(oauthAccessTokens.token, hashToken(token.slice(ACCESS_TOKEN_PREFIX.length))));
  if (!row || row.revoked || row.expiresAt.getTime() <= at.getTime()) return undefined;
  // An application that named no resource got a token for the only one there is
  if (row.resources && row.resources.length > 0 && !row.resources.includes(resource)) return undefined;
  return row;
}

/** Forgets the ended tokens, and the applications that registered without anybody allowing them. */
export async function forgetEndedOAuth(db: Database, at: Date): Promise<void> {
  const { oauthAccessTokens, oauthClients, oauthConsents, oauthRefreshTokens } = schema;
  await db.delete(oauthAccessTokens).where(lt(oauthAccessTokens.expiresAt, at));
  await db.delete(oauthRefreshTokens).where(lt(oauthRefreshTokens.expiresAt, at));
  await db
    .delete(oauthClients)
    .where(
      and(
        or(
          isNull(oauthClients.createdAt),
          lt(oauthClients.createdAt, new Date(at.getTime() - UNUSED_CLIENT_MS)),
        ),
        notExists(
          db
            .select({ id: oauthConsents.id })
            .from(oauthConsents)
            .where(eq(oauthConsents.clientId, oauthClients.clientId)),
        ),
      ),
    );
}
