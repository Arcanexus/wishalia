import { proxyToApi } from "#lib/api.ts";

import type { RequestHandler } from "./$types";

// Where an assistant looks up how to connect (RFC 8414: the issuer is <app>/auth). See docs/mcp.md
export const GET: RequestHandler = ({ request, getClientAddress }) =>
  proxyToApi({
    request,
    path: "/auth/.well-known/oauth-authorization-server",
    clientAddress: getClientAddress(),
  });
