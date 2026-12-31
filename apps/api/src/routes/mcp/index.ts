import { Readable } from "node:stream";
import type { ReadableStream } from "node:stream/web";

import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import type { Database } from "@wishalia/db";
import type { FastifyPluginAsync } from "fastify";

import { findAccessToken, protectedResourceMetadata, READ_SCOPE, WRITE_SCOPE } from "../../auth/oauth.js";
import type { Config } from "../../config.js";
import {
  type Caller,
  createTokenAuth,
  findPersonalToken,
  internalCaller,
  type TokenGrant,
} from "../../token-auth.js";
import { type CallV1, INSTRUCTIONS, registerTools } from "./tools.js";

export interface McpDeps {
  config: Config;
  db: Database;
  now: () => Date;
  /** The public address of /mcp, which the tokens are made for. */
  resource: string;
}

const METADATA_PATH = "/.well-known/oauth-protected-resource";
/** What goes from the request to the MCP handler: never a cookie nor the token. */
const FORWARDED = ["accept", "content-type", "mcp-protocol-version", "mcp-method", "mcp-name"];
/** Streams of notifications an assistant may hold open: this server sends none. */
const MAX_SUBSCRIPTIONS = 20;

/**
 * The MCP server (docs/mcp.md), for assistants such as Claude, next to the API v1. A tool runs a
 * route of /v1 as its caller: an assistant can do nothing a script could not, and never sees
 * contribution data. It takes a personal access token, or one an application got through OAuth.
 */
export const mcpRoutes: FastifyPluginAsync<McpDeps> = async (app, { config, db, now, resource }) => {
  const authenticate = createTokenAuth({ config, db, now });
  // RFC 9728: the path of the resource after the well-known one, at the root of its host
  const metadataPath = `${METADATA_PATH}${new URL(resource).pathname}`;
  const metadataUrl = new URL(metadataPath, resource).toString();
  const challenge = (hasToken: boolean) =>
    `Bearer realm="wishalia"${hasToken ? ', error="invalid_token"' : ""}, resource_metadata="${metadataUrl}", scope="${READ_SCOPE} ${WRITE_SCOPE}"`;

  const findGrant = async (token: string, at: Date): Promise<TokenGrant | undefined> => {
    const personal = await findPersonalToken(db, token, at);
    if (personal) return personal;
    const access = await findAccessToken(db, token, resource, at);
    if (!access || !access.scopes.some((scope) => scope === READ_SCOPE || scope === WRITE_SCOPE)) {
      return undefined;
    }
    return {
      // Per application and person: a renewed token does not start a new count
      key: `oauth:${access.clientId}:${access.userId}`,
      ownerId: access.userId,
      readOnly: !access.scopes.includes(WRITE_SCOPE),
    };
  };

  const callAs =
    (caller: Caller): CallV1 =>
    async (method, url, body) => {
      const response = await internalCaller.run(caller, () =>
        app.inject({ method, url: `/v1${url}`, ...(body ? { payload: body } : {}) }),
      );
      return { status: response.statusCode, body: response.body ? (response.json() as unknown) : null };
    };

  /** The protocol, for the clients of 2025 and those of 2026-07-28: no session is kept here. */
  const handler = createMcpHandler(
    () => {
      const caller = internalCaller.getStore();
      if (!caller) throw new Error("no caller");
      const server = new McpServer(
        { name: "wishalia", title: config.APP_NAME, version: config.APP_VERSION },
        { instructions: INSTRUCTIONS },
      );
      registerTools(server, callAs(caller), caller.readOnly);
      return server;
    },
    {
      maxSubscriptions: MAX_SUBSCRIPTIONS,
      onerror: (error) => app.log.info({ err: error }, "mcp request refused"),
    },
  );
  app.addHook("onClose", () => handler.close());

  for (const path of [METADATA_PATH, metadataPath]) {
    app.get(path, async () => protectedResourceMetadata(config, resource));
  }

  app.route({
    method: ["GET", "POST", "DELETE"],
    url: "/mcp",
    handler: async (request, reply) => {
      const caller = await authenticate(request, reply, findGrant, challenge);
      if (!caller) return reply;
      const headers = new Headers();
      for (const name of FORWARDED) {
        const value = request.headers[name];
        if (typeof value === "string") headers.set(name, value);
      }
      const gone = new AbortController();
      reply.raw.once("close", () => gone.abort());
      const response = await internalCaller.run(caller, () =>
        handler.fetch(
          new Request(resource, {
            method: request.method,
            headers,
            signal: gone.signal,
            ...(request.method === "POST" ? { body: JSON.stringify(request.body ?? null) } : {}),
          }),
          request.method === "POST" ? { parsedBody: request.body } : {},
        ),
      );
      reply.status(response.status).headers(Object.fromEntries(response.headers));
      // What it answers is the person's own: never kept by a cache
      reply.header("cache-control", "no-store");
      return reply.send(response.body ? Readable.fromWeb(response.body as ReadableStream) : null);
    },
  });
};
