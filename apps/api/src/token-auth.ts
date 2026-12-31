import { AsyncLocalStorage } from "node:async_hooks";

import { type Database, schema } from "@wishalia/db";
import { eq } from "drizzle-orm";
import type { FastifyReply, FastifyRequest } from "fastify";

import type { Config } from "./config.js";
import { createRateLimiter } from "./rate-limit.js";
import { isApiTokenActive, isWellFormedApiToken } from "./routes/manage/api-tokens.js";
import type { SessionUser } from "./routes/manage/index.js";
import { hashToken } from "./tokens.js";

/** Who calls with a token, and whether they may only read. */
export interface Caller {
  user: SessionUser;
  readOnly: boolean;
}

/** A token found, before its person: a personal access token, or one an application got. */
export interface TokenGrant {
  /** What the rate limit counts by. */
  key: string;
  ownerId: string;
  readOnly: boolean;
  /** Called once the token is accepted. */
  used?: () => Promise<void>;
}

/** lastUsedAt is written at most once a minute per token, not on every request. */
const LAST_USED_PRECISION_MS = 60_000;

/**
 * The caller of a request the API makes to itself: a tool of /mcp runs a route of /v1, with its
 * rights and its checks. It lives in the process only, so no header from outside can set it.
 */
export const internalCaller = new AsyncLocalStorage<Caller>();

export function bearerToken(request: FastifyRequest): string {
  const header = request.headers.authorization ?? "";
  return /^bearer /i.test(header) ? header.slice("Bearer ".length).trim() : "";
}

/** A personal access token (wsh_...), or undefined when it is unknown, revoked or expired. */
export async function findPersonalToken(
  db: Database,
  token: string,
  at: Date,
): Promise<TokenGrant | undefined> {
  if (!isWellFormedApiToken(token)) return undefined;
  const { apiTokens } = schema;
  const [row] = await db
    .select()
    .from(apiTokens)
    .where(eq(apiTokens.tokenHash, hashToken(token)));
  if (!row || !isApiTokenActive(row, at)) return undefined;
  return {
    key: `token:${row.id}`,
    ownerId: row.ownerId,
    readOnly: row.readOnly,
    used: async () => {
      if (row.lastUsedAt && at.getTime() - row.lastUsedAt.getTime() < LAST_USED_PRECISION_MS) return;
      await db.update(apiTokens).set({ lastUsedAt: at }).where(eq(apiTokens.id, row.id));
    },
  };
}

/**
 * Checks the token of a request: the rate limit (per token, or per address while the token is
 * wrong: guessing is slowed down too), then the token and its person. Answers 429 or 401 itself
 * and returns null when the request stops there; `challenge` is the WWW-Authenticate of the 401.
 */
export function createTokenAuth({ config, db, now }: { config: Config; db: Database; now: () => Date }) {
  const limiter = createRateLimiter(config.API_RATE_LIMIT);
  return async (
    request: FastifyRequest,
    reply: FastifyReply,
    find: (token: string, at: Date) => Promise<TokenGrant | undefined>,
    challenge: (hasToken: boolean) => string,
  ): Promise<Caller | null> => {
    const at = now();
    const token = bearerToken(request);
    const grant = token ? await find(token, at) : undefined;

    const limit = limiter.hit(grant?.key ?? `ip:${request.ip}`, at);
    reply.header("ratelimit-limit", config.API_RATE_LIMIT);
    reply.header("ratelimit-remaining", limit.remaining);
    reply.header("ratelimit-reset", limit.resetSeconds);
    if (!limit.allowed) {
      await reply.header("retry-after", limit.resetSeconds).status(429).send({ error: "rate_limited" });
      return null;
    }

    const { users } = schema;
    const [user] = grant
      ? await db
          .select({ id: users.id, displayName: users.displayName, email: users.email })
          .from(users)
          .where(eq(users.id, grant.ownerId))
      : [];
    if (!grant || !user) {
      await reply
        .header("www-authenticate", challenge(token !== ""))
        .status(401)
        .send({ error: "invalid_token" });
      return null;
    }
    await grant.used?.();
    return { user: { ...user, email: user.email ?? "" }, readOnly: grant.readOnly };
  };
}
